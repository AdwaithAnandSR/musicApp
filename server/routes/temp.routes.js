import express from "express";
import mongoose from "mongoose";

import musicModel from "../models/musics.js";
import { renderRecentPage } from "../handlers/temp/recentPage.js";

const router = express.Router();

router.get('/', (req, res)=>{
    res.send("temporory route")
})

// Recently updated music + metadata, as a browsable HTML page.
// Use ?format=json (or Accept: application/json) for the raw payload.
router.get("/recent", async (req, res) => {
    try {
        const requestedLimit = Number.parseInt(req.query.limit, 10);
        const limit = Math.min(
            Math.max(Number.isFinite(requestedLimit) ? requestedLimit : 40, 1),
            1000,
        );
        const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

        const [songs, total, withMetadata, updated24h] = await Promise.all([
            musicModel.aggregate([
                {
                    $addFields: {
                        updatedAt: {
                            $ifNull: ["$metadata.generated_at", "$createdAt"],
                        },
                    },
                },
                { $sort: { updatedAt: -1, _id: -1 } },
                { $limit: limit },
                { $unset: ["lyrics", "lyricsAsText", "colors"] },
            ]),
            musicModel.estimatedDocumentCount(),
            musicModel.countDocuments({
                "metadata.generated_at": { $exists: true, $ne: null },
            }),
            musicModel.countDocuments({
                $or: [
                    { "metadata.generated_at": { $gte: since } },
                    { "metadata.generated_at": null, createdAt: { $gte: since } },
                ],
            }),
        ]);

        const latestUpdate = songs[0]?.updatedAt ?? null;
        const wantsJson =
            req.query.format === "json" ||
            req.query.json === "1" ||
            req.accepts(["html", "json"]) === "json";

        res.set("Cache-Control", "no-store");

        if (wantsJson) {
            return res.json({
                success: true,
                count: songs.length,
                total,
                withMetadata,
                updated24h,
                latestUpdate,
                data: songs,
            });
        }

        return res.type("html").send(
            renderRecentPage({
                songs,
                total,
                withMetadata,
                updated24h,
                limit,
                latestUpdate,
            }),
        );
    } catch (err) {
        console.error("[recent]", err);
        return res.status(500).json({
            success: false,
            message: "Failed to load recently updated music",
        });
    }
});

router.post("/delete", async (req, res) => {
    try {
        const { songId } = req.body || {};
        if (!songId || !mongoose.Types.ObjectId.isValid(songId)) {
            return res.status(400).json({ success: false, message: "Valid songId required" });
        }
        const result = await musicModel.deleteOne({ _id: songId });
        if (result.deletedCount === 0) {
            return res.status(404).json({ success: false, message: "Song not found" });
        }
        return res.json({ success: true, deletedCount: result.deletedCount });
    } catch (e) {
        console.error(e);
        return res.status(500).json({ success: false, message: "Failed to delete song" });
    }
});

// GET all songs
router.get('/songs', async (req, res) => {
  try {
    const songs = await musicModel
      .find({ url: { $regex: "firebase|googleapis" } })
      .select("-lyrics -lyricsAsText")
      .limit(200)
      .lean();

    res.json({
      success: true,
      count: songs.length,
      data: songs
    })
  } catch (e) {
    console.error(e)
    res.status(500).json({ success: false })
  }
})



// UPDATE song + cover
router.post('/updateSong', async (req, res) => {
  try {
    const { songId, url, cover, title, ytId } = req.body

    if (!songId) {
      return res.status(400).json({ success: false, message: "songId required" })
    }

    const updatedSong = await musicModel.findByIdAndUpdate(
      songId,
      {
        ...(url && { url }),
        ...(cover && { cover }),
        ...(title && { title }),
        ...(ytId && { ytId })
      },
      { new: true }
    )

    if (!updatedSong) {
      return res.status(404).json({ success: false, message: "Song not found" })
    }

    res.json({
      success: true,
      data: updatedSong
    })

  } catch (e) {
    console.error(e)
    res.status(500).json({ success: false })
  }
})

router.post("/addSong", async (req, res) => {
    try {
        const { title, artist, url, cover, duration, ytId, lang } = req.body;

        console.log(
            "addimg songs:",
            title,
            artist,
            url,
            cover,
            duration,
            ytId,
            lang
        );

        if (!title || !url) {
            return res.status(400).json({
                success: false,
                message: "title and url are required"
            });
        }

        const song = new musicModel({
            title,
            artist: artist || "Unknown",
            url,
            cover: cover || null,
            duration: duration != null ? Number(duration) : undefined,
            ytId: ytId || null,
            lang: lang || null,
            stableRandom: Math.random()
        });

        await song.save();

        return res.status(201).json({
            success: true,
            message: "Song added successfully",
            song
        });
    } catch (err) {
        console.error("[addSong]", err);

        // Duplicate key or validation error
        if (err.code === 11000 || err.name === "ValidationError") {
            return res.status(400).json({
                success: false,
                message: err.message
            });
        }

        return res.status(500).json({
            success: false,
            message: err.message || "Failed to add song"
        });
    }
});

// ── POST /api/music/isExists ──────────────────────────────────
// Checks whether a song already exists by ytId or title.
// Body: { title?, ytId? }  — at least one required.
router.post("/isExists", async (req, res) => {
    try {
        const { title, ytId } = req.body || {};
        const validYtId = typeof ytId === "string" && ytId.trim() ? ytId.trim() : null;
        const validTitle = typeof title === "string" && title.trim() ? title.trim() : null;

        if (!validTitle && !validYtId) {
            return res.status(400).json({
                success: false,
                message: "title or ytId is required"
            });
        }

        const orConditions = [];
        if (validYtId) orConditions.push({ ytId: validYtId });
        if (validTitle) orConditions.push({ title: validTitle });

        const song = await musicModel
            .findOne({ $or: orConditions })
            .select("_id title artist ytId url createdAt")
            .lean();

        return res.json({
            success: true,
            exists: !!song,
            song: song || null
        });
    } catch (err) {
        console.error("[isExists]", err);
        return res.status(500).json({
            success: false,
            message: "Check failed"
        });
    }
});

// ── POST /api/music/bulkExists ───────────────────────────────
// Body: { items: [{ title?, ytId? }] }

router.post("/bulkExists", async (req, res) => {
    try {
        const { items } = req.body;

        console.log("checking exists: ", items);

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: "items array required"
            });
        }

        const orConditions = [];

        for (const item of items) {
            if (!item || typeof item !== "object") continue;
            if (typeof item.ytId === "string" && item.ytId.trim()) {
                orConditions.push({ ytId: item.ytId.trim() });
            }
            if (typeof item.title === "string" && item.title.trim()) {
                orConditions.push({ title: item.title.trim() });
            }
        }

        if (orConditions.length === 0) {
            return res.status(400).json({
                success: false,
                message: "No valid ytId or title entries provided"
            });
        }

        const existingSongs = await musicModel
            .find({ $or: orConditions })
            .select("_id title ytId")
            .lean();

        // Map for fast lookup
        const map = new Map();

        for (const song of existingSongs) {
            if (song.ytId) map.set(song.ytId, song);
            if (song.title) map.set(song.title, song);
        }

        const result = items.map(item => {
            const match =
                (item.ytId && map.get(item.ytId)) ||
                (item.title && map.get(item.title));

            return {
                ...item,
                exists: !!match,
                song: match || null
            };
        });

        return res.json({
            success: true,
            results: result
        });
    } catch (err) {
        console.error("[bulkExists]", err);
        return res.status(500).json({
            success: false,
            message: "Bulk check failed"
        });
    }
});

export default router;
