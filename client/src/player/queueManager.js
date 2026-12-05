import { getDownloadedSongs } from "@services/downloads/downloadService";
import queryClient from "@services/queryClient";
import { saveLastPlaybackSession } from "@services/storage.js";
import { useDownloadStatus } from "@store/appState.store.js";
import {
  appendSources,
  destroyPlaylistPlayer,
  isSameMetadataTrackKey,
  next as nativeNext,
  play as nativePlay,
  previous as nativePrevious,
  reconcileNativeTail,
  removeSourcesAtIndices,
  seekTo as nativeSeekTo,
  setLoopMode,
  updateLockScreenMetadataIfChanged,
} from "./audioEngine.js";
import {
  fetchAppendedLocalTracks,
  getTrackId,
  normalizeTracks,
} from "./trackNormalizer.js";

const LOCAL_PAGE_SIZE = 20;
const pendingPageFetches = new WeakMap();

const fetchNextPageOnce = (controller) => {
  const fetchNextPage = controller.fetchNextPage;
  const pending = pendingPageFetches.get(fetchNextPage);
  if (pending) return pending;

  let request;
  try {
    request = Promise.resolve(
      controller.fetchNextPage({ cancelRefetch: false }),
    );
  } catch (error) {
    request = Promise.reject(error);
  }

  pendingPageFetches.set(fetchNextPage, request);
  const clearPending = () => {
    if (pendingPageFetches.get(fetchNextPage) === request) {
      pendingPageFetches.delete(fetchNextPage);
    }
  };
  request.then(clearPending, clearPending);
  return request;
};

export const isSameTrackOrder = (a, b) =>
  a.length === b.length &&
  a.every((t, i) => getTrackId(t) === getTrackId(b[i]));

export const getEffectiveLoopMode = ({
  repeatMode,
  currentPlaylistId,
  playlistControllers,
  isLocalPlaylist,
}) => {
  if (repeatMode === "one") return "single";
  if (repeatMode === "queue") {
    const controller = playlistControllers[currentPlaylistId];
    if (controller && controller.getHasNextPage()) return "none";

    if (isLocalPlaylist && currentPlaylistId) {
      const actualId = String(currentPlaylistId).replace(/^local-/, "");
      const downloading =
        useDownloadStatus.getState().downloadingPlaylists[actualId];
      if (downloading && downloading.length > 0) return "none";
    }
    return "all";
  }
  return "none";
};

export const persistPlaybackSession = ({
  playlistId,
  queue,
  currentIndex,
  isRandomPlaylist,
  randomSeed,
  isLocalPlaylist,
}) => {
  try {
    const currentTrack = queue[currentIndex];
    if (!currentTrack) return;
    const upcomingTrack = queue[currentIndex + 1];
    saveLastPlaybackSession({
      playlistId,
      songId: getTrackId(currentTrack),
      nextSongId: upcomingTrack ? getTrackId(upcomingTrack) : null,
      isRandom: Boolean(isRandomPlaylist),
      randomSeed: randomSeed || null,
      isLocal: Boolean(isLocalPlaylist),
      pageNum: Math.floor(currentIndex / 20) + 1,
    });
  } catch (_) {}
};

const shuffleTracks = (tracks, targetTrackId) => {
  const allShuffled = [...tracks];
  for (let i = allShuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [allShuffled[i], allShuffled[j]] = [allShuffled[j], allShuffled[i]];
  }
  if (targetTrackId) {
    const targetIdx = allShuffled.findIndex(
      (t) => getTrackId(t) === targetTrackId,
    );
    if (targetIdx > 0) {
      const [tapped] = allShuffled.splice(targetIdx, 1);
      allShuffled.unshift(tapped);
    }
  }
  return allShuffled;
};

const extractTracksFromQueryCache = (playlistId, isRandomPlaylist, randomSeed) => {
  const targetQueryKey =
    isRandomPlaylist && randomSeed
      ? [playlistId, "random", randomSeed]
      : [playlistId];

  const data = queryClient.getQueryData(targetQueryKey);
  let tracks = data?.pages?.flatMap((page) => page.musics) ?? [];

  if (!tracks.length) {
    const activeQueries = queryClient.getQueriesData({
      queryKey: targetQueryKey,
      exact: true,
    });
    if (activeQueries && activeQueries.length > 0) {
      const [, lastQueryData] = activeQueries[activeQueries.length - 1];
      tracks = lastQueryData?.pages?.flatMap((page) => page.musics) ?? [];
    }
  }

  return tracks;
};

