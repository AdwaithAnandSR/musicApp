import express from "express";
import mongoose from "mongoose";
import Music from "../models/musics.js";

import {
    getUnSyncedLyrics,
    setSyncedSong,
    getSongsToBeSynced
} from "../handlers/admin/lyricSync.js";
import {
    addLyricsToSong,
    addLyricsDirectToSong
} from "../handlers/admin/addLyric.js";
import getRemainingSongs from "../handlers/admin/getRemainingSong.js";
import addNewLyricToDb from "../handlers/admin/addNewLyricToDb.js";
import getSongById from "../handlers/admin/getSongById.js";
import { searchLyric, searchSong } from "../handlers/admin/search.js";
import removeLyric from "../handlers/admin/removeLyric.js";
import {
    updateArtist,
    deleteSong,
    swapLyric
} from "../handlers/admin/manageSong.js";
import cloudStatus from "../handlers/admin/cloudStatus.js";
import { youtubeDownload } from "../handlers/admin/youtubeDownload.js";

import { getSongsWithoutColors, updateSongColors } from "../handlers/admin/colorExtraction.js";
import {
    getSongsWithoutMetadata,
    saveSongsMetadata
} from "../handlers/admin/songMetadata.js";

const router = express.Router();

router.post("/metadata/export", getSongsWithoutMetadata);
router.post("/metadata/import", saveSongsMetadata);

router.post("/getSongsWithoutColors", getSongsWithoutColors);
router.post("/updateSongColors", updateSongColors);

router.post("/getUnSyncedLyrics", getUnSyncedLyrics);

router.post("/setSyncedSong", setSyncedSong);

router.post("/removeLyric", removeLyric);

router.post("/addLyricsToSong", addLyricsToSong); // add lyrics from lyrics db

router.post("/addLyricsDirectToSong", addLyricsDirectToSong); // add lyrics that passed as array

router.post("/getRemainingSongsWithoutLyric", getRemainingSongs);

router.post("/getSongsToBeSynced", getSongsToBeSynced);

router.post("/getSongById", getSongById);

router.post("/searchSong", searchSong);

router.post("/searchLyric", searchLyric);

router.post("/deleteSong", deleteSong);

router.post("/updateArtist", updateArtist);

router.post("/swapLyric", swapLyric);

// lyrics model

router.post("/addNewLyricToDb", addNewLyricToDb);

// cloud

router.get("/cloudStatus", cloudStatus);

router.post("/youtubeDownload", youtubeDownload);

import { processVideoDownload } from "../utils/videoDownloader.js";
import { isVideoDownloadBlocked, logVideoDownload } from "../utils/videoCredits.js";

router.post("/video-download", async (req, res) => {
    try {
        if (process.env.VERCEL) {
            return res.status(503).json({
                success: false,
                message: "Video generation must be triggered on the worker server"
            });
        }

        const { songId, ytId } = req.body || {};
        if (!songId || !mongoose.Types.ObjectId.isValid(songId)) {
            return res.status(400).json({ success: false, message: "Valid songId required" });
        }

        const song = await Music.findById(songId)
            .select("title ytId videoUrl")
            .lean();
        if (!song) {
            return res.status(404).json({ success: false, message: "Song not found" });
        }

        if (song.videoUrl) {
            return res.status(409).json({
                success: false,
                alreadyExists: true,
                videoUrl: song.videoUrl,
                message: "Video already exists for this song"
            });
        }

        const resolvedYtId =
            typeof ytId === "string" && ytId.trim() ? ytId.trim() : song.ytId;
        if (
            typeof resolvedYtId !== "string" ||
            !/^[A-Za-z0-9_-]{11}$/.test(resolvedYtId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid ytId is required for video generation"
            });
        }

        if (global.activeVideoDownloads?.[resolvedYtId]) {
            return res.status(409).json({
                success: false,
                alreadyInProgress: true,
                message: "Video generation already in progress"
            });
        }

        // Check video Cloudinary credits before starting
        const creditCheck = await isVideoDownloadBlocked();
        if (creditCheck.blocked) {
            logVideoDownload(
                song.title || "Manual",
                resolvedYtId,
                songId,
                "BLOCKED",
                creditCheck.reason,
                "admin_manual"
            );
            return res.status(403).json({
                success: false,
                message: creditCheck.reason
            });
        }

        // Re-check after awaiting credit usage to avoid duplicate concurrent starts
        if (global.activeVideoDownloads?.[resolvedYtId]) {
            return res.status(409).json({
                success: false,
                alreadyInProgress: true,
                message: "Video generation already in progress"
            });
        }

        // Run background download
        processVideoDownload(songId, resolvedYtId).catch(err => {
            console.error("Background video download error:", err);
        });

        return res.json({
            success: true,
            message: "Video generation started",
            songId: String(song._id),
            ytId: resolvedYtId
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({
            success: false,
            message: "Failed to start video generation"
        });
    }
});

export default router;
