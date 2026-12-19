import Music from "../../models/musics.js";
import PlaylistSong from "../../models/playlistSong.js";

import mongoose from "mongoose";

import { LIGHTWEIGHT_SONG_SELECT } from "../../utils/songSearchHelpers.js";

const MUSIC_SELECT_FIELDS = LIGHTWEIGHT_SONG_SELECT;

export const getSongs = async (req, res) => {
    try {
        const { playlistId, cursor, limit = 50, random, seed, artistName, search } = req.query;

        const isRandom = random === "true";
        const isSpecialPlaylist = playlistId === "6a3e689cfba948ae55682fe3";
        const isFavPlaylist = playlistId === "FAVOURITES_PLAYLIST_ID";
        const safeArtistName = typeof artistName === "string" ? artistName.trim() : "";
        const isArtistPlaylist = Boolean(safeArtistName);

        const safeSearch = typeof search === "string" ? search.trim() : "";
        const searchRegex = safeSearch
            ? new RegExp(safeSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
            : null;

        const rawLimit = Number(limit);
        const parsedLimit = Math.min(
            Math.max(Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 50, 1),
            100
        );
        const needsPlaylistObjectId =
            playlistId &&
            playlistId !== "ARTISTS_PLAYLIST_ID" &&
            playlistId !== "FAVOURITES_PLAYLIST_ID" &&
            !isArtistPlaylist;
        if (needsPlaylistObjectId && !mongoose.Types.ObjectId.isValid(playlistId)) {
            return res.status(400).json({ error: "Invalid playlistId" });
        }
        const playlistObjectId = needsPlaylistObjectId
            ? new mongoose.Types.ObjectId(playlistId)
            : null;

        let songs = [];
        let mappings = [];

        // =========================
        // 🎵 ARTIST PLAYLIST
        // =========================
        if (isArtistPlaylist) {
            // Escape special regex chars from artist name
            const escapedName = safeArtistName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            
            // Match exact artist name from comma-separated list, ignoring case
            const regex = new RegExp(`(^|,)\\s*${escapedName}\\s*(,|$)`, "i");
            const baseQuery = { artist: { $regex: regex } };
            if (searchRegex) {
                baseQuery.$or = [{ title: { $regex: searchRegex } }, { artist: { $regex: searchRegex } }];
            }

            if (isRandom) {
                const randomSeed = Number(seed);
                if (!Number.isFinite(randomSeed)) {
                    return res.status(400).json({ error: "Invalid seed" });
                }

                const parsedCursor = cursor != null && cursor !== "" ? Number(cursor) : null;
                const isWrapped = parsedCursor !== null && Number.isFinite(parsedCursor) && parsedCursor < randomSeed;
                let query = { ...baseQuery };
                if (isWrapped) {
                    query.stableRandom = { $gt: parsedCursor, $lt: randomSeed };
                } else if (parsedCursor !== null && Number.isFinite(parsedCursor)) {
                    query.stableRandom = { $gt: parsedCursor };
                } else {
                    query.stableRandom = { $gte: randomSeed };
                }

                songs = await Music.find(query)
                    .select(MUSIC_SELECT_FIELDS)
                    .sort({ stableRandom: 1 })
                    .limit(parsedLimit)
                    .lean();

                // 🔁 AUTO WRAP once without re-emitting items after randomSeed
                if (!isWrapped && songs.length < parsedLimit) {
                    const extra = await Music.find({
                        ...baseQuery,
                        stableRandom: { $gte: 0, $lt: randomSeed }
                    })
                        .select(MUSIC_SELECT_FIELDS)
                        .sort({ stableRandom: 1 })
                        .limit(parsedLimit - songs.length)
                        .lean();

                    songs = [...songs, ...extra];
                }
            } else {
                let query = { ...baseQuery };
                if (cursor) query.createdAt = { $lt: new Date(Number(cursor)) };

                songs = await Music.find(query)
                    .select(MUSIC_SELECT_FIELDS)
                    .sort({ createdAt: -1 })
                    .limit(parsedLimit)
                    .lean();
            }
        }
        // =========================
        // 🎵 SPECIAL PLAYLIST (DIRECT MUSIC ACCESS - NEWEST FIRST)
        // =========================
        else if (isSpecialPlaylist) {
            let query = {};
            if (searchRegex) {
                query.$or = [{ title: { $regex: searchRegex } }, { artist: { $regex: searchRegex } }];
            }

            if (cursor) query.createdAt = { $lt: new Date(Number(cursor)) };

            songs = await Music.find(query)
                .select(MUSIC_SELECT_FIELDS)
                .sort({ createdAt: -1 })
                .limit(parsedLimit)
                .lean();
        }
        // =========================
        // 🎵 FAVOURITES PLAYLIST
        // =========================
        else if (isFavPlaylist) {
            const baseQuery = { isFav: true };
            if (searchRegex) {
                baseQuery.$or = [{ title: { $regex: searchRegex } }, { artist: { $regex: searchRegex } }];
            }

            if (isRandom) {
                const randomSeed = Number(seed);
                if (!Number.isFinite(randomSeed)) {
                    return res.status(400).json({ error: "Invalid seed" });
                }

                const parsedCursor = cursor != null && cursor !== "" ? Number(cursor) : null;
                const isWrapped = parsedCursor !== null && Number.isFinite(parsedCursor) && parsedCursor < randomSeed;
                let query = { ...baseQuery };
                if (isWrapped) {
                    query.stableRandom = { $gt: parsedCursor, $lt: randomSeed };
                } else if (parsedCursor !== null && Number.isFinite(parsedCursor)) {
                    query.stableRandom = { $gt: parsedCursor };
                } else {
                    query.stableRandom = { $gte: randomSeed };
                }

                songs = await Music.find(query)
                    .select(MUSIC_SELECT_FIELDS)
                    .sort({ stableRandom: 1 })
                    .limit(parsedLimit)
                    .lean();

                // 🔁 AUTO WRAP once without re-emitting items after randomSeed
                if (!isWrapped && songs.length < parsedLimit) {
                    const extra = await Music.find({
                        ...baseQuery,
                        stableRandom: { $gte: 0, $lt: randomSeed }
                    })
                        .select(MUSIC_SELECT_FIELDS)
                        .sort({ stableRandom: 1 })
                        .limit(parsedLimit - songs.length)
                        .lean();

                    songs = [...songs, ...extra];
                }
            } else {
                let query = { ...baseQuery };
                if (cursor) query.favAt = { $lt: new Date(Number(cursor)) };

                songs = await Music.find(query)
                    .select(MUSIC_SELECT_FIELDS)
                    .sort({ favAt: -1 })
                    .limit(parsedLimit)
                    .lean();
            }
        }
        // =========================
        // 🔀 RANDOM MODE (SIMPLIFIED)
        // =========================
        else if (isRandom) {
            const randomSeed = Number(seed);
            if (isNaN(randomSeed)) {
                return res.status(400).json({ error: "Invalid seed" });
            }

            let query = { playlistId: playlistObjectId };

            if (cursor) query.stableRandom = { $gt: Number(cursor) };
            else query.stableRandom = { $gte: randomSeed };

            // first fetch
            mappings = await PlaylistSong.find(query)
                .select("songId stableRandom")
                .sort({ stableRandom: 1 })
                .limit(parsedLimit)
                .lean();

            // 🔁 AUTO WRAP (no flags needed)
            if (mappings.length < parsedLimit) {
                const wrapQuery = cursor
                    ? { stableRandom: { $lte: Number(cursor) } }
                    : { stableRandom: { $lt: randomSeed } };

                const extra = await PlaylistSong.find({
                    playlistId: playlistObjectId,
                    ...wrapQuery
                })
                    .select("songId stableRandom")
                    .sort({ stableRandom: 1 })
                    .limit(parsedLimit - mappings.length)
                    .lean();

                mappings = [...mappings, ...extra];
            }

            // Fetch songs from Music model
            const songIds = mappings.map(m => m.songId);

            const songsRaw = await Music.find({
                _id: { $in: songIds }
            })
                .select(MUSIC_SELECT_FIELDS)
                .lean();

            // preserve order
            const map = new Map(songsRaw.map(s => [s._id.toString(), s]));
            songs = songIds.map(id => map.get(id.toString())).filter(Boolean);
        }
        // =========================
        // 📜 NORMAL MODE
        // =========================
        else {
            if (searchRegex) {
                const playlistMappings = await PlaylistSong.find({ playlistId: playlistObjectId })
                    .select("songId")
                    .lean();
                const songIds = playlistMappings.map(m => m.songId);

                songs = await Music.find({
                    _id: { $in: songIds },
                    $or: [{ title: { $regex: searchRegex } }, { artist: { $regex: searchRegex } }]
                })
                    .select(MUSIC_SELECT_FIELDS)
                    .limit(parsedLimit)
                    .lean();
            } else {
                let query = { playlistId: playlistObjectId };
                if (cursor) query.order = { $lt: Number(cursor) };

                mappings = await PlaylistSong.find(query)
                    .select("songId order")
                    .sort({ order: -1 })
                    .limit(parsedLimit)
                    .lean();

                // Fetch songs from Music model
                const songIds = mappings.map(m => m.songId);

                const songsRaw = await Music.find({
                    _id: { $in: songIds }
                })
                    .select(MUSIC_SELECT_FIELDS)
                    .lean();

                // preserve order
                const map = new Map(songsRaw.map(s => [s._id.toString(), s]));
                songs = songIds.map(id => map.get(id.toString())).filter(Boolean);
            }
        }

        // =========================
        // 🎯 NEXT CURSOR
        // =========================
        let nextCursor = null;

        if (isSpecialPlaylist) {
            if (songs.length === parsedLimit)
                nextCursor = songs[songs.length - 1].createdAt.getTime();
        } else if (isRandom) {
            if (isArtistPlaylist || isFavPlaylist) {
                if (songs.length === parsedLimit)
                    nextCursor = songs[songs.length - 1].stableRandom;
            } else {
                if (mappings.length === parsedLimit)
                    nextCursor = mappings[mappings.length - 1].stableRandom;
            }
        } else if (isFavPlaylist) {
            if (songs.length === parsedLimit) {
                const lastSong = songs[songs.length - 1];
                nextCursor = lastSong.favAt ? lastSong.favAt.getTime() : lastSong.createdAt.getTime();
            }
        } else if (isArtistPlaylist) {
            if (songs.length === parsedLimit)
                nextCursor = songs[songs.length - 1].createdAt.getTime();
        } else {
            if (mappings.length === parsedLimit)
                nextCursor = mappings[mappings.length - 1].order;
        }

        res.json({
            musics: songs,
            nextCursor
        });
    } catch (err) {
        console.error("❌ getSongs error:", {
            message: err.message,
            stack: err.stack,
            playlistId: req.query?.playlistId,
            timestamp: new Date().toISOString()
        });
        res.status(500).json({ error: "Internal server error" });
    }
};

export default getSongs;


