import { create } from "zustand";

import { useStatus } from "@store/appState.store.js";
import {
  activateLockScreenOnce,
  computeStatusDeltas,
  destroyPlaylistPlayer,
  ensureBackgroundAudioMode,
  pause as nativePause,
  play as nativePlay,
  resetLockScreenTracking,
  seekTo as nativeSeekTo,
  setLoopMode,
  setPlaybackRate as nativeSetPlaybackRate,
  skipTo as nativeSkipTo,
  startPlaylistPlayback,
} from "../player/audioEngine.js";
import {
  advanceNextTrack,
  advancePrevTrack,
  appendTracksToQueue,
  executeChangePlaylistAndPlay,
  executeRemoveFromQueue,
  executeTrackTransition,
  getEffectiveLoopMode,
  handleNaturalQueueEnd,
} from "../player/queueManager.js";
import {
  clearSleepTimerHandle,
  configureSleepTimer,
  isSleepTimerExpired,
} from "../player/sleepTimer.js";
import {
  getTrackId,
  loadLyricsForCurrentTrack,
  revertDeletedTracks,
  syncDownloadedTracks,
} from "../player/trackNormalizer.js";

export { ensureBackgroundAudioMode };

export const useProgress = create(() => ({
  position: 0,
  duration: 0,
  progress: 0,
}));

