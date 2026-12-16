import axios from "@services/axios";
import { normalizeSongs } from "@utils/playlistUtils.js";

/**
 * @param {{ query?: string; text?: string; page?: number; limit?: number; group?: string; signal?: AbortSignal }} [options]
 */
const searchSongs = async ({
    query,
    text,
    page = 1,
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
            detectedEntity: null,
            groupedPlaylists: [],
        };
    }

    const params = {
        q: trimmed,
        page,
        limit,
    };
    if (typeof group === "string" && group.trim()) {
        params.group = group.trim();
    }

    const res = await axios.get("/api/search/smart", {
        params,
        signal,
    });

    const data = res.data ?? {};
    const songs = normalizeSongs(data.songs);
    const groupedPlaylists = Array.isArray(data.groupedPlaylists)
        ? data.groupedPlaylists.map((item) => ({
              ...item,
              songs: normalizeSongs(item?.songs),
          }))
        : [];

    return {
        songs,
        hasMore: Boolean(data.hasMore),
        nextPage: data.nextPage ?? null,
        detectedEntity: data.detectedEntity ?? null,
        groupedPlaylists,
    };
};

export default searchSongs;
