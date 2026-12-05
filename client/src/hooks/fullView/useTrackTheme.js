import { useEffect, useState } from "react";

import {
    deriveTrackTheme,
    getCachedTrackColors,
    getTrackId,
    prefetchAdjacentTrackMedia,
    resolveTrackColors,
} from "@services/trackColorsService.js";
import { usePlayer } from "@store/player";
import { getAdjacentTracks } from "@utils/playlistUtils.js";

/**
 * Resolves and caches theme colors for the active track only, while warming
 * adjacent track artwork/colors in the background without triggering parent re-renders.
 */
export const useTrackTheme = (
    trackId,
    coverUrl,
    { prefetchAdjacent = true, fallback = "#fd47bd" } = {},
) => {
    const [resolvedEntry, setResolvedEntry] = useState(() => {
        const track = usePlayer.getState().currentTrack;
        return {
            trackId: getTrackId(track) || null,
            colors: getCachedTrackColors(track),
        };
    });

    useEffect(() => {
        let isCurrent = true;
        const currentTrack = usePlayer.getState().currentTrack;
        const cached = getCachedTrackColors(currentTrack);

        if (cached) {
            setResolvedEntry((prev) =>
                prev.trackId === trackId && prev.colors === cached
                    ? prev
                    : { trackId: trackId || null, colors: cached },
            );
            void resolveTrackColors(currentTrack, {
                syncPlayerTrack: true,
                fallback,
            });
        } else if (trackId && coverUrl) {
            resolveTrackColors(currentTrack, {
                syncPlayerTrack: true,
                fallback,
            }).then((colors) => {
                if (!isCurrent || !colors) return;
                setResolvedEntry({ trackId, colors });
            });
        } else {
            setResolvedEntry({ trackId: trackId || null, colors: null });
        }

        return () => {
            isCurrent = false;
        };
    }, [trackId, coverUrl, fallback]);

    useEffect(() => {
        if (!prefetchAdjacent) return;
        let lastAdjKey = "";
        const prefetchFromState = (state) => {
            const { nextTrack, prevTrack } = getAdjacentTracks(state);
            const nextId = getTrackId(nextTrack) || "";
            const prevId = getTrackId(prevTrack) || "";
            const nextUrl = nextTrack?.cover || nextTrack?.artwork || "";
            const prevUrl = prevTrack?.cover || prevTrack?.artwork || "";
            const key = `${nextId}:${nextUrl}|${prevId}:${prevUrl}`;
            if (key === lastAdjKey) return;
            lastAdjKey = key;
            prefetchAdjacentTrackMedia(nextTrack, prevTrack);
        };

        prefetchFromState(usePlayer.getState());
        return usePlayer.subscribe((state) => {
            prefetchFromState(state);
        });
    }, [trackId, prefetchAdjacent]);

    const colors =
        (resolvedEntry.trackId === trackId ? resolvedEntry.colors : null) ||
        getCachedTrackColors({ _id: trackId });

    return {
        colors,
        ...deriveTrackTheme(colors),
    };
};
