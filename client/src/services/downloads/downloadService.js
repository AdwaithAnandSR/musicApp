import { File, Directory, Paths } from "expo-file-system";
import { MMKV } from "react-native-mmkv";
import { useDownloadStatus } from "../../store/appState.store.js";

const storage = new MMKV({ id: "downloads-storage" });
let metaMutex = Promise.resolve();

let cachedMeta = null;
let songIdToLocalInfo = new Map();

const buildLookupMap = (meta) => {
    songIdToLocalInfo.clear();
    if (!meta || !meta.songs) return;
    for (const playlistId in meta.songs) {
        if (!Array.isArray(meta.songs[playlistId])) continue;
        for (const song of meta.songs[playlistId]) {
            if (song.localUrl) {
                songIdToLocalInfo.set(song.id || song._id, {
                    localUrl: song.localUrl,
                    localVideoUrl: song.videoUrl && song.videoUrl.startsWith('file://') ? song.videoUrl : null
                });
            }
        }
    }
};

const repairMeta = (meta) => {
    if (!meta) return false;
    if (!meta.playlists || typeof meta.playlists !== "object") meta.playlists = {};
    if (!meta.songs || typeof meta.songs !== "object") meta.songs = {};

    let changed = false;

    // 1. Fix any playlists with undefined, mismatched, or local- prefixed ids
    for (const key of Object.keys(meta.playlists)) {
        const p = meta.playlists[key];
        if (!p) {
            delete meta.playlists[key];
            changed = true;
            continue;
        }

        let rawId = p.id || p._id || key;
        if (!rawId || rawId === "undefined") {
            delete meta.playlists[key];
            changed = true;
            continue;
        }

        rawId = String(rawId);
        const validId = rawId.replace(/^local-/, "");

        if (p.id !== validId) { p.id = validId; changed = true; }
        if (p._id !== validId) { p._id = validId; changed = true; }

        if (key !== validId) {
            meta.playlists[validId] = { ...(meta.playlists[validId] || {}), ...p, id: validId, _id: validId };
            delete meta.playlists[key];
            changed = true;
        }
    }

    // 2. Fix any songs saved under key "undefined" or orphaned
    if (meta.songs["undefined"] && Array.isArray(meta.songs["undefined"])) {
        const undefinedSongs = meta.songs["undefined"];
        const playlistKeys = Object.keys(meta.playlists).filter(k => k !== "undefined");

        if (playlistKeys.length > 0) {
            const targetKey = playlistKeys[0];
            meta.songs[targetKey] = meta.songs[targetKey] || [];
            for (const song of undefinedSongs) {
                const sId = song.id || song._id;
                if (!meta.songs[targetKey].some(s => (s.id || s._id) === sId)) {
                    meta.songs[targetKey].push({ ...song, id: sId, _id: sId });
                }
            }
            if (meta.playlists[targetKey]) {
                meta.playlists[targetKey].songCount = meta.songs[targetKey].length;
                meta.playlists[targetKey].sizeBytes = meta.songs[targetKey].reduce(
                    (acc, s) => acc + (s.totalBytes || 0),
                    0
                );
            }
        }
        delete meta.songs["undefined"];
        changed = true;
    }

    // 3. Migrate any songs stored under "local-xxx" keys into the canonical "xxx"
    for (const key of Object.keys(meta.songs)) {
        if (!Array.isArray(meta.songs[key])) continue;
        if (key.startsWith("local-")) {
            const targetKey = key.replace(/^local-/, "");
            meta.songs[targetKey] = meta.songs[targetKey] || [];
            for (const song of meta.songs[key]) {
                const sId = song.id || song._id;
                if (!meta.songs[targetKey].some(s => (s.id || s._id) === sId)) {
                    meta.songs[targetKey].push({ ...song, id: sId, _id: sId });
                }
            }
            delete meta.songs[key];
            changed = true;
            if (meta.playlists[targetKey]) {
                meta.playlists[targetKey].songCount = meta.songs[targetKey].length;
                meta.playlists[targetKey].sizeBytes = meta.songs[targetKey].reduce(
                    (acc, s) => acc + (s.totalBytes || 0),
                    0
                );
            }
        }
    }

    // 4. Ensure all songs in all playlists have id and _id, and sync playlist counts
    for (const pId of Object.keys(meta.songs)) {
        if (!Array.isArray(meta.songs[pId])) continue;
        for (const s of meta.songs[pId]) {
            const sId = s.id || s._id;
            if (sId) {
                if (!s.id) { s.id = sId; changed = true; }
                if (!s._id) { s._id = sId; changed = true; }
            }
        }
        if (meta.playlists[pId]) {
            meta.playlists[pId].songCount = meta.songs[pId].length;
            meta.playlists[pId].sizeBytes = meta.songs[pId].reduce(
                (acc, s) => acc + (s.totalBytes || 0),
                0
            );
        }
    }

    return changed;
};

