import musicModel from "../../models/musics.js";
import lyricsModel from "../../models/lyrics.js";
import { LIGHTWEIGHT_SONG_SELECT, escapeRegex } from "../../utils/songSearchHelpers.js";

export const searchSong = async (req, res) => {
    const trimmed = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!trimmed) {
        return res.json({ songs: [] });
    }
    try {
        const safePattern = escapeRegex(trimmed);
        const songs = await musicModel
            .find({
                title: { $regex: safePattern, $options: "i" },
            })
            .select(LIGHTWEIGHT_SONG_SELECT)
            .limit(50)
            .lean();

        return res.json({ songs });
    } catch (error) {
        console.error("Search error:", error);
        return res.status(500).json({ message: "Search failed" });
    }
};

export const searchLyric = async (req, res) => {
    const trimmed = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!trimmed) {
        return res.json({ lyrics: [] });
    }
    try {
        const safePattern = escapeRegex(trimmed);
        const lyrics = await lyricsModel
            .find({
                title: { $regex: safePattern, $options: "i" },
            })
            .limit(50)
            .lean();

        return res.json({ lyrics });
    } catch (e) {
        console.log(e);
        return res.status(400).json({ message: "failed" });
    }
};