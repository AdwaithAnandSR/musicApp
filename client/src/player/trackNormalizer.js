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
  const { currentPlaylistId, queue, isLocalPlaylist, playlistControllers } =
    getState();

  // 1. Dedicated local playlist
  if (currentPlaylistId && queue.length > 0 && isLocalPlaylist) {
    const controller = playlistControllers[currentPlaylistId];

    if (controller && controller.getHasNextPage()) {
      const { isWaitingForDownload, currentTrackIndex } = getState();
      if (isWaitingForDownload) {
        setState({ isWaitingForDownload: false });
        controller.fetchNextPage().then(() => {
          playByIndex(currentTrackIndex + 1);
        });
      }
      return;
    }

    const actualPlaylistId = String(currentPlaylistId).replace(/^local-/, "");
    const downloadedSongs = await getDownloadedSongs(actualPlaylistId);

    const fresh = getState();
    if (downloadedSongs.length > fresh.queue.length) {
      const newTracks = downloadedSongs.map((song) => ({
        ...song,
        isLocal: true,
        url: song.localUrl,
      }));

      appendSources(fresh.player, newTracks.slice(fresh.queue.length));
      setState({ queue: newTracks });
      setLoopMode(fresh.player, getEffectiveLoopMode());

      if (fresh.isWaitingForDownload) {
        setState({ isWaitingForDownload: false });
        playByIndex(fresh.currentTrackIndex + 1);
      }
      return;
    }
  }

  // 2. Cloud playlist where upcoming tracks just finished downloading
  const fresh = getState();
  if (!fresh.player || !fresh.queue.length) return;

  let queueUpdated = false;
  const updatedQueue = [...fresh.queue];

  for (let i = 0; i < fresh.queue.length; i++) {
    const track = fresh.queue[i];
    const songId = getTrackId(track);
    if (!songId) continue;

    const localInfo = await getLocalSongInfo(songId);
    if (localInfo?.localUrl && !track.isLocal) {
      queueUpdated = true;
      const newTrack = {
        ...track,
        url: localInfo.localUrl,
        isLocal: true,
        videoUrl: localInfo.localVideoUrl || track.videoUrl,
      };
      updatedQueue[i] = newTrack;

      const latest = getState();
      if (i > latest.currentTrackIndex) {
        try {
          swapSourceAt(latest.player, i, localInfo.localUrl);
        } catch (e) {
          console.log("Error swapping native source for downloaded song:", e);
        }
      } else if (i === latest.currentTrackIndex) {
        setState({ currentTrack: newTrack });
      }
    }
  }

  if (queueUpdated) {
    setState({ queue: updatedQueue });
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

  let queueUpdated = false;
  const updatedQueue = [...queue];

  for (let i = 0; i < queue.length; i++) {
    const track = queue[i];
    const songId = getTrackId(track);
    if (!songId) continue;
    if (deletedSongId && songId !== deletedSongId) continue;

    if (track.isLocal) {
      const localInfo = await getLocalSongInfo(songId);
      if (!localInfo?.localUrl) {
        queueUpdated = true;
        const cloudUrl = track.cloudUrl || track.url;
        const cloudVideoUrl = track.cloudVideoUrl || track.videoUrl;
        const revertedTrack = {
          ...track,
          url: cloudUrl,
          isLocal: false,
          videoUrl: cloudVideoUrl,
        };
        updatedQueue[i] = revertedTrack;

        const { player: freshPlayer, currentTrackIndex: freshIndex } =
          getState();
        if (freshPlayer && i > freshIndex) {
          try {
            swapSourceAt(freshPlayer, i, cloudUrl);
          } catch (e) {
            console.log("Error reverting native source for deleted song:", e);
          }
        } else if (i === freshIndex) {
          setState({ currentTrack: revertedTrack });
        }
      }
    }
  }

  if (queueUpdated) {
    setState({ queue: updatedQueue });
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
