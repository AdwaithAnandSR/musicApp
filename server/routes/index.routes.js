import express from "express";

import musicModel from "../models/musics.js";
import userModel from "../models/users.js";

import findSong from "../handlers/findSong.js";
import addSong from "../handlers/addSong.js";
import smartSearch from "../handlers/smartSearch.js";
import suggestNext from "../handlers/suggestNext.js";
import formateTitle from "../utils/clearTitle.js";
import { LIGHTWEIGHT_SONG_SELECT } from "../utils/songSearchHelpers.js";

const router = express.Router();

router.get("/getGlobalSongs", async (req, res) => {
  try {
    const limit = 50;

    let cursor;
    let startAt;
    let isInitial = false;

    if (typeof req.query.cursor === "string" && req.query.cursor.includes(":")) {
      const parts = req.query.cursor.split(":");
      cursor = parseFloat(parts[0]);
      startAt = parseFloat(parts[1]);
    } else {
      const parsedCursor = parseFloat(req.query.cursor);
      const parsedStartAt = parseFloat(req.query.startAt);

      if (
        isNaN(parsedCursor) ||
        parsedCursor === 0 ||
        (parsedCursor === parsedStartAt && (parsedStartAt === 0 || isNaN(parsedStartAt)))
      ) {
        isInitial = true;
        startAt = Math.random();
        cursor = startAt;
      } else {
        cursor = parsedCursor;
        startAt = isNaN(parsedStartAt) ? 0 : parsedStartAt;
      }
    }

    let songs = [];
    const isWrapped = cursor < startAt;

    if (!isWrapped) {
      const query = isInitial
        ? { stableRandom: { $gte: cursor } }
        : { stableRandom: { $gt: cursor } };

      songs = await musicModel
        .find(query)
        .select(LIGHTWEIGHT_SONG_SELECT)
        .sort({ stableRandom: 1 })
        .limit(limit)
        .lean();

      if (songs.length < limit) {
        const remaining = limit - songs.length;
        const more = await musicModel
          .find({ stableRandom: { $gte: 0, $lt: startAt } })
          .select(LIGHTWEIGHT_SONG_SELECT)
          .sort({ stableRandom: 1 })
          .limit(remaining)
          .lean();
        songs = [...songs, ...more];
      }
    } else {
      songs = await musicModel
        .find({ stableRandom: { $gt: cursor, $lt: startAt } })
        .select(LIGHTWEIGHT_SONG_SELECT)
        .sort({ stableRandom: 1 })
        .limit(limit)
        .lean();
    }

    if (songs.length === 0) {
      return res.json({ musics: [], hasMore: false, nextCursor: null });
    }

    const last = songs[songs.length - 1];
    const lastRandom = last?.stableRandom;

    let hasMore = true;
    let nextCursor = null;

    if (songs.length < limit) {
      hasMore = false;
      nextCursor = null;
    } else if (lastRandom != null) {
      if (lastRandom < startAt) {
        const remainingCount = await musicModel.countDocuments({
          stableRandom: { $gt: lastRandom, $lt: startAt }
        });
        if (remainingCount === 0) {
          hasMore = false;
          nextCursor = null;
        } else {
          nextCursor = `${lastRandom}:${startAt}`;
        }
      } else {
        nextCursor = `${lastRandom}:${startAt}`;
      }
    }

    return res.json({ musics: songs, hasMore, nextCursor });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/api/search/smart", smartSearch);
router.get("/api/songs/:id/suggest-next", suggestNext);

export default router;
