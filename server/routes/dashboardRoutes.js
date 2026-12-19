import express from "express";
const router = express.Router();

import musicModel from "../models/musics.js";
import { LIGHTWEIGHT_SONG_SELECT } from "../utils/songSearchHelpers.js";

router.post("/getSongs", async (req, res) => {
    try {
        const rawPage = Number.parseInt(req.body?.page, 10);
        const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
        const limit = 30;
        const data = await musicModel
            .find()
            .select(LIGHTWEIGHT_SONG_SELECT)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();
        res.json({ data });
    } catch (err) {
        console.error("dashboard getSongs error:", err);
        res.status(500).json({ error: "Failed to load songs" });
    }
});

router.get("/getAllSongs", async (req, res) => {
    try {
        const data = await musicModel
            .find()
            .select(LIGHTWEIGHT_SONG_SELECT)
            .sort({ createdAt: -1 })
            .limit(200)
            .lean();
        res.json({ data });
    } catch (err) {
        console.error("dashboard getAllSongs error:", err);
        res.status(500).json({ error: "Failed to load songs" });
    }
});

export default router;
