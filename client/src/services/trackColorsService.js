import { Image } from "expo-image";
import { getColors } from "react-native-image-colors";

import { isDarkColor, makeLightColor } from "@services/colors";
import { usePlayer } from "@store/player.js";
import { createLruCache } from "./lruCache.js";

const trackColorCache = createLruCache(120);
const inFlightColorLookups = new Map();

export const getTrackId = (track) => track?._id || track?.id;

const hasNonEmptyColors = (colors) =>
    Boolean(colors && typeof colors === "object" && Object.keys(colors).length > 0);

export const getCachedTrackColors = (track) => {
    if (hasNonEmptyColors(track?.colors)) {
        return track.colors;
    }
    const id = getTrackId(track);
    if (id) {
        return trackColorCache.get(id) ?? null;
    }
    return null;
};

const syncCurrentTrackColors = (targetId, resolvedColors) => {
    if (!targetId || !hasNonEmptyColors(resolvedColors)) return;
    usePlayer.setState((state) => {
        if (!state.currentTrack) return state;
        const currentId = getTrackId(state.currentTrack);
        if (currentId !== targetId) return state;
        if (hasNonEmptyColors(state.currentTrack.colors)) {
            return state;
        }
        return {
            currentTrack: { ...state.currentTrack, colors: resolvedColors },
        };
    });
};

export const resolveTrackColors = async (
    track,
    { syncPlayerTrack = false, fallback = "#fd47bd" } = {},
) => {
    const trackId = getTrackId(track);
    const cached = getCachedTrackColors(track);
    if (cached) {
        if (trackId && !trackColorCache.has(trackId)) {
            trackColorCache.set(trackId, cached);
        }
        if (syncPlayerTrack && !hasNonEmptyColors(track?.colors)) {
            syncCurrentTrackColors(trackId, cached);
        }
        return cached;
    }

    const url = track?.cover || track?.artwork;
    if (!trackId || !url) return null;

    let lookup = inFlightColorLookups.get(trackId);
    if (!lookup) {
        lookup = getColors(url, {
            fallback,
            cache: true,
            key: trackId || url,
        })
            .then((resolved) => {
                if (hasNonEmptyColors(resolved)) {
                    trackColorCache.set(trackId, resolved);
                    return resolved;
                }
                return null;
            })
            .catch(() => null)
            .finally(() => {
                if (inFlightColorLookups.get(trackId) === lookup) {
                    inFlightColorLookups.delete(trackId);
                }
            });
        inFlightColorLookups.set(trackId, lookup);
    }

    const resolved = await lookup;
    if (resolved && syncPlayerTrack) {
        syncCurrentTrackColors(trackId, resolved);
    }
    return resolved;
};

export const prefetchAdjacentTrackMedia = (nextTrack, prevTrack) => {
    for (const track of [nextTrack, prevTrack]) {
        if (!track) continue;
        const url = track.cover || track.artwork;
        if (url) {
            Image.prefetch(url, "memory-disk").catch(() => {});
        }
        void resolveTrackColors(track, { syncPlayerTrack: false });
    }
};

export const deriveTrackTheme = (colors) => {
    const topColor =
        colors?.darkVibrant ||
        colors?.dominant ||
        colors?.average ||
        "#111111";

    const lightColor = isDarkColor(colors?.lightVibrant)
        ? makeLightColor(colors?.lightVibrant)
        : colors?.lightVibrant;

    return {
        topColor,
        lightColor,
        accentColor: lightColor || "#FFFFFF",
        shadowColor: colors?.lightMuted,
        dominantColor: colors?.dominant,
    };
};