/**
 * Builds and normalizes tracks for a playlist, setting up local pagination
 * when a local playlist is shuffled beyond LOCAL_PAGE_SIZE tracks.
 */
export const buildResolvedQueue = async ({
  playlistId,
  trackId,
  tracksOverride,
  isLocal,
  isRandomPlaylist,
  randomSeed,
  setPlaylistController,
  clearPlaylistController,
  onAppendChunk,
}) => {
  let tracks = tracksOverride;

  if (isLocal) {
    if (!tracksOverride) {
      const actualPlaylistId = String(playlistId).replace(/^local-/, "");
      const downloadedSongs = await getDownloadedSongs(actualPlaylistId);
      tracks = downloadedSongs.map((song) => ({
        ...song,
        isLocal: true,
        url: song.localUrl,
      }));
    } else {
      tracks = tracksOverride.map((song) => ({
        ...song,
        isLocal: true,
        url: song.localUrl || song.url,
      }));
    }

    if (isRandomPlaylist && tracks && tracks.length > 0) {
      const allShuffled = shuffleTracks(tracks, trackId);
      if (allShuffled.length > LOCAL_PAGE_SIZE) {
        let offset = LOCAL_PAGE_SIZE;
        let isFetching = false;
        setPlaylistController(playlistId, {
          getHasNextPage: () => offset < allShuffled.length,
          getIsFetchingNextPage: () => isFetching,
          fetchNextPage: async () => {
            if (isFetching || offset >= allShuffled.length) return;
            isFetching = true;
            try {
              const nextChunk = allShuffled.slice(
                offset,
                offset + LOCAL_PAGE_SIZE,
              );
              offset += nextChunk.length;
              await onAppendChunk(
                playlistId,
                nextChunk,
                true,
                randomSeed,
              );
            } finally {
              isFetching = false;
            }
          },
        });
        tracks = allShuffled.slice(0, LOCAL_PAGE_SIZE);
      } else {
        tracks = allShuffled;
        clearPlaylistController(playlistId);
      }
    }
  }

  if (!tracks) {
    tracks = extractTracksFromQueryCache(
      playlistId,
      isRandomPlaylist,
      randomSeed,
    );
  }

  if (!tracks?.length) return null;

  const resolvedTracks = await normalizeTracks(tracks);
  if (!resolvedTracks.length) return null;

  const targetIndex = resolvedTracks.findIndex(
    (t) => getTrackId(t) === trackId,
  );
  if (trackId && targetIndex === -1) return null;

  return {
    resolvedTracks,
    initialIndex: targetIndex !== -1 ? targetIndex : 0,
  };
};

/**
 * Evaluates whether the current AudioPlaylist can be reused without teardown.
 */
export const evaluateQueueReuse = ({
  state,
  playlistId,
  trackId,
  tracksOverride,
  isLocal,
  isRandomPlaylist,
  randomSeed,
  resolvedTracks,
}) => {
  const {
    currentPlaylistId,
    queue,
    player,
    currentTrackIndex,
    currentTrackId,
    isPlaying,
  } = state;

  const sameIdentity =
    currentPlaylistId === playlistId &&
    state.isRandomPlaylist === isRandomPlaylist &&
    state.randomSeed === randomSeed &&
    Boolean(player);

  const exactOrderMatch = isSameTrackOrder(queue, resolvedTracks);
  const hasUrlMismatchAtOrBeforeActive =
    exactOrderMatch &&
    resolvedTracks.some(
      (t, idx) => idx <= currentTrackIndex && t.url !== queue[idx]?.url,
    );

  const canPlayFromExisting =
    sameIdentity &&
    !tracksOverride &&
    !isLocal &&
    exactOrderMatch &&
    !hasUrlMismatchAtOrBeforeActive;

  if (canPlayFromExisting) {
    return { action: "playExisting" };
  }

  if (
    sameIdentity &&
    currentTrackId === trackId &&
    isPlaying &&
    !hasUrlMismatchAtOrBeforeActive
  ) {
    if (exactOrderMatch) {
      return { action: "reconcileTail", exactOrderMatch: true };
    }

    const prefixMatchesUpToActive =
      currentTrackIndex >= 0 &&
      currentTrackIndex < resolvedTracks.length &&
      resolvedTracks
        .slice(0, currentTrackIndex + 1)
        .every(
          (t, idx) =>
            getTrackId(t) === getTrackId(queue[idx]) &&
            t.url === queue[idx]?.url,
        );

    if (prefixMatchesUpToActive) {
      return { action: "reconcileTail", exactOrderMatch: false };
    }
  }

  return { action: "recreate" };
};

