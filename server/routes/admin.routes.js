import express from "express";
import mongoose from "mongoose";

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
        const { songId, ytId } = req.body || {};
        if (!songId || !ytId) {
            return res.status(400).json({ success: false, message: "songId and ytId required" });
        }
        if (
            !mongoose.Types.ObjectId.isValid(songId) ||
            typeof ytId !== "string" ||
            !/^[A-Za-z0-9_-]{11}$/.test(ytId)
        ) {
            return res.status(400).json({ success: false, message: "Invalid songId or ytId" });
        }

        // Check video Cloudinary credits before starting
        const creditCheck = await isVideoDownloadBlocked();
        if (creditCheck.blocked) {
            logVideoDownload(
                'Manual', ytId, songId, 'BLOCKED',
                creditCheck.reason, 'individual'
            );
            return res.status(403).json({
                success: false,
                message: creditCheck.reason
            });
        }

        // Run background download
        processVideoDownload(songId, ytId).catch(err => {
            console.error("Background video download error:", err);
        });

        res.json({ success: true, message: "Video download started" });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false });
    }
});

export default router;
