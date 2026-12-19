import api from "./axios.js";
import { readLocalLyrics } from "./downloads/downloadService.js";
import { createLruCache } from "./lruCache.js";

// Bounded in-memory LRU cache for lyrics: songId -> { lyrics, lyricsAsText, synced }
const lyricsCache = createLruCache(80);

export const getLyricsForTrack = async (track) => {
    if (!track) return null;
    const songId = track._id || track.id;
    if (!songId) return null;

    // 1. If already on track object
    if (track.lyrics && track.lyrics.length > 0) {
        return {
            lyrics: track.lyrics,
            lyricsAsText: track.lyricsAsText || [],
            synced: track.synced || false
        };
    }

    // 2. Check in-memory cache (promotes entry to most-recently-used)
    const cachedLyrics = lyricsCache.get(songId);
    if (cachedLyrics) {
        return cachedLyrics;
    }

    // 3. If local/downloaded, check local storage
    if (track.isLocal || (track.url && track.url.startsWith("file://"))) {
        const localData = await readLocalLyrics(songId);
        if (localData) {
            lyricsCache.set(songId, localData);
            return localData;
        }
    }

    // 4. Fetch from server
    try {
        const res = await api.get(`/lyrics/${songId}`);
        const data = {
            lyrics: res.data?.lyrics || [],
            lyricsAsText: res.data?.lyricsAsText || [],
            synced: res.data?.synced || false
        };
        lyricsCache.set(songId, data);
        return data;
    } catch (_e) {
        return {
            lyrics: [],
            lyricsAsText: [],
            synced: track.synced || false
        };
    }
};

export default { getLyricsForTrack };