export const prepareAppendTracks = async (queue, tracks) => {
  const existingIds = new Set(queue.map(getTrackId));
  const newTracks = tracks.filter((t) => !existingIds.has(getTrackId(t)));
  if (!newTracks.length) return [];
  return normalizeTracks(newTracks);
};

export const computeQueueRemoval = ({
  queue,
  songIds,
  currentTrackId,
  currentTrackIndex,
}) => {
  const ids = Array.isArray(songIds) ? songIds : [songIds];
  const removeSet = new Set(ids);
  if (!queue.some((t) => removeSet.has(getTrackId(t)))) return null;

  const indicesToRemove = [];
  queue.forEach((t, index) => {
    if (removeSet.has(getTrackId(t))) {
      indicesToRemove.push(index);
    }
  });

  const newQueue = queue.filter((t) => !removeSet.has(getTrackId(t)));
  const removedActive = removeSet.has(currentTrackId);
  const nextIdx =
    removedActive && newQueue.length > 0
      ? Math.min(currentTrackIndex, newQueue.length - 1)
      : -1;
  const newIndex = removedActive
    ? -1
    : newQueue.findIndex((t) => getTrackId(t) === currentTrackId);

  return {
    indicesToRemove,
    newQueue,
    removedActive,
    nextIdx,
    newIndex,
  };
};

export const prefetchNextPageIfNeeded = (state, currentIndex) => {
  const controller = state.playlistControllers[state.currentPlaylistId];
  if (
    controller &&
    controller.getHasNextPage() &&
    !controller.getIsFetchingNextPage() &&
    state.queue.length - currentIndex <= 3
  ) {
    fetchNextPageOnce(controller).catch((e) => {
      console.error("Pagination prefetch error:", e);
    });
  }
};

export const appendTracksToQueue = async ({
  playlistId,
  tracks,
  isRandom,
  seed,
  getState,
  setState,
  getEffectiveLoopModeFn,
}) => {
  const { currentPlaylistId, isRandomPlaylist, randomSeed, queue } = getState();
  if (playlistId !== currentPlaylistId) return;
  if (isRandom !== isRandomPlaylist) return;
  if (isRandom && seed !== randomSeed) return;
  if (!tracks || !tracks.length) return;

  const resolvedNewTracks = await prepareAppendTracks(queue, tracks);
  if (!resolvedNewTracks.length) return;

  // Re-verify playlist identity and deduplicate against fresh queue after await
  const fresh = getState();
  if (
    fresh.currentPlaylistId !== currentPlaylistId ||
    fresh.isRandomPlaylist !== isRandomPlaylist ||
    (isRandom && fresh.randomSeed !== randomSeed)
  ) {
    return;
  }
  const freshIds = new Set(fresh.queue.map(getTrackId));
  const uniqueTracks = resolvedNewTracks.filter(
    (t) => !freshIds.has(getTrackId(t)),
  );
  if (!uniqueTracks.length) return;

  if (fresh.player) {
    appendSources(fresh.player, uniqueTracks);
    setLoopMode(fresh.player, getEffectiveLoopModeFn());
  }

  setState((state) => ({
    queue: [...state.queue, ...uniqueTracks],
  }));
};