const getMetaFile = () => {
    const downloadsDir = new Directory(Paths.document, "downloads");
    if (!downloadsDir.exists) downloadsDir.create();
    return new File(downloadsDir, "meta.json");
};

const getMeta = async () => {
    if (cachedMeta) return cachedMeta;
    try {
        // Try MMKV cache first
        const mmkvData = storage.getString("downloads_meta");
        if (mmkvData) {
            try {
                const parsed = JSON.parse(mmkvData);
                if (parsed && typeof parsed === "object") {
                    cachedMeta = parsed;
                    repairMeta(cachedMeta);
                    buildLookupMap(cachedMeta);
                    return cachedMeta;
                }
            } catch (e) {}
        }

        const file = getMetaFile();
        if (!file.exists) {
            cachedMeta = { playlists: {}, songs: {} };
            return cachedMeta;
        }
        const content = await file.text();
        cachedMeta = JSON.parse(content);
        const repaired = repairMeta(cachedMeta);
        buildLookupMap(cachedMeta);
        try {
            storage.set("downloads_meta", JSON.stringify(cachedMeta));
            if (repaired) {
                await file.write(JSON.stringify(cachedMeta));
            }
        } catch (e) {}
        return cachedMeta;
    } catch (e) {
        console.log("Error loading meta from file, attempting MMKV fallback:", e);
        try {
            const mmkvData = storage.getString("downloads_meta");
            if (mmkvData) {
                cachedMeta = JSON.parse(mmkvData);
                repairMeta(cachedMeta);
                buildLookupMap(cachedMeta);
                return cachedMeta;
            }
        } catch (err) {}
        cachedMeta = { playlists: {}, songs: {} };
        return cachedMeta;
    }
};

const saveMeta = async meta => {
    cachedMeta = meta;
    buildLookupMap(meta);
    try {
        storage.set("downloads_meta", JSON.stringify(meta));
    } catch (e) {
        console.log("Failed to save meta to MMKV:", e);
    }
    try {
        const file = getMetaFile();
        await file.write(JSON.stringify(meta));
    } catch (e) {
        console.log("Failed to save meta to file:", e);
    }
};

export const getDownloadedPlaylists = async () => {
    const meta = await getMeta();
    return Object.values(meta.playlists)
        .map(p => {
            const rawId = String(p.id || p._id || "");
            const pId = rawId.replace(/^local-/, "");
            const songs = meta.songs[pId] || meta.songs[rawId] || [];
            return {
                ...p,
                id: pId,
                _id: pId,
                songCount: songs.length || p.songCount || 0,
                sizeBytes: songs.reduce((acc, s) => acc + (s.totalBytes || 0), 0) || p.sizeBytes || 0,
                cover: p.cover || (songs[0]?.cover || songs[0]?.artwork || null)
            };
        })
        .filter(p => p.id && p.id !== "undefined");
};

export const getDownloadedSongs = async playlistId => {
    const meta = await getMeta();
    if (!playlistId) return [];
    const rawId = String(playlistId);
    const cleanId = rawId.replace(/^local-/, "");
    const withHyphen = `local-${cleanId}`;
    const cleanUnderscore = cleanId.replace(/^local_/, "");
    const withUnderscore = `local_${cleanUnderscore}`;

    const candidateKeys = [cleanId, rawId, withHyphen, cleanUnderscore, withUnderscore];
    const uniqueKeys = [...new Set(candidateKeys)];

    const songMap = new Map();
    for (const key of uniqueKeys) {
        const list = meta.songs[key];
        if (Array.isArray(list)) {
            for (const s of list) {
                const sId = s.id || s._id;
                if (sId && !songMap.has(sId)) {
                    songMap.set(sId, { ...s, id: sId, _id: sId });
                }
            }
        }
    }
    return Array.from(songMap.values());
};

