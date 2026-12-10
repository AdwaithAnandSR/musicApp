export const normalizeSong = (song) => {
    if (!song) return song;
    const songId = song._id || song.id;
    const artwork = song.cover || song.artwork;
    return {
        ...song,
        id: songId,
        _id: songId,
        artwork,
        cover: artwork,
    };
};

export const normalizeSongs = (list) =>
    Array.isArray(list) ? list.map(normalizeSong) : [];

export const filterAddablePlaylists = (queryClient) => {
    const playlists =
        queryClient
            ?.getQueryData(["playlists"])
            ?.pages?.flatMap((page) => page.playlists || []) || [];

    return playlists.filter((item) => {
        const name = item?.name?.toLowerCase()?.trim();
        const id = (item?._id || item?.id || "").toString().toLowerCase();
        return (
            name !== "recently added" &&
            name !== "recently-added" &&
            name !== "recentlyadded" &&
            id !== "recently-added" &&
            id !== "recently_added" &&
            id !== "recentlyadded"
        );
    });
};

export const getRecentlyAddedHeaderLabel = (dateString, now = new Date()) => {
    if (!dateString) return null;
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return null;

    const today = new Date(now);
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);

    const isSameDate = (d1, d2) =>
        d1.getFullYear() === d2.getFullYear() &&
        d1.getMonth() === d2.getMonth() &&
        d1.getDate() === d2.getDate();

    if (isSameDate(date, today)) return "Today";
    if (isSameDate(date, yesterday)) return "Yesterday";
    return date.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
    });
};

export const filterSongsByQuery = (songs, cleanQuery) => {
    if (!Array.isArray(songs)) return [];
    const query = (cleanQuery || "").trim().toLowerCase();
    if (!query) return songs;

    return songs.filter((song) => {
        const title = song?.title?.toLowerCase() || "";
        const artist = song?.artist?.toLowerCase() || "";
        return title.includes(query) || artist.includes(query);
    });
};

export const peekNext = (state) => {
    if (!state) return null;
    const {
        repeatMode,
        playNextQueue = [],
        currentTrackIndex = -1,
        queue = [],
        isPlayingFromPlayNext = false,
    } = state;

    if (repeatMode === "one") return null;
    if (Array.isArray(playNextQueue) && playNextQueue.length > 0) {
        return playNextQueue[0] ?? null;
    }
    if (currentTrackIndex >= 0 && currentTrackIndex + 1 < queue.length) {
        return queue[currentTrackIndex + 1] ?? null;
    }
    if (
        repeatMode === "queue" &&
        (queue.length > 1 || (isPlayingFromPlayNext && queue.length > 0))
    ) {
        return queue[0] ?? null;
    }
    return null;
};

export const getAdjacentTracks = (state) => {
    if (!state) {
        return {
            nextTrack: null,
            prevTrack: null,
            canGoNext: false,
            canGoPrev: false,
        };
    }

    const {
        repeatMode,
        currentTrackIndex,
        queue = [],
        currentPlaylistId,
        playlistControllers = {},
        isPlayingFromPlayNext = false,
    } = state;

    const nextTrack = peekNext(state);

    let prevTrack = null;
    if (repeatMode !== "one") {
        if (
            isPlayingFromPlayNext &&
            currentTrackIndex >= 0 &&
            currentTrackIndex < queue.length
        ) {
            prevTrack = queue[currentTrackIndex] ?? null;
        } else if (currentTrackIndex - 1 >= 0) {
            prevTrack = queue[currentTrackIndex - 1] ?? null;
        } else if (repeatMode === "queue" && queue.length > 1) {
            prevTrack = queue[queue.length - 1] ?? null;
        }
    }

    const hasNextPage = Boolean(
        currentPlaylistId &&
        playlistControllers[currentPlaylistId]?.getHasNextPage?.(),
    );

    return {
        nextTrack,
        prevTrack,
        canGoNext: Boolean(nextTrack) || (repeatMode !== "one" && hasNextPage),
        canGoPrev: Boolean(prevTrack),
    };
};
