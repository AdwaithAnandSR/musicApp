import { create } from "zustand";

import {
  getSmartQueueEnabled,
  setSmartQueueEnabled,
} from "@services/storage.js";
import { useStatus } from "@store/appState.store.js";
import {
  detachPlaylistPlayer,
  activateLockScreenOnce,
  computeStatusDeltas,
  destroyAllPlaylistPlayers,
  destroyPlaylistPlayer,
  ensureBackgroundAudioMode,
  getLastNativeSourceCount,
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
  addToPlayNext,
  advanceNextTrack,
  advancePrevTrack,
  appendTracksToQueue,
  clearPlayNextQueue,
  executeChangePlaylistAndPlay,
  executeRemoveFromQueue,
  executeTrackTransition,
  getEffectiveLoopMode,
  handleNaturalQueueEnd,
  peekNext as peekNextTrack,
  prefetchNextPageIfNeeded,
  recordRecentlyPlayedId,
  removeFromPlayNext,
  resetTransientSmartQueueState,
  resolveSmartSuggestionsForTrack,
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

const fetchSuggestedNextLazy = (songId, excludeIds, limit) => {
  // Lazy require breaks static module cycle between store/player.js and controllers/song.controller.js
  const { fetchSuggestedNext } = require("@controllers/song.controller.js");
  return fetchSuggestedNext(songId, excludeIds, limit);
};

export const usePlayer = create((set, get) => {
  const startPlaylistInstance = (
    tracks,
    initialIndex,
    track,
    { isPlayNextPlayer = false, expectedSeqId = null } = {},
  ) =>
    startPlaylistPlayback({
      tracks,
      initialIndex,
      track,
      loopMode: get().getEffectiveLoopMode(),
      shouldAbort: () =>
        expectedSeqId !== null && get()._playSeqId !== expectedSeqId,
      onStatusUpdate: (status) => {
        let current = get();
        if (
          !isPlayNextPlayer &&
          !current.isPlayingFromPlayNext &&
          typeof status.currentIndex === "number" &&
          status.currentIndex !== current.currentTrackIndex
        ) {
          if (
            status.currentIndex >= 0 &&
            status.currentIndex < current.queue.length
          ) {
            const transitionResult = get().onTrackTransition(status.currentIndex);
            if (transitionResult === "intercepted") {
              return;
            }
            current = get();
          } else {
            return;
          }
        }
        const {
          track: t,
          updates,
          progUpdates,
          playingChanged,
          ended,
        } = computeStatusDeltas(status, current, useProgress.getState());
        if (playingChanged) get().updateWidget(t, status.playing);
        if (Object.keys(updates).length > 0) set(updates);
        if (Object.keys(progUpdates).length > 0)
          useProgress.setState(progUpdates);
        if (ended) {
          void handleNaturalQueueEnd({
            status,
            state: current,
            getState: get,
            setState: set,
            playByIndex: get().playByIndex,
            playPlayNextTrack: get().playPlayNextTrack,
            fetchSuggestedNext: fetchSuggestedNextLazy,
            getEffectiveLoopModeFn: get().getEffectiveLoopMode,
          }).catch((err) => {
            console.error("Natural queue advance error:", err);
          });
        }
        if (isSleepTimerExpired(get().timer)) get().clearPlayer();
      },
      onTrackChanged: ({ currentIndex }) => {
        if (isPlayNextPlayer || get().isPlayingFromPlayNext) return;
        get().onTrackTransition(currentIndex);
      },
      onCreated: ({ playlist, statusListener, trackListener }) =>
        set({
          player: playlist,
          playbackListener: statusListener,
          trackChangedListener: trackListener,
          _isPlayNextNativePlayer: isPlayNextPlayer,
        }),
      onActivated: () => set({ isActiveForLockScreen: true }),
      onPostStart: (startedTrack) => {
        get().updateWidget(startedTrack, true);
        get().loadTrackLyrics(startedTrack);
        if (!isPlayNextPlayer) {
          prefetchNextPageIfNeeded(get(), initialIndex, {
            getState: get,
            setState: set,
            fetchSuggestedNext: fetchSuggestedNextLazy,
            getEffectiveLoopModeFn: get().getEffectiveLoopMode,
          });
        } else if (get().smartQueueEnabled) {
          void get().refreshSmartSuggestions();
        }
      },
    });

  return {
    player: null,
    playbackListener: null,
    trackChangedListener: null,
    isActiveForLockScreen: false,
    queue: [],
    playNextQueue: [],
    isPlayingFromPlayNext: false,
    _isPlayNextNativePlayer: false,
    smartQueueEnabled: getSmartQueueEnabled(),
    smartNextTrack: null,
    smartSuggestions: [],
    smartSuggestionsSeedId: null,
    smartHistory: [],
    _explicitSkipToIndex: null,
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
          playlistControllers: {
            ...state.playlistControllers,
            [id]: controller,
          },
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
      if (
        activateLockScreenOnce(
          player,
          currentTrackIndex,
          track,
          isActiveForLockScreen,
        )
      ) {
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
        playPlayNextTrack: get().playPlayNextTrack,
        playByIndex: get().playByIndex,
        fetchSuggestedNext: fetchSuggestedNextLazy,
        getEffectiveLoopModeFn: get().getEffectiveLoopMode,
      }),

    peekNext: () => peekNextTrack(get()),

    playPlayNextTrack: async (track) => {
      const { playbackListener, trackChangedListener } = get();

      detachPlaylistPlayer({ playbackListener, trackChangedListener });

      const seqId = get()._playSeqId + 1;
      const trackId = getTrackId(track);
      recordRecentlyPlayedId(trackId);
      useProgress.setState({
        position: 0,
        duration: track?.duration || 0,
        progress: 0,
      });
      useStatus.getState().resetShowLyrics();

      set({
        _playSeqId: seqId,
        player: null,
        playbackListener: null,
        trackChangedListener: null,
        isActiveForLockScreen: false,
        isPlayingFromPlayNext: true,
        _isPlayNextNativePlayer: true,
        currentTrack: track,
        currentTrackId: trackId,
        smartNextTrack: null,
        smartSuggestions: [],
        smartSuggestionsSeedId: null,
        isPlaying: true,
        isStopped: false,
        hasEnded: false,
        isWaitingForDownload: false,
      });

      try {
        const res = await startPlaylistInstance([track], 0, track, {
          isPlayNextPlayer: true,
          expectedSeqId: seqId,
        });
        if (res?.cancelled) return;
      } catch (err) {
        console.error("playPlayNextTrack: failed to create player", err);
        if (get()._playSeqId === seqId) {
          get().resetValues();
        }
      }
    },

    refreshSmartSuggestions: ({ force = false } = {}) =>
      resolveSmartSuggestionsForTrack({
        trackId: getTrackId(get().currentTrack),
        getState: get,
        setState: set,
        fetchSuggestedNext: fetchSuggestedNextLazy,
        forceRefresh: force,
      }),

    addToPlayNext: (track) =>
      addToPlayNext({
        track,
        getState: get,
        setState: set,
        playPlayNextTrack: get().playPlayNextTrack,
        syncLoopMode: get().syncLoopMode,
      }),

    removeFromPlayNext: (trackId) =>
      removeFromPlayNext({
        trackId,
        getState: get,
        setState: set,
        syncLoopMode: get().syncLoopMode,
      }),

    clearPlayNextQueue: () =>
      clearPlayNextQueue({
        getState: get,
        setState: set,
        syncLoopMode: get().syncLoopMode,
      }),

    toggleSmartQueue: () => {
      const nextValue = !get().smartQueueEnabled;
      setSmartQueueEnabled(nextValue);
      set({
        smartQueueEnabled: nextValue,
        ...(!nextValue ? { smartHistory: [] } : {}),
      });

      const { player, currentTrackId } = get();
      if (player) {
        setLoopMode(player, get().getEffectiveLoopMode());
      }
      if (nextValue && currentTrackId) {
        void get().refreshSmartSuggestions();
      }
      return nextValue;
    },

    updateWidget: (track, isPlaying, options) => {
      try {
        const currentTrack = track !== undefined ? track : get().currentTrack;
        const currentPlaying =
          isPlaying !== undefined ? isPlaying : get().isPlaying;
        // Lazy require breaks static module cycle with widgetService.js
        const {
          updateMusicWidgetSnapshot,
        } = require("@services/widgetService");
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
      const buildSeqId = (get()._buildSeqId ?? 0) + 1;
      set({ _buildSeqId: buildSeqId });

      const {
        queue,
        player,
        playbackListener,
        trackChangedListener,
        currentTrackIndex,
        isPlaying,
        isPlayingFromPlayNext,
        _isPlayNextNativePlayer,
      } = get();
      if (typeof index !== "number" || !Number.isFinite(index)) return;
      const targetIndex = Math.trunc(index);
      if (targetIndex < 0 || targetIndex >= queue.length) return;
      const track = queue[targetIndex];
      if (!track) return;

      const nativeCount = player ? getLastNativeSourceCount(player) : 0;
      if (
        player &&
        !isPlayingFromPlayNext &&
        !_isPlayNextNativePlayer &&
        targetIndex < nativeCount
      ) {
        if (targetIndex === currentTrackIndex) {
          if (isPlaying) nativeSeekTo(player, 0);
          nativePlay(player);
          return;
        }

        const seqId = get()._playSeqId;
        set({
          _explicitSkipToIndex: targetIndex,
          currentTrackIndex: targetIndex,
          currentTrack: track,
          currentTrackId: getTrackId(track),
        });
        const skipped = await nativeSkipTo(player, targetIndex, {
          shouldAbort: () =>
            get()._playSeqId !== seqId ||
            get()._buildSeqId !== buildSeqId ||
            get().player !== player,
        });
        if (!skipped) return;
        nativePlay(player);
        return;
      }

      if (player) {
        // Keep the native playlist (and lock screen service) alive unless recreate is needed.
        detachPlaylistPlayer({ playbackListener, trackChangedListener });
      }

      const seqId = get()._playSeqId + 1;
      const trackId = getTrackId(track);
      recordRecentlyPlayedId(trackId);
      useProgress.setState({
        position: 0,
        duration: track?.duration || 0,
        progress: 0,
      });
      useStatus.getState().resetShowLyrics();

      set({
        _playSeqId: seqId,

        isPlayingFromPlayNext: false,
        _isPlayNextNativePlayer: false,
        smartHistory: [],
        smartNextTrack: null,
        smartSuggestions: [],
        smartSuggestionsSeedId: null,
        _explicitSkipToIndex: null,
        currentTrackIndex: targetIndex,
        currentTrackId: trackId,
        currentTrack: track,
        isPlaying: true,
        isStopped: false,
        hasEnded: false,
        isActiveForLockScreen: false,
      });
      try {
        const res = await startPlaylistInstance(queue, targetIndex, track, {
          isPlayNextPlayer: false,
          expectedSeqId: seqId,
        });
        if (res?.cancelled) return;
      } catch (err) {
        console.error("playByIndex: failed to create player", err);
        if (get()._playSeqId === seqId) {
          get().resetValues();
        }
      }
    },

    next: () =>
      advanceNextTrack({
        getState: get,
        setState: set,
        playByIndex: get().playByIndex,
        playPlayNextTrack: get().playPlayNextTrack,
        fetchSuggestedNext: fetchSuggestedNextLazy,
        getEffectiveLoopModeFn: get().getEffectiveLoopMode,
      }),

    prev: () =>
      advancePrevTrack({
        getState: get,
        setState: set,
        playByIndex: get().playByIndex,
        playPlayNextTrack: get().playPlayNextTrack,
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
      if (mode !== "one" && get().smartQueueEnabled && get().currentTrackId) {
        void get().refreshSmartSuggestions();
      }
    },

    clearPlayer: () => {
      const { player, playbackListener, trackChangedListener } = get();
      clearSleepTimerHandle();
      set((state) => ({ _playSeqId: state._playSeqId + 1 }));
      destroyPlaylistPlayer({
        player,
        playbackListener,
        trackChangedListener,
      });
      destroyAllPlaylistPlayers({ cancelPending: true });
      get().updateWidget(null, false, { clearPersisted: true });
      get().resetValues();
    },

    resetValues: () => {
      resetLockScreenTracking();
      resetTransientSmartQueueState();
      useProgress.setState({ position: 0, duration: 0, progress: 0 });
      set({
        player: null,
        playbackListener: null,
        trackChangedListener: null,
        isActiveForLockScreen: false,
        playNextQueue: [],
        smartHistory: [],
        smartNextTrack: null,
        smartSuggestions: [],
        smartSuggestionsSeedId: null,
        _explicitSkipToIndex: null,
        isPlayingFromPlayNext: false,
        _isPlayNextNativePlayer: false,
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
