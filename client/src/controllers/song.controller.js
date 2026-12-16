import axios from "@services/axios";
import { usePlayer } from "@store/player";

/**
 * @param {{ pageParam?: { startAt?: number; cursor?: string | number | null }; abortSignal?: AbortSignal }} [options]
 */
export async function fetchSongs({ pageParam, abortSignal } = {}) {
    try {
        const startAt = pageParam?.startAt ?? 0;
        const cursor = pageParam?.cursor ?? startAt;

        const { data } = await axios.get(`/getGlobalSongs`, {
            params: { startAt, cursor },
            ...(abortSignal ? { signal: abortSignal } : {})
        });

        const result = {
            musics: data?.musics ?? [],
            hasMore: data?.hasMore ?? false,
            nextCursor: data?.nextCursor ?? null
        };

        usePlayer.getState().appendToQueue("HOME", result?.musics ?? []);

        return result;
    } catch (err) {
        console.log(err);
        throw err;
    }
}

export async function fetchSuggestedNext(songId, excludeIds = [], limit) {
    if (!songId) return [];

    try {
        const params = {};
        if (Array.isArray(excludeIds) && excludeIds.length > 0) {
            const cleaned = excludeIds
                .map((id) => (id ? String(id).trim() : ""))
                .filter(Boolean);
            if (cleaned.length > 0) {
                params.exclude = cleaned.join(",");
            }
        }
        if (Number.isFinite(limit) && limit > 0) {
            params.limit = limit;
        }

        const { data } = await axios.get(
            `/api/songs/${encodeURIComponent(songId)}/suggest-next`,
            { params },
        );

        return Array.isArray(data?.songs) ? data.songs : [];
    } catch (err) {
        console.log("Failed to fetch suggested next tracks:", err);
        throw err;
    }
}

