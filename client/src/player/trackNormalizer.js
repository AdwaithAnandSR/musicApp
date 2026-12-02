import {
  getDownloadedSongs,
  getLocalSongInfo,
} from "@services/downloads/downloadService";
import { getLyricsForTrack } from "@services/lyricsService.js";
import { appendSources, setLoopMode, swapSourceAt } from "./audioEngine.js";

export const getTrackId = (track) => track?._id || track?.id;

/**
 * Normalizes a track to preserve both cloud and local URLs.
 * Checks local storage cache to resolve downloaded audio/video paths.
 */
export const normalizeTrack = async (track) => {
  if (!track) return null;

  const cloudUrl = track.cloudUrl || track.url;
  const cloudVideoUrl = track.cloudVideoUrl || track.videoUrl;

  let finalUrl = cloudUrl;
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

  return {
    ...track,
    url: finalUrl,
    cloudUrl,
    videoUrl: finalVideoUrl,
    cloudVideoUrl,
    isLocal,
  };
};

export const normalizeTracks = async (tracks) => {
  if (!tracks?.length) return [];
  return Promise.all(tracks.map(normalizeTrack));
};

export const fetchAppendedLocalTracks = async (
  playlistId,
  existingLength,
) => {
  const actualPlaylistId = String(playlistId).replace(/^local-/, "");
  const downloadedSongs = await getDownloadedSongs(actualPlaylistId);
  if (downloadedSongs.length <= existingLength) return null;
  return downloadedSongs.map((song) => ({
    ...song,
    isLocal: true,
    url: song.localUrl,
  }));
};

const reconcileTrackSource = ({
  songId,
  getState,
  setState,
  createUpdatedTrack,
  nativeUri,
  errorMessage,
}) => {
  const latest = getState();
  const nativeIndex = latest.queue.findIndex(
    (track) => getTrackId(track) === songId,
  );
  if (nativeIndex === -1) return;

  const nativeTrack = latest.queue[nativeIndex];
  if (!createUpdatedTrack(nativeTrack)) return;

  if (latest.player && nativeIndex > latest.currentTrackIndex) {
    try {
      const uri =
        typeof nativeUri === "function" ? nativeUri(nativeTrack) : nativeUri;
      swapSourceAt(latest.player, nativeIndex, uri);
    } catch (e) {
      console.log(errorMessage, e);
    }
  }

  setState((state) => {
    const index = state.queue.findIndex(
      (track) => getTrackId(track) === songId,
    );
    if (index === -1) return state;

    const updatedTrack = createUpdatedTrack(state.queue[index]);
    if (!updatedTrack) return state;

    const queue = [...state.queue];
    queue[index] = updatedTrack;
    const isActive = getTrackId(state.currentTrack) === songId;

    return {
      queue,
      ...(isActive
        ? {
            currentTrack:
              createUpdatedTrack(state.currentTrack) || state.currentTrack,
          }
        : {}),
    };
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
}) => {
  const {
    currentPlaylistId,
    queue,
    isLocalPlaylist,
    playlistControllers,
    player,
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
          fresh.player !== player ||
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
      !fresh.isLocalPlaylist ||
      fresh.player !== player
    ) {
      return;
    }

    const queuedIds = new Set(fresh.queue.map(getTrackId).filter(Boolean));
    const tracksToAppend = [];
    for (const song of downloadedSongs) {
      const songId = getTrackId(song);
      if (!songId || queuedIds.has(songId)) continue;
      queuedIds.add(songId);
      tracksToAppend.push({
        ...song,
        isLocal: true,
        url: song.localUrl,
      });
    }

    if (tracksToAppend.length > 0) {
      appendSources(fresh.player, tracksToAppend);
      setState({ queue: [...fresh.queue, ...tracksToAppend] });
      setLoopMode(fresh.player, getEffectiveLoopMode());

      if (fresh.isWaitingForDownload) {
        setState({ isWaitingForDownload: false });
        if (fresh.currentTrackIndex === currentTrackIndex) {
          playByIndex(currentTrackIndex + 1);
        }
      }
      return;
    }
  }

  // 2. Cloud playlist where upcoming tracks just finished downloading
  const fresh = getState();
  if (!fresh.player || !fresh.queue.length) return;

  for (const track of fresh.queue) {
    const songId = getTrackId(track);
    if (!songId) continue;

    const localInfo = await getLocalSongInfo(songId);
    if (!localInfo?.localUrl) continue;

    reconcileTrackSource({
      songId,
      getState,
      setState,
      nativeUri: localInfo.localUrl,
      errorMessage: "Error swapping native source for downloaded song:",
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
 * Reverts deleted local downloads back to cloud URLs in JS and native queue.
 */
export const revertDeletedTracks = async ({
  deletedSongId,
  getState,
  setState,
}) => {
  const { queue } = getState();
  if (!queue || !queue.length) return;

  for (const track of queue) {
    const songId = getTrackId(track);
    if (!songId || !track.isLocal) continue;
    if (deletedSongId && songId !== deletedSongId) continue;

    const localInfo = await getLocalSongInfo(songId);
    if (localInfo?.localUrl) continue;

    reconcileTrackSource({
      songId,
      getState,
      setState,
      nativeUri: (currentTrack) => currentTrack.cloudUrl || currentTrack.url,
      errorMessage: "Error reverting native source for deleted song:",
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
