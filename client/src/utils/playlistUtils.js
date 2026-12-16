export const normalizeSong = (song) => {
    if (!song || typeof song !== "object") return song;
    const songId = song._id || song.id;
    const artwork = song.cover || song.artwork;
    if (
        song.id === songId &&
        song._id === songId &&
        song.artwork === artwork &&
        song.cover === artwork
    ) {
        return song;
    }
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

export const formatTrackDuration = (seconds) => {
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
        return "";
    }
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? `0${secs}` : secs}`;
};

export const formatTrackSubtitle = (track) => {
    if (!track || typeof track !== "object") return "";
    const metaArtists = Array.isArray(track?.metadata?.artists)
        ? track.metadata.artists.filter(Boolean)
        : [];
    const artistText =
        metaArtists.length > 0
            ? metaArtists.join(", ")
            : typeof track?.artist === "string" &&
                track.artist.trim() &&
                track.artist.trim().toLowerCase() !== "unknown"
              ? track.artist.trim()
              : "";
    const rawAlbum =
        track?.metadata?.album_or_movie ||
        track?.album_or_movie ||
        track?.album ||
        track?.albumTitle ||
        "";
    const albumText = typeof rawAlbum === "string" ? rawAlbum.trim() : "";

    if (
        artistText &&
        albumText &&
        albumText.toLowerCase() !== artistText.toLowerCase()
    ) {
        return `${artistText} · ${albumText}`;
    }
    return artistText || albumText;
};

export const formatHeaderTotalLabel = (total) => {
    if (typeof total === "number" && Number.isFinite(total)) {
        if (total <= 0) return null;
        return `${total} ${total === 1 ? "song" : "songs"}`;
    }
    if (typeof total === "string") {
        const trimmed = total.trim();
        return trimmed.length > 0 ? trimmed : null;
    }
    return null;
};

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
        smartQueueEnabled = false,
        smartNextTrack = null,
        currentTrackIndex = -1,
        queue = [],
        isPlayingFromPlayNext = false,
    } = state;

    if (repeatMode === "one") return null;
    if (Array.isArray(playNextQueue) && playNextQueue.length > 0) {
        return playNextQueue[0] ?? null;
    }
    if (smartQueueEnabled && smartNextTrack) {
        return smartNextTrack;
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
        smartHistory = [],
        currentPlaylistId,
        playlistControllers = {},
        isPlayingFromPlayNext = false,
    } = state;

    const nextTrack = peekNext(state);

    let prevTrack = null;
    if (repeatMode !== "one") {
        if (isPlayingFromPlayNext) {
            if (Array.isArray(smartHistory) && smartHistory.length > 0) {
                prevTrack = smartHistory[smartHistory.length - 1] ?? null;
            } else if (
                currentTrackIndex >= 0 &&
                currentTrackIndex < queue.length
            ) {
                prevTrack = queue[currentTrackIndex] ?? null;
            }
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
