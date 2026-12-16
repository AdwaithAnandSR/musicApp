import axios from "@services/axios";
import { normalizeSong } from "@utils/playlistUtils.js";

/**
 * @param {{ query?: string; text?: string; page?: number; offset?: number; limit?: number; group?: string; signal?: AbortSignal }} [options]
 */
const searchSongs = async ({
    query,
    text,
    page = 1,
    offset,
    limit = 25,
    group,
    signal,
} = {}) => {
    const rawQuery = typeof query === "string" ? query : text;
    const trimmed = typeof rawQuery === "string" ? rawQuery.trim() : "";

    if (!trimmed) {
        return {
            songs: [],
            hasMore: false,
            nextPage: null,
            nextOffset: null,
            totalCount: 0,
            detectedEntity: null,
            groupedPlaylists: [],
        };
    }

    const params = {
        q: trimmed,
        page,
        limit,
    };
    if (typeof offset === "number" && Number.isFinite(offset) && offset >= 0) {
        params.offset = Math.floor(offset);
    }
    if (typeof group === "string" && group.trim()) {
        params.group = group.trim();
    }

    const res = await axios.get("/api/search/smart", {
        params,
        signal,
    });

    const data = res.data ?? {};

    // Normalize every unique song once into a Map<id, Song> so page slices and
    // all smart-playlist buckets share the exact same normalized object references.
    const songMap = new Map();
    const getOrNormalizeSong = (rawSong) => {
        if (!rawSong || typeof rawSong !== "object") return null;
        const rawId = rawSong._id ?? rawSong.id;
        const key = rawId != null ? String(rawId) : "";
        if (key && songMap.has(key)) {
            return songMap.get(key);
        }
        const normalized = normalizeSong(rawSong);
        if (key) {
            songMap.set(key, normalized);
        }
        return normalized;
    };

    const songs = Array.isArray(data.songs)
        ? data.songs.map(getOrNormalizeSong).filter(Boolean)
        : [];

    if (Array.isArray(data.groupSongs)) {
        for (const rawSong of data.groupSongs) {
            getOrNormalizeSong(rawSong);
        }
    } else if (data.songsById && typeof data.songsById === "object") {
        for (const rawSong of Object.values(data.songsById)) {
            getOrNormalizeSong(rawSong);
        }
    }

    const groupedPlaylists = Array.isArray(data.groupedPlaylists)
        ? data.groupedPlaylists.map((item) => {
              let resolvedSongs = [];
              if (Array.isArray(item?.songIds)) {
                  resolvedSongs = item.songIds
                      .map((songId) =>
                          songId != null ? songMap.get(String(songId)) : null,
                      )
                      .filter(Boolean);
              } else if (Array.isArray(item?.songs)) {
                  resolvedSongs = item.songs
                      .map(getOrNormalizeSong)
                      .filter(Boolean);
              }
              return {
                  ...item,
                  count:
                      typeof item?.count === "number"
                          ? item.count
                          : resolvedSongs.length,
                  songs: resolvedSongs,
              };
          })
        : [];

    return {
        songs,
        hasMore: Boolean(data.hasMore),
        nextPage: data.nextPage ?? null,
        nextOffset:
            typeof data.nextOffset === "number" ? data.nextOffset : null,
        totalCount:
            typeof data.totalCount === "number" ? data.totalCount : null,
        detectedEntity: data.detectedEntity ?? null,
        groupedPlaylists,
    };
};

export default searchSongs;
