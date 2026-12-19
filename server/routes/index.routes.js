import express from "express";

import musicModel from "../models/musics.js";
import smartSearch from "../handlers/smartSearch.js";
import suggestNext from "../handlers/suggestNext.js";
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
    let hasMore = false;
    let nextCursor = null;
    const isWrapped = cursor < startAt;

    if (!isWrapped) {
      const query = isInitial
        ? { stableRandom: { $gte: cursor } }
        : { stableRandom: { $gt: cursor } };

      songs = await musicModel
        .find(query)
        .select(LIGHTWEIGHT_SONG_SELECT)
        .sort({ stableRandom: 1 })
        .limit(limit + 1)
        .lean();

      if (songs.length > limit) {
        songs = songs.slice(0, limit);
        const lastRandom = songs[songs.length - 1]?.stableRandom;
        if (lastRandom != null) {
          hasMore = true;
          nextCursor = `${lastRandom}:${startAt}`;
        }
      } else {
        const remaining = limit - songs.length;
        const more = await musicModel
          .find({ stableRandom: { $gte: 0, $lt: startAt } })
          .select(LIGHTWEIGHT_SONG_SELECT)
          .sort({ stableRandom: 1 })
          .limit(remaining + 1)
          .lean();
        if (more.length > remaining) {
          hasMore = true;
          songs = [...songs, ...more.slice(0, remaining)];
          const lastRandom = songs[songs.length - 1]?.stableRandom;
          if (lastRandom != null) {
            nextCursor = `${lastRandom}:${startAt}`;
          }
        } else {
          songs = [...songs, ...more];
        }
      }
    } else {
      const wrapped = await musicModel
        .find({ stableRandom: { $gt: cursor, $lt: startAt } })
        .select(LIGHTWEIGHT_SONG_SELECT)
        .sort({ stableRandom: 1 })
        .limit(limit + 1)
        .lean();
      if (wrapped.length > limit) {
        hasMore = true;
        songs = wrapped.slice(0, limit);
        const lastRandom = songs[songs.length - 1]?.stableRandom;
        if (lastRandom != null) {
          nextCursor = `${lastRandom}:${startAt}`;
        }
      } else {
        songs = wrapped;
      }
    }

    if (songs.length === 0) {
      return res.json({ musics: [], hasMore: false, nextCursor: null });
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
