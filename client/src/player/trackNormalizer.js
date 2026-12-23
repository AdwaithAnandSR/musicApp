import {
  getDownloadedSongs,
  getLocalSongInfo,
} from "@services/downloads/downloadService";
import { getLyricsForTrack } from "@services/lyricsService.js";

export const getTrackId = (track) => track?._id || track?.id;

const normalizeArtistList = (rawArtists, fallbackArtist) => {
  if (Array.isArray(rawArtists) && rawArtists.length > 0) {
    const cleaned = rawArtists
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }

  if (typeof fallbackArtist === "string" && fallbackArtist.trim()) {
    return fallbackArtist
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return [];
};

/**
 * Normalizes track metadata for lockscreen controls and UI across Home,
 * Search, Playlists, Downloads, and Suggested Next responses.
 */
export const normalizeTrackMetadata = (track) => {
  if (!track || typeof track !== "object") return undefined;

  const rawMeta =
    track.metadata &&
    typeof track.metadata === "object" &&
    !Array.isArray(track.metadata)
      ? track.metadata
      : {};

  const artists = normalizeArtistList(
    rawMeta.artists ?? track.artists,
    track.artist,
  );
  const albumOrMovie =
    rawMeta.album_or_movie ||
    track.album_or_movie ||
    track.album ||
    track.albumTitle ||
    track.movie ||
    undefined;
  const title = rawMeta.title || track.title || undefined;
  const language =
    rawMeta.language || track.language || track.lang || undefined;

  const normalizedMeta = {
    ...rawMeta,
    ...(title !== undefined ? { title } : {}),
    artists,
    ...(albumOrMovie !== undefined ? { album_or_movie: albumOrMovie } : {}),
    ...(language !== undefined ? { language } : {}),
  };

  delete normalizedMeta.similar_tracks;
  delete normalizedMeta.similarTracks;
  delete normalizedMeta.similar_artists;
  delete normalizedMeta.semantic_summary;

  return normalizedMeta;
};

/**
 * Normalizes a track to preserve both cloud and local URLs and lightweight metadata.
 * Checks local storage cache to resolve downloaded audio/video paths.
 */
export const normalizeTrack = async (track) => {
  if (!track) return null;

  const cloudUrl = track.cloudUrl || track.url || track.localUrl;
  const cloudVideoUrl = track.cloudVideoUrl || track.videoUrl;

  let finalUrl = track.url || track.localUrl || cloudUrl;
  let finalVideoUrl = cloudVideoUrl;
  let isLocal = track.isLocal || false;

  try {
    const songId = getTrackId(track);
    if (songId) {
      const localInfo = await getLocalSongInfo(songId);
      if (localInfo && localInfo.localUrl) {
        finalUrl = localInfo.localUrl;
        finalVideoUrl = localInfo.localVideoUrl || cloudVideoUrl;
        isLocal = true;
      } else if (isLocal && (!localInfo || !localInfo.localUrl)) {
        isLocal = false;
        finalUrl = cloudUrl;
        finalVideoUrl = cloudVideoUrl;
      }
    }
  } catch (err) {
    console.log("Error normalizing track:", err);
  }

  const metadata = normalizeTrackMetadata(track);

  return {
    ...track,
    url: finalUrl,
    cloudUrl,
    videoUrl: finalVideoUrl,
    cloudVideoUrl,
    isLocal,
    ...(metadata ? { metadata } : {}),
  };
};

export const normalizeTracks = async (tracks) => {
  if (!tracks?.length) return [];
  const normalized = await Promise.all(tracks.map(normalizeTrack));
  return normalized.filter(Boolean);
};

export const fetchAppendedLocalTracks = async (playlistId) => {
  const actualPlaylistId = String(playlistId).replace(/^local-/, "");
  const downloadedSongs = await getDownloadedSongs(actualPlaylistId);
  return downloadedSongs.map((song) => {
    const metadata = normalizeTrackMetadata(song);
    return {
      ...song,
      isLocal: true,
      url: song.localUrl,
      ...(metadata ? { metadata } : {}),
    };
  });
};

const buildReconciledQueuePatch = (state, songId, updatedTrack) => {
  const patch = {};
  const queue = Array.isArray(state.queue) ? [...state.queue] : [];
  let queueChanged = false;
  queue.forEach((track, index) => {
    if (getTrackId(track) !== songId) return;
    const next = updatedTrack(queue[index]);
    if (next) {
      queue[index] = next;
      queueChanged = true;
    }
  });
  if (queueChanged) patch.queue = queue;

  const playNext = Array.isArray(state.playNextQueue)
    ? [...state.playNextQueue]
    : [];
  let playNextChanged = false;
  playNext.forEach((track, index) => {
    if (getTrackId(track) !== songId) return;
    const next = updatedTrack(playNext[index]);
    if (next) {
      playNext[index] = next;
      playNextChanged = true;
    }
  });
  if (playNextChanged) patch.playNextQueue = playNext;

  const smartHistory = Array.isArray(state.smartHistory)
    ? [...state.smartHistory]
    : [];
  let smartHistoryChanged = false;
  smartHistory.forEach((track, index) => {
    if (getTrackId(track) !== songId) return;
    const next = updatedTrack(smartHistory[index]);
    if (next) {
      smartHistory[index] = next;
      smartHistoryChanged = true;
    }
  });
  if (smartHistoryChanged) patch.smartHistory = smartHistory;

  if (getTrackId(state.smartNextTrack) === songId) {
    const next = updatedTrack(state.smartNextTrack);
    if (next) patch.smartNextTrack = next;
  }
  if (getTrackId(state.currentTrack) === songId) {
    const next = updatedTrack(state.currentTrack);
    if (next) patch.currentTrack = next;
  }
  return Object.keys(patch).length > 0 ? patch : null;
};

const reconcileTrackSource = async ({
  songId,
  getState,
  setState,
  createUpdatedTrack,
  replaceQueueTrack,
}) => {
  const latest = getState();
  const queuedTrack = latest.queue?.find(
    (track) => getTrackId(track) === songId,
  );
  const playNextTrack = latest.playNextQueue?.find(
    (track) => getTrackId(track) === songId,
  );
  const activeTrack =
    getTrackId(latest.currentTrack) === songId ? latest.currentTrack : null;
  const smartTrack =
    getTrackId(latest.smartNextTrack) === songId ? latest.smartNextTrack : null;
  const historyTrack = latest.smartHistory?.find(
    (track) => getTrackId(track) === songId,
  );
  const candidate =
    queuedTrack || activeTrack || playNextTrack || smartTrack || historyTrack;
  if (!candidate) return;

  const direct = createUpdatedTrack(candidate);
  if (!direct) return;

  const updateExisting = (track) => {
    if (!track || getTrackId(track) !== songId) return null;
    return createUpdatedTrack(track);
  };

  const isCurrentActive = getTrackId(latest.currentTrack) === songId;
  if (typeof replaceQueueTrack === "function") {
    await replaceQueueTrack(direct, {
      replaceNative: !isCurrentActive,
      updateState: (state) =>
        buildReconciledQueuePatch(state, songId, updateExisting),
    });
    return;
  }

  setState((state) => {
    const patch = buildReconciledQueuePatch(state, songId, updateExisting);
    return patch || state;
  });
};

/**
 * Reconciles newly downloaded songs into either the active dedicated local playlist
 * or upcoming tracks of an active cloud playlist.
 */
export const syncDownloadedTracks = async ({
  getState,
  setState,
  getEffectiveLoopMode,
  playByIndex,
  appendQueueTracks,
  replaceQueueTrack,
}) => {
  const {
    currentPlaylistId,
    queue,
    isLocalPlaylist,
    playlistControllers,
    currentTrackIndex,
  } = getState();

  // 1. Dedicated local playlist
  if (currentPlaylistId && queue.length > 0 && isLocalPlaylist) {
    const controller = playlistControllers[currentPlaylistId];

    if (controller && controller.getHasNextPage()) {
      const { isWaitingForDownload } = getState();
      if (isWaitingForDownload) {
        try {
          await controller.fetchNextPage();
        } catch (e) {
          console.error("Pagination resume error:", e);
          return;
        }

        const fresh = getState();
        if (
          fresh.currentPlaylistId !== currentPlaylistId ||
          !fresh.isLocalPlaylist ||
          fresh.currentTrackIndex !== currentTrackIndex
        ) {
          return;
        }

        const nextIndex = currentTrackIndex + 1;
        if (nextIndex >= fresh.queue.length) return;
        setState({ isWaitingForDownload: false });
        await playByIndex(nextIndex);
      }
      return;
    }

    const actualPlaylistId = String(currentPlaylistId).replace(/^local-/, "");
    const downloadedSongs = await getDownloadedSongs(actualPlaylistId);

    const fresh = getState();
    if (
      fresh.currentPlaylistId !== currentPlaylistId ||
      !fresh.isLocalPlaylist
    ) {
      return;
    }

    const queuedIds = new Set(fresh.queue.map(getTrackId).filter(Boolean));
    const tracksToAppend = [];
    for (const song of downloadedSongs) {
      const songId = getTrackId(song);
      if (!songId || queuedIds.has(songId) || !song.localUrl) continue;
      queuedIds.add(songId);
      tracksToAppend.push({
        ...song,
        isLocal: true,
        url: song.localUrl,
      });
    }

    if (tracksToAppend.length > 0) {
      const wasWaitingForDownload = Boolean(fresh.isWaitingForDownload);
      if (typeof appendQueueTracks === "function") {
        await appendQueueTracks(tracksToAppend);
      } else {
        setState({ queue: [...fresh.queue, ...tracksToAppend] });
      }

      if (wasWaitingForDownload) {
        const latest = getState();
        setState({ isWaitingForDownload: false });
        if (latest.currentTrackIndex === currentTrackIndex) {
          await playByIndex(currentTrackIndex + 1);
        }
      }
      return;
    }
  }

  // 2. Cloud playlist where upcoming tracks just finished downloading
  const fresh = getState();
  if (!fresh.queue?.length) return;

  for (const track of fresh.queue) {
    const songId = getTrackId(track);
    if (!songId) continue;

    const localInfo = await getLocalSongInfo(songId);
    if (!localInfo?.localUrl) continue;

    await reconcileTrackSource({
      songId,
      getState,
      setState,
      replaceQueueTrack,
      createUpdatedTrack: (currentTrack) =>
        currentTrack.isLocal
          ? null
          : {
              ...currentTrack,
              url: localInfo.localUrl,
              isLocal: true,
              videoUrl: localInfo.localVideoUrl || currentTrack.videoUrl,
            },
    });
  }
};

/**
 * Reverts deleted local downloads back to cloud URLs in JS and the native queue.
 */
export const revertDeletedTracks = async ({
  deletedSongId,
  getState,
  setState,
  replaceQueueTrack,
}) => {
  const { queue } = getState();
  if (!queue || !queue.length) return;

  for (const track of queue) {
    const songId = getTrackId(track);
    if (!songId || !track.isLocal) continue;
    if (deletedSongId && songId !== deletedSongId) continue;

    const localInfo = await getLocalSongInfo(songId);
    if (localInfo?.localUrl) continue;

    await reconcileTrackSource({
      songId,
      getState,
      setState,
      replaceQueueTrack,
      createUpdatedTrack: (currentTrack) =>
        currentTrack.isLocal
          ? {
              ...currentTrack,
              url: currentTrack.cloudUrl || currentTrack.url,
              isLocal: false,
              videoUrl: currentTrack.cloudVideoUrl || currentTrack.videoUrl,
            }
          : null,
    });
  }
};

export const loadLyricsForCurrentTrack = async (track, getState, setState) => {
  const songId = getTrackId(track);
  if (!songId) return;
  try {
    const lyricsData = await getLyricsForTrack(track);
    if (lyricsData && getState().currentTrackId === songId) {
      setState((state) => ({
        currentTrack:
          state.currentTrack && getTrackId(state.currentTrack) === songId
            ? {
                ...state.currentTrack,
                lyrics: lyricsData.lyrics,
                lyricsAsText: lyricsData.lyricsAsText,
                synced: lyricsData.synced ?? state.currentTrack.synced,
              }
            : state.currentTrack,
      }));
    }
  } catch (e) {
    console.log("Failed to load lyrics for track:", e);
  }
};