export const saveDownloadedPlaylist = async playlist => {
    return new Promise(resolve => {
        metaMutex = metaMutex.then(async () => {
            try {
                const meta = await getMeta();
                const rawId = String(playlist.id || playlist._id || "");
                const pId = rawId.replace(/^local-/, "");
                if (pId && pId !== "undefined") {
                    meta.playlists[pId] = {
                        ...(meta.playlists[pId] || {}),
                        ...playlist,
                        id: pId,
                        _id: pId
                    };
                    await saveMeta(meta);
                    useDownloadStatus.getState().bumpDownloadVersion?.();
                }
            } catch (e) {
                console.log("Failed to save playlist meta:", e);
            }
            resolve();
        });
    });
};

export const deleteDownloadedPlaylist = async playlistId => {
    if (!playlistId) return;
    const rawId = String(playlistId);
    const cleanId = rawId.replace(/^local-/, "");

    // 1. Cancel active download tasks
    const pendingSongs = [
        ...(useDownloadStatus.getState().downloadingPlaylists[cleanId] || []),
        ...(useDownloadStatus.getState().downloadingPlaylists[rawId] || []),
        ...(useDownloadStatus.getState().downloadingPlaylists[`local-${cleanId}`] || [])
    ];
    const allTasks = useDownloadStatus.getState().downloadTasks;

    for (const song of pendingSongs) {
        const songId = song.id || song._id;
        for (const pid of [cleanId, rawId, `local-${cleanId}`]) {
            const taskKey = `${pid}:${songId}`;
            const task = allTasks[taskKey];
            if (task) {
                try {
                    await task.cancelAsync();
                } catch (e) {}
            }
            storage.delete(`download_task_${pid}:${songId}`);
        }
        useDownloadStatus.getState().removeDownloadingSong(songId);
    }

    useDownloadStatus.setState(state => {
        const { [cleanId]: _1, [rawId]: _2, [`local-${cleanId}`]: _3, ...rest } = state.downloadingPlaylists;
        return { downloadingPlaylists: rest };
    });

    // 2 & 3. Delete files safely and clear state
    return new Promise(resolve => {
        metaMutex = metaMutex.then(async () => {
            try {
                const meta = await getMeta();
                const songs = await getDownloadedSongs(cleanId);

                const downloadsDir = new Directory(Paths.document, "downloads");
                const playlistDir = new Directory(downloadsDir, cleanId);
                let playlistDirSafeToDelete = true;

                for (const song of songs) {
                    const songId = song.id || song._id;
                    let isShared = false;
                    for (const pId in meta.songs) {
                        if (pId !== cleanId && pId !== rawId && pId !== `local-${cleanId}` &&
                            meta.songs[pId].find(s => (s.id || s._id) === songId)) {
                            isShared = true;
                            break;
                        }
                    }

                    if (isShared) {
                        if (song.localUrl && (song.localUrl.includes(`/${cleanId}/`) || song.localUrl.includes(`/${rawId}/`))) {
                            playlistDirSafeToDelete = false;
                        }
                    } else if (song.localUrl) {
                        try {
                            const parts = song.localUrl.split('/');
                            const fileName = parts[parts.length - 1];
                            const parentDirName = parts[parts.length - 2];
                            const targetDir = new Directory(downloadsDir, parentDirName);
                            new File(targetDir, fileName).delete();
                            const extensions = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
                            for (const ext of extensions) {
                                try { new File(targetDir, `${songId}_cover.${ext}`).delete(); } catch(e){}
                            }
                            const videoExts = ['mp4', 'webm', 'mov'];
                            for (const ext of videoExts) {
                                try { new File(targetDir, `${songId}_video.${ext}`).delete(); } catch(e){}
                            }
                            try { new File(targetDir, `${songId}_lyrics.json`).delete(); } catch(e){}
                        } catch(e) {}
                    }
                }

                if (playlistDirSafeToDelete && playlistDir.exists) {
                    playlistDir.delete();
                } else if (playlistDir.exists) {
                    try { new File(playlistDir, 'playlist_cover.jpg').delete(); } catch(e){}
                    try { new File(playlistDir, 'playlist_cover.png').delete(); } catch(e){}
                }

                delete meta.playlists[cleanId];
                delete meta.playlists[rawId];
                delete meta.playlists[`local-${cleanId}`];
                delete meta.songs[cleanId];
                delete meta.songs[rawId];
                delete meta.songs[`local-${cleanId}`];
                await saveMeta(meta);
                useDownloadStatus.getState().bumpDownloadVersion?.();
                try {
                    const { usePlayer } = require("../../store/player.js");
                    if (usePlayer.getState().onLocalSongDeleted) {
                        usePlayer.getState().onLocalSongDeleted();
                    }
                } catch (e) {}
            } catch (e) {
                console.log("Failed to clear playlist meta:", e);
            }
            resolve();
        });
    });
};

