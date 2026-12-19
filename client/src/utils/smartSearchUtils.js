import { normalizeSongs } from "./playlistUtils.js";

export const QUICK_SEARCH_CHIPS = [
    "Driving",
    "Romantic",
    "Malayalam Classic",
    "Sleeping",
    "Morning",
    "Chill",
    "Workout",
    "Party",
];

export const getSongCoverUri = (song) => {
    const uri = song?.artwork || song?.cover;
    return typeof uri === "string" && uri.trim() ? uri.trim() : null;
};

export const getGroupCover = (group) => {
    if (typeof group?.cover === "string" && group.cover.trim()) {
        return group.cover.trim();
    }
    const songs = Array.isArray(group?.songs) ? group.songs : [];
    for (const song of songs) {
        const uri = getSongCoverUri(song);
        if (uri) return uri;
    }
    return null;
};

/**
 * Assigns a distinct cover URL from each group's songs whenever available,
 * spreading covers evenly so adjacent smart playlist cards do not repeat the same artwork.
 */
export const assignDistinctGroupCovers = (groupedPlaylists) => {
    if (!Array.isArray(groupedPlaylists) || groupedPlaylists.length === 0) {
        return [];
    }

    const coverUsage = new Map();

    return groupedPlaylists.map((group) => {
        const songs = Array.isArray(group?.songs) ? group.songs : [];
        let chosenCover = null;
        let lowestUsage = Infinity;

        for (const song of songs) {
            const uri = getSongCoverUri(song);
            if (!uri) continue;
            const count = coverUsage.get(uri) ?? 0;
            if (count < lowestUsage) {
                lowestUsage = count;
                chosenCover = uri;
                if (count === 0) break;
            }
        }

        if (chosenCover) {
            coverUsage.set(chosenCover, (coverUsage.get(chosenCover) ?? 0) + 1);
        }

        return {
            ...group,
            cover:
                chosenCover ||
                (typeof group?.cover === "string" && group.cover.trim()
                    ? group.cover.trim()
                    : null),
        };
    });
};

export const formatSongCountLabel = (count) => {
    const safeCount = Number.isFinite(count) ? count : 0;
    return `${safeCount} ${safeCount === 1 ? "song" : "songs"}`;
};

export const formatDetectedEntityLabel = (detectedEntity) => {
    if (!detectedEntity?.type || !detectedEntity?.value) return null;
    const labels = {
        artist: "Artist",
        movie: "Movie",
        language: "Language",
    };
    const prefix = labels[detectedEntity.type] || detectedEntity.type;
    return `${prefix} · ${detectedEntity.value}`;
};

export const buildVirtualPlaylistPayload = ({
    group,
    query = "",
    detectedEntity = null,
    smartHasMore = false,
    smartNextOffset = null,
}) => {
    const songs = normalizeSongs(group?.songs);
    const trimmedQuery = String(query || "").trim();
    const groupId = String(group?.id || "all");
    const groupLabel = String(group?.label || "All").trim();
    const baseTitle = String(detectedEntity?.value || trimmedQuery || groupLabel).trim();

    let playlistName = groupLabel;
    if (groupId === "all") {
        playlistName = baseTitle || "All";
    } else if (baseTitle && baseTitle.toLowerCase() !== groupLabel.toLowerCase()) {
        playlistName = `${groupLabel} · ${baseTitle}`;
    }

    const virtualId = `VIRTUAL-${trimmedQuery || "search"}-${groupId}`;
    const cover = getGroupCover({ ...group, songs });
    const totalCount =
        typeof group?.count === "number" ? group.count : songs.length;

    return {
        _id: virtualId,
        id: virtualId,
        name: playlistName,
        cover,
        desc: formatSongCountLabel(totalCount),
        isVirtualPlaylist: true,
        smartQuery: trimmedQuery,
        smartGroupId: groupId,
        smartHasMore: Boolean(smartHasMore),
        smartNextOffset:
            typeof smartNextOffset === "number" &&
            Number.isFinite(smartNextOffset) &&
            smartNextOffset >= 0
                ? Math.floor(smartNextOffset)
                : null,
        smartTotalCount: totalCount,
        songs,
    };
};

export const shuffleSongsWithSeed = (songs, seed = 0.5) => {
    if (!Array.isArray(songs) || songs.length <= 1) {
        return Array.isArray(songs) ? [...songs] : [];
    }

    const result = [...songs];
    let state = Math.floor((Number(seed) || 0.5) * 0xffffffff) >>> 0;
    if (state === 0) state = 0x6d2b79f5;

    const nextRandom = () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    for (let i = result.length - 1; i > 0; i -= 1) {
        const j = Math.floor(nextRandom() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }

    return result;
};

/**
 * Derives a deterministic per-page shuffle seed so loading page N never
 * reshuffles pages 0..N-1. Page 0 preserves the base seed exactly.
 */
export const derivePageSeed = (seed = 0.5, pageIndex = 0) => {
    const numeric = Number(seed);
    const base = Number.isFinite(numeric) ? numeric : 0.5;
    if (!pageIndex || pageIndex <= 0) return base;
    const next = (base + pageIndex * 0.618033988749895) % 1;
    return next > 0 ? next : 0.5;
};

/**
 * Flattens smart-playlist pages, deduplicating globally by ID. When shuffled,
 * each page's unique slice is shuffled deterministically in isolation so
 * previously loaded indices remain stable and match queue appends.
 */
export const buildSmartVirtualSongs = (
    pages,
    fallbackSongs = [],
    { isRandom = false, seed = 0.5 } = {},
) => {
    const sourcePages =
        Array.isArray(pages) && pages.length > 0
            ? pages
            : [{ songs: Array.isArray(fallbackSongs) ? fallbackSongs : [] }];

    const seenIds = new Set();
    const out = [];

    for (let pageIdx = 0; pageIdx < sourcePages.length; pageIdx += 1) {
        const pageSongs = sourcePages[pageIdx]?.songs;
        if (!Array.isArray(pageSongs) || pageSongs.length === 0) continue;

        const pageUnique = [];
        for (const song of pageSongs) {
            const id = song?.id || song?._id;
            if (!id || seenIds.has(id)) continue;
            seenIds.add(id);
            pageUnique.push(song);
        }
        if (pageUnique.length === 0) continue;

        const orderedPage = isRandom
            ? shuffleSongsWithSeed(pageUnique, derivePageSeed(seed, pageIdx))
            : pageUnique;
        out.push(...orderedPage);
    }

    return out;
};