export const advanceNextTrack = async ({ getState, setState, playByIndex }) => {
  const {
    currentTrackIndex,
    queue,
    repeatMode,
    playlistControllers,
    currentPlaylistId,
    player,
    isLocalPlaylist,
  } = getState();
  if (!player) return;

  if (repeatMode === "one") {
    nativeSeekTo(player, 0);
    nativePlay(player);
    return;
  }

  const nextIndex = currentTrackIndex + 1;
  const controller = playlistControllers[currentPlaylistId];

  if (nextIndex >= queue.length) {
    if (controller && controller.getHasNextPage()) {
      try {
        await fetchNextPageOnce(controller);
      } catch (e) {
        console.error("Pagination error:", e);
      }
      const fresh = getState();
      if (
        fresh.currentPlaylistId !== currentPlaylistId ||
        fresh.currentTrackIndex !== currentTrackIndex ||
        fresh.player !== player
      ) {
        return;
      }
      if (nextIndex < fresh.queue.length) await playByIndex(nextIndex);
      return;
    }

    if (isLocalPlaylist) {
      const newTracks = await fetchAppendedLocalTracks(currentPlaylistId);
      const fresh = getState();
      if (
        fresh.currentPlaylistId !== currentPlaylistId ||
        fresh.currentTrackIndex !== currentTrackIndex ||
        fresh.player !== player
      ) {
        return;
      }
      if (newTracks) {
        if (fresh.queue.length !== queue.length) return;
        const queuedIds = new Set(fresh.queue.map(getTrackId).filter(Boolean));
        const tracksToAppend = [];
        for (const track of newTracks) {
          const trackId = getTrackId(track);
          if (!trackId || queuedIds.has(trackId)) continue;
          queuedIds.add(trackId);
          tracksToAppend.push(track);
        }

        if (tracksToAppend.length > 0) {
          appendSources(player, tracksToAppend);
          setState({
            queue: [...fresh.queue, ...tracksToAppend],
            isWaitingForDownload: false,
          });
          await playByIndex(nextIndex);
          return;
        }
      }
      const actualId = String(currentPlaylistId).replace(/^local-/, "");
      const downloading =
        useDownloadStatus.getState().downloadingPlaylists[actualId];
      if (downloading && downloading.length > 0) {
        setState({ isWaitingForDownload: true });
        return;
      }
    }

    if (repeatMode === "queue") await playByIndex(0);
    return;
  }

  nativeNext(player);
  prefetchNextPageIfNeeded(getState(), nextIndex);
};

export const advancePrevTrack = ({ getState, playByIndex }) => {
  const { currentTrackIndex, queue, repeatMode, player } = getState();
  if (!player) return;

  if (repeatMode === "one") {
    nativeSeekTo(player, 0);
    nativePlay(player);
    return;
  }

  if (currentTrackIndex - 1 < 0) {
    if (repeatMode === "queue" && queue.length > 0) {
      playByIndex(queue.length - 1);
    } else {
      nativeSeekTo(player, 0);
      nativePlay(player);
    }
    return;
  }

  nativePrevious(player);
};

export const shouldHandleNaturalQueueEnd = (status, state) =>
  Boolean(
    status.didJustFinish &&
      status.loop === "none" &&
      !state.hasEnded &&
      state.repeatMode !== "one" &&
      state.currentTrackIndex >= 0 &&
      state.currentTrackIndex === state.queue.length - 1,
  );

/**
 * A native loop of none stops at the loaded boundary. Route that natural end
 * through the same paging, download-waiting, and repeat policy as a manual Next.
 */
export const handleNaturalQueueEnd = async ({
  status,
  state,
  getState,
  setState,
  playByIndex,
}) => {
  if (!shouldHandleNaturalQueueEnd(status, state)) return false;
  await advanceNextTrack({ getState, setState, playByIndex });
  return true;
};

export const executeTrackTransition = ({
  currentIndex,
  getState,
  setState,
  setProgress,
  resetShowLyrics,
  updateWidget,
  loadTrackLyrics,
}) => {
  const { queue, currentPlaylistId } = getState();
  if (currentIndex < 0 || currentIndex >= queue.length) return;
  const nextTrack = queue[currentIndex];
  if (!nextTrack) return;

  const nextTrackId = getTrackId(nextTrack);
  const current = getState();
  if (
    current.currentTrackIndex === currentIndex &&
    current.currentTrackId === nextTrackId &&
    isSameMetadataTrackKey(currentIndex, nextTrack)
  ) {
    return;
  }

  setState({
    currentTrackIndex: currentIndex,
    currentTrackId: nextTrackId,
    currentTrack: nextTrack,
    hasEnded: false,
  });
  setProgress({
    position: 0,
    duration: nextTrack?.duration || 0,
    progress: 0,
  });
  resetShowLyrics();

  const { activated } = updateLockScreenMetadataIfChanged(
    getState().player,
    currentIndex,
    nextTrack,
    getState().isActiveForLockScreen,
  );
  if (activated) setState({ isActiveForLockScreen: true });

  updateWidget(nextTrack, getState().isPlaying);
  loadTrackLyrics(nextTrack);

  persistPlaybackSession({
    playlistId: currentPlaylistId,
    queue,
    currentIndex,
    isRandomPlaylist: getState().isRandomPlaylist,
    randomSeed: getState().randomSeed,
    isLocalPlaylist: getState().isLocalPlaylist,
  });
  prefetchNextPageIfNeeded(getState(), currentIndex);
};