export const deleteDownloadedSong = async (playlistId, songId) => {
    if (!playlistId || !songId) return;
    const rawId = String(playlistId);
    const cleanId = rawId.replace(/^local-/, "");

    // Delete the file only if not shared
    try {
        const meta = await getMeta();
        let isShared = false;
        for (const pId in meta.songs) {
            if (pId !== cleanId && pId !== rawId && pId !== `local-${cleanId}` &&
                meta.songs[pId].find(s => (s.id || s._id) === songId)) {
                isShared = true;
                break;
            }
        }
        
        if (!isShared) {
            const songs = await getDownloadedSongs(cleanId);
            const song = songs.find(s => (s.id || s._id) === songId);
            const downloadsDir = new Directory(Paths.document, "downloads");
            let targetDir = new Directory(downloadsDir, cleanId);
            
            if (song && song.localUrl) {
                const parts = song.localUrl.split('/');
                const parentDirName = parts[parts.length - 2];
                targetDir = new Directory(downloadsDir, parentDirName);
            }
            
            const file = new File(targetDir, `${songId}.mp3`);
            if (file.exists) file.delete();
            const extensions = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
            for (const ext of extensions) {
                const coverFile = new File(targetDir, `${songId}_cover.${ext}`);
                if (coverFile.exists) { try { coverFile.delete(); } catch(e) {} }
            }
            const videoExtensions = ['mp4', 'webm', 'mov'];
            for (const ext of videoExtensions) {
                const videoFile = new File(targetDir, `${songId}_video.${ext}`);
                if (videoFile.exists) { try { videoFile.delete(); } catch(e) {} }
            }
            const lyricsFile = new File(targetDir, `${songId}_lyrics.json`);
            if (lyricsFile.exists) { try { lyricsFile.delete(); } catch(e) {} }
        }
    } catch (e) {
        console.log("Failed to delete song file or cover:", e);
    }

    return new Promise(resolve => {
        metaMutex = metaMutex.then(async () => {
            try {
                const meta = await getMeta();
                for (const pid of [cleanId, rawId, `local-${cleanId}`]) {
                    if (meta.songs[pid]) {
                        const idx = meta.songs[pid].findIndex(s => (s.id || s._id) === songId);
                        if (idx !== -1) {
                            meta.songs[pid].splice(idx, 1);
                        }
                        if (meta.songs[pid].length === 0) {
                            delete meta.songs[pid];
                            delete meta.playlists[pid];
                        } else if (meta.playlists[pid]) {
                            meta.playlists[pid].songCount = meta.songs[pid].length;
                            meta.playlists[pid].sizeBytes = meta.songs[pid].reduce(
                                (acc, s) => acc + (s.totalBytes || 0),
                                0
                            );
                        }
                    }
                }
                await saveMeta(meta);
                useDownloadStatus.getState().bumpDownloadVersion?.();
                try {
                    const { usePlayer } = require("../../store/player.js");
                    if (usePlayer.getState().onLocalSongDeleted) {
                        usePlayer.getState().onLocalSongDeleted();
                    }
                } catch (e) {}
            } catch (e) {
                console.log("Failed to delete song meta:", e);
            }
            resolve();
        });
    });
};

