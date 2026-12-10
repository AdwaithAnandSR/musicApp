import axios from "@services/axios";
import { normalizeSongs } from "@utils/playlistUtils.js";

const searchSongs = async ({ query, text, limit, signal } = {}) => {
    const rawQuery = typeof query === "string" ? query : text;
    const trimmed = typeof rawQuery === "string" ? rawQuery.trim() : "";

    if (!trimmed) {
        return {
            songs: [],
            detectedEntity: null,
            groupedPlaylists: [],
        };
    }

    const params = { q: trimmed };
    if (limit !== undefined && limit !== null) {
        params.limit = limit;
    }

    const res = await axios.get("/api/search/smart", {
        params,
        signal,
    });

    const data = res.data ?? {};
    const songs = normalizeSongs(data.songs);
    const groupedPlaylists = Array.isArray(data.groupedPlaylists)
        ? data.groupedPlaylists.map((group) => ({
              ...group,
              songs: normalizeSongs(group?.songs),
          }))
        : [];

    return {
        songs,
        detectedEntity: data.detectedEntity ?? null,
        groupedPlaylists,
    };
};

export default searchSongs;