export const usePlayer = create((set, get) => {
  const startPlaylistInstance = (tracks, initialIndex, track) =>
    startPlaylistPlayback({
      tracks,
      initialIndex,
      track,
      loopMode: get().getEffectiveLoopMode(),
      onStatusUpdate: (status) => {
        let current = get();
        if (
          typeof status.currentIndex === "number" &&
          status.currentIndex !== current.currentTrackIndex
        ) {
          if (
            status.currentIndex >= 0 &&
            status.currentIndex < current.queue.length
          ) {
            get().onTrackTransition(status.currentIndex);
            current = get();
          } else {
            return;
          }
        }
        const { track: t, updates, progUpdates, playingChanged, ended } =
          computeStatusDeltas(status, current, useProgress.getState());
        if (playingChanged) get().updateWidget(t, status.playing);
        if (Object.keys(updates).length > 0) set(updates);
        if (Object.keys(progUpdates).length > 0) useProgress.setState(progUpdates);
        if (ended) {
          void handleNaturalQueueEnd({
            status,
            state: current,
            getState: get,
            setState: set,
            playByIndex: get().playByIndex,
          }).catch((err) => {
            console.error("Natural queue advance error:", err);
          });
        }
        if (isSleepTimerExpired(get().timer)) get().clearPlayer();
      },
      onTrackChanged: ({ currentIndex }) =>
        get().onTrackTransition(currentIndex),
      onCreated: ({ playlist, statusListener, trackListener }) =>
        set({
          player: playlist,
          playbackListener: statusListener,
          trackChangedListener: trackListener,
        }),
      onActivated: () => set({ isActiveForLockScreen: true }),
      onPostStart: (startedTrack) => {
        get().updateWidget(startedTrack, true);
        get().loadTrackLyrics(startedTrack);
      },
    });

  return {
    player: null,
    playbackListener: null,
    trackChangedListener: null,
    isActiveForLockScreen: false,
    queue: [],
    currentPlaylistId: null,
    isRandomPlaylist: false,
    randomSeed: null,
    isLocalPlaylist: false,
    currentTrackId: null,
    currentTrack: null,
    currentTrackIndex: -1,
    isPlaying: false,
    isBuffering: false,
    isLoaded: false,
    isStopped: true,
    isWaitingForDownload: false,
    repeatMode: "queue",
    timer: null,
    hasEnded: false,
    error: null,
    _playSeqId: 0,
    playbackRate: 1.0,
    playlistControllers: {},

    setPlaylistController: (id, controller) => {
      if (get().playlistControllers[id] !== controller) {
        set((state) => ({
          playlistControllers: { ...state.playlistControllers, [id]: controller },
        }));
      }
      const { player, currentPlaylistId } = get();
      if (player && id === currentPlaylistId) {
        setLoopMode(player, get().getEffectiveLoopMode());
      }
    },

    unregisterPlaylistController: (id) => {
      const current = get().playlistControllers;
      if (!current[id]) return;
      const { [id]: _, ...rest } = current;
      set({ playlistControllers: rest });
    },

    syncLoopMode: (id) => {
      const { player, currentPlaylistId } = get();
      if (player && (!id || id === currentPlaylistId)) {
        setLoopMode(player, get().getEffectiveLoopMode());
      }
    },

    getEffectiveLoopMode: () => getEffectiveLoopMode(get()),

    activateLockScreen: (track) => {
      const { player, isActiveForLockScreen, currentTrackIndex } = get();
      if (activateLockScreenOnce(player, currentTrackIndex, track, isActiveForLockScreen)) {
        set({ isActiveForLockScreen: true });
      }
    },

    onTrackTransition: (currentIndex) =>
      executeTrackTransition({
        currentIndex,
        getState: get,
        setState: set,
        setProgress: useProgress.setState,
        resetShowLyrics: () => useStatus.getState().resetShowLyrics(),
        updateWidget: get().updateWidget,
        loadTrackLyrics: get().loadTrackLyrics,
      }),

    updateWidget: (track, isPlaying, options) => {
      try {
        const currentTrack = track !== undefined ? track : get().currentTrack;
        const currentPlaying =
          isPlaying !== undefined ? isPlaying : get().isPlaying;
        // Lazy require breaks static module cycle with widgetService.js
        const { updateMusicWidgetSnapshot } = require("@services/widgetService");
        updateMusicWidgetSnapshot(currentTrack, currentPlaying, options);
      } catch (e) {
        console.log("Error updating widget:", e);
      }
    },

    playByTrackId: (trackId) => {
      const index = get().queue.findIndex((t) => getTrackId(t) === trackId);
      if (index === -1) return false;
      get().playByIndex(index);
      return true;
    },

    playPause: () => {
      const { player, isPlaying, currentTrack } = get();
      if (!player) return;
      const nextPlaying = !isPlaying;
      if (isPlaying) nativePause(player);
      else nativePlay(player);
      set({ isPlaying: nextPlaying });
      get().updateWidget(currentTrack, nextPlaying);
    },

    playByIndex: async (index) => {
      const { queue, player, currentTrackIndex, isPlaying } = get();
      if (index === currentTrackIndex && player) {
        if (isPlaying) nativeSeekTo(player, 0);
        nativePlay(player);
        return;
      }
      if (index < 0 || index >= queue.length) return;
      const track = queue[index];
      if (!track) return;

      if (player) {
        nativeSkipTo(player, index);
        nativePlay(player);
        return;
      }

      set({
        currentTrackIndex: index,
        currentTrackId: getTrackId(track),
        currentTrack: track,
        isPlaying: true,
        isStopped: false,
        isActiveForLockScreen: false,
      });
      try {
        await startPlaylistInstance(queue, index, track);
      } catch (err) {
        console.error("playByIndex: failed to create player", err);
        get().resetValues();
      }
    },

    next: () =>
      advanceNextTrack({
        getState: get,
        setState: set,
        playByIndex: get().playByIndex,
      }),

    prev: () =>
      advancePrevTrack({
        getState: get,
        playByIndex: get().playByIndex,
      }),

    changePlaylistAndPlay: (params) =>
      executeChangePlaylistAndPlay({
        params,
        getState: get,
        setState: set,
        startPlaylistInstance,
        resetValues: get().resetValues,
      }),

    appendToQueue: (playlistId, tracks, isRandom = false, seed = null) =>
      appendTracksToQueue({
        playlistId,
        tracks,
        isRandom,
        seed,
        getState: get,
        setState: set,
        getEffectiveLoopModeFn: get().getEffectiveLoopMode,
      }),

    removeFromQueue: (songIds, playlistId) =>
      executeRemoveFromQueue({
        songIds,
        playlistId,
        getState: get,
        setState: set,
      }),

    seekTo: (seconds) => nativeSeekTo(get().player, seconds),

    setRate: (rate = 1.0) => {
      nativeSetPlaybackRate(get().player, rate);
      set({ playbackRate: rate });
    },

    setTimer: async (time) => {
      const nextTimer = configureSleepTimer(time, () => get().clearPlayer());
      set({ timer: nextTimer });
      get().updateWidget();
    },

    updateRepeatMode: (mode) => {
      set({ repeatMode: mode });
      setLoopMode(get().player, get().getEffectiveLoopMode());
    },

    clearPlayer: () => {
      const { player, playbackListener, trackChangedListener } = get();
      clearSleepTimerHandle();
      destroyPlaylistPlayer({
        player,
        playbackListener,
        trackChangedListener,
      });
      get().updateWidget(null, false, { clearPersisted: true });
      get().resetValues();
    },

    resetValues: () => {
      resetLockScreenTracking();
      useProgress.setState({ position: 0, duration: 0, progress: 0 });
      set({
        player: null,
        playbackListener: null,
        trackChangedListener: null,
        isActiveForLockScreen: false,
        isPlaying: false,
        isBuffering: false,
        isStopped: true,
        hasEnded: false,
        currentTrackIndex: -1,
        currentTrack: null,
        currentTrackId: null,
        timer: null,
        isWaitingForDownload: false,
        isLocalPlaylist: false,
        playbackRate: 1.0,
      });
    },

    onLocalSongDownloaded: () =>
      syncDownloadedTracks({
        getState: get,
        setState: set,
        getEffectiveLoopMode: get().getEffectiveLoopMode,
        playByIndex: get().playByIndex,
      }),

    onLocalSongDeleted: (deletedSongId) =>
      revertDeletedTracks({
        deletedSongId,
        getState: get,
        setState: set,
      }),

    loadTrackLyrics: (track) => loadLyricsForCurrentTrack(track, get, set),
  };
});