export const downloadSongToLocal = async (song, playlistId, downloadVideo = false) => {
    try {
        if (!song.url) return null;

        const songId = song.id || song._id;
        
        // 1. Check if song already exists in any playlist
        const meta = await getMeta();
        let existingSong = null;
        let existingPlaylistId = null;
        for (const pId in meta.songs) {
            const found = meta.songs[pId].find(s => (s.id || s._id) === songId);
            if (found && found.localUrl) {
                existingSong = found;
                existingPlaylistId = pId;
                break;
            }
        }

        const downloadsDir = new Directory(Paths.document, "downloads");
        let targetPlaylistDir;

        if (existingSong && existingSong.localUrl) {
            const parts = existingSong.localUrl.split('/');
            const parentDirName = parts[parts.length - 2];
            targetPlaylistDir = new Directory(downloadsDir, parentDirName);
        } else {
            targetPlaylistDir = new Directory(downloadsDir, String(playlistId));
            targetPlaylistDir.create({ idempotent: true, intermediates: true });
        }

        let needsAudio = true;
        let localAudioUrl = null;
        let localCoverUrl = null;
        let localVideoUrl = null;
        
        const hasVideoToDownload = downloadVideo && song.videoUrl && !song.videoUrl.startsWith("file://");
        let needsVideo = hasVideoToDownload;
        
        if (existingSong) {
            needsAudio = false;
            localAudioUrl = existingSong.localUrl;
            localCoverUrl = existingSong.cover || existingSong.artwork;
            if (existingSong.videoUrl && existingSong.videoUrl.startsWith("file://")) {
                needsVideo = false;
                localVideoUrl = existingSong.videoUrl;
            } else if (!hasVideoToDownload) {
                needsVideo = false;
            }
            
            if (!needsVideo) {
                useDownloadStatus.getState().updateSongProgress(playlistId, songId, {
                    bytesWritten: existingSong.totalBytes || 1,
                    totalBytes: existingSong.totalBytes || 1,
                    progress: 1,
                    status: "downloading"
                });
                return {
                    localUrl: localAudioUrl,
                    localCoverUrl,
                    localVideoUrl,
                    totalBytes: existingSong.totalBytes || 1
                };
            }
        }

        let audioBytesWritten = 0;
        let audioTotalBytes = existingSong ? (existingSong.totalBytes || 0) : 0;
        let videoBytesWritten = 0;
        let videoTotalBytes = 0;

        let lastProgressTime = 0;
        let lastProgressValue = 0;

        const throttledUpdateProgress = (progress, bytesWritten, totalBytes) => {
            const now = Date.now();
            const progressDiff = Math.abs(progress - lastProgressValue);
            const timeDiff = now - lastProgressTime;
            if (progressDiff >= 0.01 || timeDiff >= 250 || progress >= 1) {
                lastProgressTime = now;
                lastProgressValue = progress;
                useDownloadStatus.getState().updateSongProgress(playlistId, songId, {
                    bytesWritten,
                    totalBytes,
                    progress,
                    status: "downloading"
                });
            }
        };

        const onAudioProgress = ({ bytesWritten, totalBytes }) => {
            audioBytesWritten = bytesWritten;
            audioTotalBytes = totalBytes;
            let progress = totalBytes > 0 ? bytesWritten / totalBytes : 0;
            if (hasVideoToDownload) progress *= 0.2;
            throttledUpdateProgress(
                progress,
                audioBytesWritten + videoBytesWritten,
                audioTotalBytes + videoTotalBytes
            );
        };

        const onVideoProgress = ({ bytesWritten, totalBytes }) => {
            videoBytesWritten = bytesWritten;
            videoTotalBytes = totalBytes;
            let progress = totalBytes > 0 ? bytesWritten / totalBytes : 0;
            const combinedProgress = existingSong ? progress : (0.2 + (progress * 0.8));
            throttledUpdateProgress(
                combinedProgress,
                audioTotalBytes + videoBytesWritten,
                audioTotalBytes + videoTotalBytes
            );
        };

        const taskKey = `${playlistId}:${songId}`;
        let downloadSuccess = true;

        if (needsAudio) {
            const ext = "mp3";
            const fileName = `${songId}.${ext}`;
            const file = new File(targetPlaylistDir, fileName);
            if (file.exists) { try { file.delete(); } catch(e) {} }

            const task = File.createDownloadTask(song.url, file, { onProgress: onAudioProgress });
            useDownloadStatus.setState(state => ({ downloadTasks: { ...state.downloadTasks, [taskKey]: task } }));

            downloadSuccess = false;
            try {
                await task.downloadAsync();
                downloadSuccess = true;
                localAudioUrl = file.uri;
            } catch (err) {
                console.log("Task download error:", err);
                if (file.exists) { try { file.delete(); } catch(e) {} }
            }

            const coverUrl = song.cover || song.artwork;
            if (downloadSuccess && coverUrl && !coverUrl.startsWith("file://")) {
                try {
                    let coverExt = "jpg";
                    const urlParts = coverUrl.split('?')[0].split('.');
                    if (urlParts.length > 1) {
                        const lastPart = urlParts[urlParts.length - 1];
                        if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(lastPart.toLowerCase())) coverExt = lastPart.toLowerCase();
                    }
                    const coverFileName = `${songId}_cover.${coverExt}`;
                    const coverFile = new File(targetPlaylistDir, coverFileName);
                    if (coverFile.exists) { try { coverFile.delete(); } catch(e) {} }
                    const coverTask = File.createDownloadTask(coverUrl, coverFile);
                    await coverTask.downloadAsync();
                    localCoverUrl = coverFile.uri;
                } catch (e) {
                    console.log("Cover download error:", e);
                }
            } else if (downloadSuccess) {
                localCoverUrl = coverUrl;
            }
        }

        if (downloadSuccess && needsVideo) {
            try {
                let videoExt = "mp4";
                const urlParts = song.videoUrl.split('?')[0].split('.');
                if (urlParts.length > 1) {
                    const lastPart = urlParts[urlParts.length - 1];
                    if (['mp4', 'webm', 'mov'].includes(lastPart.toLowerCase())) videoExt = lastPart.toLowerCase();
                }
                const videoFileName = `${songId}_video.${videoExt}`;
                const videoFile = new File(targetPlaylistDir, videoFileName);
                if (videoFile.exists) { try { videoFile.delete(); } catch(e) {} }

                const videoTask = File.createDownloadTask(song.videoUrl, videoFile, { onProgress: onVideoProgress });
                useDownloadStatus.setState(state => ({ downloadTasks: { ...state.downloadTasks, [taskKey]: videoTask } }));

                await videoTask.downloadAsync();
                localVideoUrl = videoFile.uri;

                // Important: Update meta for all playlists that share this song
                if (existingSong) {
                    metaMutex = metaMutex.then(async () => {
                        try {
                            const freshMeta = await getMeta();
                            let changed = false;
                            for (const pId in freshMeta.songs) {
                                const s = freshMeta.songs[pId].find(x => (x.id || x._id) === songId);
                                if (s && !s.videoUrl?.startsWith("file://")) {
                                    s.videoUrl = localVideoUrl;
                                    changed = true;
                                }
                            }
                            if (changed) await saveMeta(freshMeta);
                        } catch(e) {}
                    });
                }
            } catch (e) {
                console.log("Video download error:", e);
            }
        }

        const legacyTaskKey = `download_task_${playlistId}:${songId}`;
        storage.delete(legacyTaskKey);

        useDownloadStatus.setState(state => {
            const { [taskKey]: _, ...rest } = state.downloadTasks;
            return { downloadTasks: rest };
        });

        if (downloadSuccess) {
            try {
                const lyricsFile = new File(targetPlaylistDir, `${songId}_lyrics.json`);
                if (!lyricsFile.exists) {
                    let lyricsData = (song.lyrics?.length || song.lyricsAsText?.length) ? {
                        lyrics: song.lyrics || [],
                        lyricsAsText: song.lyricsAsText || [],
                        synced: song.synced || false
                    } : null;

                    if (!lyricsData) {
                        try {
                            const { getLyricsForTrack } = require("../lyricsService.js");
                            lyricsData = await getLyricsForTrack(song);
                        } catch (e) {}
                    }

                    if (lyricsData && (lyricsData.lyrics?.length || lyricsData.lyricsAsText?.length)) {
                        await lyricsFile.write(JSON.stringify(lyricsData));
                    }
                }
            } catch (e) {}
        }

        const totalBytes =
            (audioTotalBytes + videoTotalBytes) ||
            (audioBytesWritten + videoBytesWritten) ||
            (existingSong?.totalBytes || 0);
        return downloadSuccess ? { localUrl: localAudioUrl, localCoverUrl, localVideoUrl, totalBytes } : null;
    } catch (e) {
        console.log("Download error:", e, e?.message);
        return null;
    }
};
export const downloadPlaylistSongs = async (
    playlist,
    songsToDownload,
    concurrency = 1,
    onProgress,
    downloadVideo = false
) => {
    if (typeof concurrency === 'function') {
        downloadVideo = typeof onProgress === 'boolean' ? onProgress : false;
        onProgress = concurrency;
        concurrency = 1;
    } else if (typeof onProgress === 'boolean') {
        downloadVideo = onProgress;
        onProgress = undefined;
    }

    const rawPlaylistId = String(playlist.id || playlist._id || "local_my_downloads");
    const playlistId = rawPlaylistId.replace(/^local-/, "");

    let downloadedSongs = await getDownloadedSongs(playlistId);

    let localPlaylistCover = playlist.cover;
    if (playlist.cover && !playlist.cover.startsWith("file://")) {
        try {
            const downloadsDir = new Directory(Paths.document, "downloads");
            const playlistDir = new Directory(downloadsDir, playlistId);
            playlistDir.create({ idempotent: true, intermediates: true });
            
            let coverExt = "jpg";
            const urlParts = playlist.cover.split('?')[0].split('.');
            if (urlParts.length > 1) {
                const lastPart = urlParts[urlParts.length - 1];
                if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(lastPart.toLowerCase())) {
                    coverExt = lastPart.toLowerCase();
                }
            }
            const coverFileName = `playlist_cover.${coverExt}`;
            const coverFile = new File(playlistDir, coverFileName);
            
            if (!coverFile.exists) {
                const coverTask = File.createDownloadTask(playlist.cover, coverFile);
                await coverTask.downloadAsync();
            }
            localPlaylistCover = coverFile.uri;
        } catch (e) {
            console.log("Playlist cover download error:", e);
        }
    }

    await saveDownloadedPlaylist({
        id: playlistId,
        _id: playlistId,
        name: playlist.name,
        cover: localPlaylistCover,
        songCount: downloadedSongs.length,
        sizeBytes: downloadedSongs.reduce(
            (acc, s) => acc + (s.totalBytes || 0),
            0
        )
    });

    const downloadingTasks = useDownloadStatus.getState().downloadTasks;
    const pendingSongs = songsToDownload.filter(
        song =>
            !downloadedSongs.find(
                s => (s.id || s._id) === (song.id || song._id)
            ) && !downloadingTasks[`${playlistId}:${song.id || song._id}`]
    );
    if (pendingSongs.length > 0) {
        useDownloadStatus
            .getState()
            .setDownloadingPlaylist(playlistId, pendingSongs);
    }

    let currentIndex = 0;
    let progressCount = 0;

    const worker = async () => {
        while (currentIndex < songsToDownload.length) {
            const index = currentIndex++;
            const song = songsToDownload[index];
            const songId = song.id || song._id;

            const isStillPending = useDownloadStatus.getState().downloadingPlaylists[playlistId]?.find(s => (s.id || s._id) === songId);
            if (!isStillPending) {
                // The song was cancelled while queued!
                if (onProgress) {
                    progressCount++;
                    onProgress(progressCount, songsToDownload.length, 1);
                }
                continue;
            }

            const taskKey = `${playlistId}:${songId}`;
            const isDownloading = !!useDownloadStatus.getState().downloadTasks[taskKey];
            if (downloadedSongs.find(s => (s.id || s._id) === songId) || isDownloading) {
                if (onProgress) {
                    progressCount++;
                    onProgress(progressCount, songsToDownload.length, 1);
                }
                continue;
            }

            useDownloadStatus.getState().setDownloadingSong(songId, "downloading");

            const downloadResult = await downloadSongToLocal(song, playlistId, downloadVideo);

            useDownloadStatus.getState().removeDownloadingSong(songId);

            if (downloadResult && downloadResult.localUrl) {
                const { localUrl, localCoverUrl, localVideoUrl, totalBytes } = downloadResult;

                const { lyrics, lyricsAsText, ...cleanSong } = song;
                const songToSave = {
                    ...cleanSong,
                    id: songId,
                    _id: songId,
                    cloudUrl: song.cloudUrl || song.url,
                    localUrl,
                    isLocal: true,
                    url: localUrl,
                    totalBytes: totalBytes || 0
                };
                
                if (localCoverUrl) {
                    songToSave.cover = localCoverUrl;
                    songToSave.artwork = localCoverUrl;
                }
                
                if (localVideoUrl) {
                    songToSave.videoUrl = localVideoUrl;
                }

                await new Promise(resolve => {
                    metaMutex = metaMutex.then(async () => {
                        try {
                            const meta = await getMeta();
                            meta.songs[playlistId] = meta.songs[playlistId] || [];
                            if (!meta.songs[playlistId].find(s => (s.id || s._id) === songId)) {
                                meta.songs[playlistId].push(songToSave);
                                meta.playlists[playlistId] = meta.playlists[playlistId] || {};
                                meta.playlists[playlistId].id = playlistId;
                                meta.playlists[playlistId]._id = playlistId;
                                meta.playlists[playlistId].songCount = meta.songs[playlistId].length;
                                meta.playlists[playlistId].sizeBytes = meta.songs[playlistId].reduce(
                                    (acc, s) => acc + (s.totalBytes || 0),
                                    0
                                );
                                await saveMeta(meta);
                                useDownloadStatus.getState().bumpDownloadVersion?.();
                                // Notify player to update its queue if it is currently playing this local playlist
                                const { usePlayer } = require("../../store/player.js");
                                if (usePlayer.getState().onLocalSongDownloaded) {
                                    usePlayer.getState().onLocalSongDownloaded();
                                }
                            }
                        } catch (err) {
                            console.log("Error saving meta:", err);
                        }
                        resolve();
                    });
                });
            }

            useDownloadStatus
                .getState()
                .removeDownloadingPlaylistSong(playlistId, songId);

            if (onProgress) {
                progressCount++;
                onProgress(progressCount, songsToDownload.length, 1);
            }
        }
    };

    const workers = [];
    for (let i = 0; i < concurrency; i++) {
        workers.push(worker());
    }
    await Promise.all(workers);
};

export const getLocalUrlForSong = async (songId) => {
    if (!cachedMeta) await getMeta();
    const info = songIdToLocalInfo.get(songId);
    return info ? info.localUrl : null;
};

export const getLocalSongInfo = async (songId) => {
    if (!cachedMeta) await getMeta();
    return songIdToLocalInfo.get(songId) || null;
};

export const readLocalLyrics = async (songId) => {
    try {
        const meta = await getMeta();
        for (const pId in meta.songs) {
            const song = meta.songs[pId].find(s => (s.id || s._id) === songId);
            if (song && song.localUrl) {
                const downloadsDir = new Directory(Paths.document, "downloads");
                const parts = song.localUrl.split('/');
                const parentDirName = parts[parts.length - 2];
                const targetDir = new Directory(downloadsDir, parentDirName);
                const file = new File(targetDir, `${songId}_lyrics.json`);
                if (file.exists) {
                    const text = await file.text();
                    return JSON.parse(text);
                }
            }
        }
    } catch (e) {
        console.log("Error reading local lyrics:", e);
    }
    return null;
};
