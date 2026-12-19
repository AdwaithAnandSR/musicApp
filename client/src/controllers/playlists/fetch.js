import axios from "@services/axios";

import { storage } from "@services/storage";
import { usePlayer } from "@store/player";

/**
 * @param {{ pageParam?: number; abortSignal?: AbortSignal }} [options]
 */
export const fetchPlaylists = async ({ pageParam = 1, abortSignal } = {}) => {
    try {
        const res = await axios.post(
            `/playlist/get`,
            {
                page: pageParam,
                limit: 20
            },
            abortSignal ? { signal: abortSignal } : undefined
        );

        if (res.data.playlists && pageParam === 1) {
            storage.set("playlists", JSON.stringify(res.data.playlists?.slice(0, 10)));
        }

        return res.data ?? { playlists: [], nextPage: null, hasMore: false };
    } catch (err) {
        console.log(err);
        throw err;
    }
};

/**
 * @param {{ pageParam?: string | number | null; limit?: number; playlistId?: string; artistName?: string; random?: boolean; seed?: number | null; search?: string; signal?: AbortSignal }} options
 */
export const getPlaylistSongs = async ({
    pageParam = null,
    limit = 50,
    playlistId,
    artistName,
    random = false,
    seed = null,
    search = "",
    signal
}) => {
    try {
        const params = { playlistId, limit };
        if (artistName) params.artistName = artistName;
        if (pageParam) params.cursor = pageParam;
        if (search && search.trim()) params.search = search.trim();
        if (random) {
            params.random = true;
            if (seed !== null && seed !== undefined) {
                params.seed = seed;
            }
        }

        const { data } = await axios.get("/playlist/getSongs", { params, signal });

        if (!search || !search.trim()) {
            const queueId = artistName ? `artist_${artistName}` : playlistId;
            await usePlayer
                .getState()
                .appendToQueue(queueId, data?.musics ?? [], random, seed);
        }

        return data ?? { musics: [], nextCursor: null };
    } catch (err) {
        console.log(err);
        throw err;
    }
};

/**
 * Lightweight remote playlist search without heavy song/cover joins.
 * @param {{ query?: string; signal?: AbortSignal }} [options]
 */
export const searchPlaylists = async ({ query = "", signal } = {}) => {
    try {
        const trimmed = typeof query === "string" ? query.trim() : "";
        const params = trimmed ? { q: trimmed } : undefined;
        const res = await axios.get("/playlist/search", {
            params,
            signal
        });
        return res.data ?? { playlists: [] };
    } catch (err) {
        if (err?.name !== "CanceledError" && err?.code !== "ERR_CANCELED") {
            console.log(err);
        }
        throw err;
    }
};

/**
 * @param {{ pageParam?: number; search?: string; signal?: AbortSignal }} [options]
 */
export const fetchArtists = async ({ pageParam = 1, search = "", signal } = {}) => {
    try {
        const params = {
            page: pageParam,
            limit: 20
        };
        if (search && search.trim()) {
            params.search = search.trim();
        }
        const res = await axios.get(`/playlist/artists`, {
            params,
            signal
        });
        return res.data ?? { playlists: [], nextPage: null };
    } catch (err) {
        if (err?.name !== "CanceledError" && err?.code !== "ERR_CANCELED") {
            console.log(err);
        }
        throw err;
    }
};