export const executeChangePlaylistAndPlay = async ({
  params,
  getState,
  setState,
  startPlaylistInstance,
  resetValues,
}) => {
  const {
    playlistId,
    trackId,
    tracksOverride,
    isLocal = false,
    isRandomPlaylist = false,
    randomSeed = null,
  } = params;

  const seqId = getState()._playSeqId + 1;
  setState({ _playSeqId: seqId });

  const built = await buildResolvedQueue({
    playlistId,
    trackId,
    tracksOverride,
    isLocal,
    isRandomPlaylist,
    randomSeed,
    setPlaylistController: getState().setPlaylistController,
    clearPlaylistController: (id) => {
      const unregister = getState().unregisterPlaylistController;
      if (unregister) {
        unregister(id);
        return;
      }
      const { playlistControllers } = getState();
      if (playlistControllers[id]) {
        const { [id]: _, ...rest } = playlistControllers;
        setState({ playlistControllers: rest });
      }
    },
    onAppendChunk: getState().appendToQueue,
  });

  if (!built || getState()._playSeqId !== seqId) return false;
  const { resolvedTracks, initialIndex } = built;

  const state = getState();
  const reuse = evaluateQueueReuse({
    state,
    playlistId,
    trackId,
    tracksOverride,
    isLocal,
    isRandomPlaylist,
    randomSeed,
    resolvedTracks,
  });

  if (reuse.action === "playExisting") {
    setState({ isRandomPlaylist, randomSeed });
    return getState().playByTrackId(trackId);
  }
  if (reuse.action === "reconcileTail") {
    reconcileNativeTail({
      player: state.player,
      queue: state.queue,
      resolvedTracks,
      currentIdx: state.currentTrackIndex,
      exactOrderMatch: reuse.exactOrderMatch,
    });
    setLoopMode(state.player, getState().getEffectiveLoopMode());
    setState({
      queue: resolvedTracks,
      currentTrack:
        state.currentTrackIndex >= 0
          ? resolvedTracks[state.currentTrackIndex]
          : state.currentTrack,
    });
    return true;
  }

  destroyPlaylistPlayer({
    player: state.player,
    playbackListener: state.playbackListener,
    trackChangedListener: state.trackChangedListener,
  });

  const currentTrack = resolvedTracks[initialIndex];
  setState({
    player: null,
    playbackListener: null,
    trackChangedListener: null,
    isActiveForLockScreen: false,
    currentPlaylistId: playlistId,
    isRandomPlaylist,
    randomSeed,
    isLocalPlaylist: isLocal,
    queue: resolvedTracks,
    currentTrackIndex: initialIndex,
    currentTrackId: getTrackId(currentTrack),
    currentTrack,
    isPlaying: true,
    isStopped: false,
    isWaitingForDownload: false,
  });
  persistPlaybackSession({
    playlistId,
    queue: resolvedTracks,
    currentIndex: initialIndex,
    isRandomPlaylist,
    randomSeed,
    isLocalPlaylist: isLocal,
  });

  try {
    await startPlaylistInstance(resolvedTracks, initialIndex, currentTrack);
  } catch (err) {
    console.error("changePlaylistAndPlay: failed to create player", err);
    resetValues();
    return false;
  }
  return true;
};

export const executeRemoveFromQueue = ({
  songIds,
  playlistId,
  getState,
  setState,
}) => {
  if (playlistId && playlistId !== getState().currentPlaylistId) return;
  const { queue, currentTrackId, currentTrackIndex, player } = getState();
  const removal = computeQueueRemoval({
    queue,
    songIds,
    currentTrackId,
    currentTrackIndex,
  });
  if (!removal) return;

  removeSourcesAtIndices(player, removal.indicesToRemove);

  if (removal.removedActive) {
    if (removal.newQueue.length > 0) {
      setState({
        queue: removal.newQueue,
        currentTrackIndex: -1,
        isWaitingForDownload: false,
      });
      getState().playByIndex(removal.nextIdx);
    } else {
      setState({ queue: [] });
      getState().clearPlayer();
    }
  } else {
    setState({ queue: removal.newQueue, currentTrackIndex: removal.newIndex });
  }
};
