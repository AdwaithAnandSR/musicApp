import { getDownloadedSongs } from "@services/downloads/downloadService";
import queryClient from "@services/queryClient";
import { saveLastPlaybackSession } from "@services/storage.js";
import { useDownloadStatus } from "@store/appState.store.js";
import {
  appendSources,
  detachPlaylistPlayer,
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
const SMART_SUGGESTIONS_CACHE_LIMIT = 40;
const RECENTLY_PLAYED_LIMIT = 150;
const PREFETCH_RETRY_DELAYS_MS = [2000, 5000, 15000];
const TRANSITION_SIDE_EFFECT_DEBOUNCE_MS = 180;
const pendingPageFetches = new WeakMap();
const prefetchRetryState = new WeakMap();
const pendingAppendPromises = new Map();
const pendingPlayNextAdds = new Set();
const recentlyPlayedIds = [];
const recentlyPlayedSet = new Set();
const exhaustedSuggestedSeeds = new Set();
const smartSuggestionsCache = new Map();
const pendingSuggestionFetches = new Map();
let pendingAutoAdvance = null;
let postAppendSkipTarget = null;
let pendingTransitionEffectsTimer = null;

const hasPendingQueueAppend = (playlistId) => {
  if (!playlistId) return false;
  const pending = pendingAppendPromises.get(playlistId);
  return Boolean(pending && pending.size > 0);
};

const trackPendingQueueAppend = (playlistId, promise) => {
  if (!playlistId || !promise) return;
  let pending = pendingAppendPromises.get(playlistId);
  if (!pending) {
    pending = new Set();
    pendingAppendPromises.set(playlistId, pending);
  }
  pending.add(promise);
  const cleanup = () => {
    const current = pendingAppendPromises.get(playlistId);
    if (!current) return;
    current.delete(promise);
    if (current.size === 0) {
      pendingAppendPromises.delete(playlistId);
    }
  };
  promise.then(cleanup, cleanup);
};

const waitForPendingQueueAppends = async (playlistId) => {
  while (hasPendingQueueAppend(playlistId)) {
    const batch = Array.from(pendingAppendPromises.get(playlistId) || []);
    if (!batch.length) break;
    await Promise.allSettled(batch);
  }
};

const clearPrefetchRetry = (controller) => {
  if (!controller) return;
  const retry = prefetchRetryState.get(controller);
  if (retry?.timer != null && typeof clearTimeout === "function") {
    clearTimeout(retry.timer);
  }
  prefetchRetryState.delete(controller);
};

const clearPendingTransitionEffects = () => {
  if (pendingTransitionEffectsTimer !== null) {
    if (typeof clearTimeout === "function") {
      clearTimeout(pendingTransitionEffectsTimer);
    }
    pendingTransitionEffectsTimer = null;
  }
};

const createAdvanceContext = (state) => ({
  seqId: state?._playSeqId ?? null,
  player: state?.player ?? null,
  trackIndex: state?.currentTrackIndex ?? -1,
  trackId: getTrackId(state?.currentTrack) ?? null,
  isPlayingFromPlayNext: Boolean(state?.isPlayingFromPlayNext),
});

const isSameAdvanceContext = (a, b) =>
  Boolean(a && b) &&
  a.seqId === b.seqId &&
  a.player === b.player &&
  a.trackIndex === b.trackIndex &&
  a.trackId === b.trackId &&
  a.isPlayingFromPlayNext === b.isPlayingFromPlayNext;

export const recordRecentlyPlayedId = (trackOrId) => {
  const id = typeof trackOrId === "string" ? trackOrId : getTrackId(trackOrId);
  if (!id) return;
  if (recentlyPlayedSet.has(id)) {
    const existingIdx = recentlyPlayedIds.indexOf(id);
    if (existingIdx !== -1) {
      recentlyPlayedIds.splice(existingIdx, 1);
    }
  } else {
    recentlyPlayedSet.add(id);
  }
  recentlyPlayedIds.push(id);
  while (recentlyPlayedIds.length > RECENTLY_PLAYED_LIMIT) {
    const oldest = recentlyPlayedIds.shift();
    if (oldest) recentlyPlayedSet.delete(oldest);
  }
};

export const getRecentlyPlayedIds = () => [...recentlyPlayedIds];

export const clearSmartQueueTracking = () => {
  clearPendingTransitionEffects();
  pendingAppendPromises.clear();
  pendingPlayNextAdds.clear();
  recentlyPlayedIds.length = 0;
  recentlyPlayedSet.clear();
  exhaustedSuggestedSeeds.clear();
  smartSuggestionsCache.clear();
  pendingSuggestionFetches.clear();
  pendingAutoAdvance = null;
  postAppendSkipTarget = null;
};

export const resetTransientSmartQueueState = () => {
  clearPendingTransitionEffects();
  exhaustedSuggestedSeeds.clear();
  pendingAutoAdvance = null;
  postAppendSkipTarget = null;
};

const hasActivePlaybackSession = (state) => {
  if (!state || state.isStopped) return false;
  if (state.hasEnded && !state.isPlaying) return false;
  return Boolean(
    state.isPlaying ||
    (state.player &&
      (state.currentTrack ||
        state.currentTrackId ||
        state.currentTrackIndex >= 0)),
  );
};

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
  smartQueueEnabled = false,
  currentPlaylistId,
  playlistControllers,
  isLocalPlaylist,
  playNextQueue = [],
  isPlayingFromPlayNext = false,
}) => {
  if (repeatMode === "one") return "single";
  if (smartQueueEnabled) return "none";
  if (isPlayingFromPlayNext || playNextQueue.length > 0) return "none";
  if (repeatMode === "queue") {
    const controller = playlistControllers[currentPlaylistId];
    if (controller && controller.getHasNextPage()) return "none";
    if (hasPendingQueueAppend(currentPlaylistId)) return "none";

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

const extractTracksFromQueryCache = (
  playlistId,
  isRandomPlaylist,
  randomSeed,
) => {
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
              await onAppendChunk(playlistId, nextChunk, true, randomSeed);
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

  if (state.isPlayingFromPlayNext) {
    return { action: "recreate" };
  }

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

export const addToPlayNext = async ({
  track,
  getState,
  setState,
  playPlayNextTrack,
  syncLoopMode,
}) => {
  const rawId = getTrackId(track);
  if (!track || !rawId) return { added: false, startedPlayback: false };

  const existingQueue = getState().playNextQueue || [];
  if (
    existingQueue.some((t) => getTrackId(t) === rawId) ||
    pendingPlayNextAdds.has(rawId)
  ) {
    return { added: false, startedPlayback: false };
  }

  pendingPlayNextAdds.add(rawId);
  try {
    const [normalizedTrack] = await normalizeTracks([track]);
    const normalizedId = getTrackId(normalizedTrack);
    if (!normalizedTrack || !normalizedId || !normalizedTrack.url) {
      return { added: false, startedPlayback: false };
    }

    const fresh = getState();
    const freshQueue = fresh.playNextQueue || [];
    if (freshQueue.some((t) => getTrackId(t) === normalizedId)) {
      return { added: false, startedPlayback: false };
    }

    if (!hasActivePlaybackSession(fresh)) {
      recordRecentlyPlayedId(normalizedId);
      if (playPlayNextTrack) {
        await playPlayNextTrack(normalizedTrack);
      } else {
        setState({
          currentTrack: normalizedTrack,
          currentTrackId: normalizedId,
          isPlayingFromPlayNext: true,
          isPlaying: true,
          isStopped: false,
          hasEnded: false,
        });
      }
      return { added: true, startedPlayback: true, track: normalizedTrack };
    }

    setState((state) => {
      const queueNow = state.playNextQueue || [];
      if (queueNow.some((t) => getTrackId(t) === normalizedId)) {
        return state;
      }
      const nextPlayNextQueue = [...queueNow, normalizedTrack];
      const activeId = getTrackId(state.currentTrack);
      const nextSmartTrack =
        state.smartSuggestionsSeedId === activeId
          ? pickBestSmartNextTrack(state.smartSuggestions, {
              currentTrackId: activeId,
              playNextQueue: nextPlayNextQueue,
            })
          : state.smartNextTrack;
      return {
        playNextQueue: nextPlayNextQueue,
        smartNextTrack: nextSmartTrack,
      };
    });

    syncLoopMode?.();
    return { added: true, startedPlayback: false, track: normalizedTrack };
  } finally {
    pendingPlayNextAdds.delete(rawId);
  }
};

export const removeFromPlayNext = ({
  trackId,
  getState,
  setState,
  syncLoopMode,
}) => {
  const id = trackId ? String(trackId) : "";
  if (!id) return false;
  const current = getState?.().playNextQueue || [];
  if (!current.some((t) => String(getTrackId(t)) === id)) {
    return false;
  }
  setState((state) => {
    const nextPlayNextQueue = (state.playNextQueue || []).filter(
      (t) => String(getTrackId(t)) !== id,
    );
    const activeId = getTrackId(state.currentTrack);
    return {
      playNextQueue: nextPlayNextQueue,
      ...(state.smartSuggestionsSeedId === activeId
        ? {
            smartNextTrack: pickBestSmartNextTrack(state.smartSuggestions, {
              currentTrackId: activeId,
              playNextQueue: nextPlayNextQueue,
            }),
          }
        : {}),
    };
  });
  syncLoopMode?.();
  return true;
};

export const clearPlayNextQueue = ({ getState, setState, syncLoopMode }) => {
  const current = getState?.().playNextQueue || [];
  if (current.length === 0) return false;
  setState((state) => {
    const activeId = getTrackId(state.currentTrack);
    return {
      playNextQueue: [],
      ...(state.smartSuggestionsSeedId === activeId
        ? {
            smartNextTrack: pickBestSmartNextTrack(state.smartSuggestions, {
              currentTrackId: activeId,
              playNextQueue: [],
            }),
          }
        : {}),
    };
  });
  syncLoopMode?.();
  return true;
};

export const pickBestSmartNextTrack = (
  candidates = [],
  { currentTrackId = null, playNextQueue = [], extraExcludeIds = null } = {},
) => {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const playNextSet = new Set(
    Array.isArray(playNextQueue)
      ? playNextQueue.map((item) => getTrackId(item)).filter(Boolean)
      : [],
  );

  for (const item of candidates) {
    const id = getTrackId(item);
    if (!id || !item?.url) continue;
    if (currentTrackId && id === String(currentTrackId)) continue;
    if (playNextSet.has(id)) continue;
    if (recentlyPlayedSet.has(id)) continue;
    if (extraExcludeIds && extraExcludeIds.has(id)) continue;
    return item;
  }

  return null;
};

const buildSmartExcludeIds = (trackId, state) => {
  const exclude = new Set([
    ...recentlyPlayedIds,
    ...(state?.playNextQueue || []).map(getTrackId).filter(Boolean),
    ...(state?.smartHistory || []).map(getTrackId).filter(Boolean),
  ]);
  if (trackId) exclude.delete(String(trackId));
  return Array.from(exclude).slice(-150);
};

/**
 * Fetches & caches smart-suggest candidates for trackId (shared by continuous
 * Smart Queue playback and the Full View Recommended Next sheet).
 * Excludes only currentTrack, recently played tracks, and manual playNextQueue
 * (irrespective of the underlying playlist/queue).
 */
export const resolveSmartSuggestionsForTrack = async ({
  trackId,
  getState,
  setState,
  fetchSuggestedNext,
  forceRefresh = false,
}) => {
  const normalizedSeedId = trackId ? String(trackId) : "";
  if (!normalizedSeedId) {
    setState?.({
      smartSuggestionsSeedId: null,
      smartSuggestions: [],
      smartNextTrack: null,
    });
    return { suggestions: [], nextTrack: null };
  }

  const initialState = getState?.() || {};
  const cached = !forceRefresh
    ? smartSuggestionsCache.get(normalizedSeedId)
    : undefined;
  if (cached !== undefined) {
    const bestFromCache = pickBestSmartNextTrack(cached, {
      currentTrackId: normalizedSeedId,
      playNextQueue: initialState.playNextQueue,
    });
    const canServeFromCache =
      Boolean(bestFromCache) ||
      !initialState.smartQueueEnabled ||
      cached.length === 0 ||
      exhaustedSuggestedSeeds.has(normalizedSeedId);

    if (canServeFromCache) {
      if (getTrackId(initialState.currentTrack) === normalizedSeedId) {
        setState?.({
          smartSuggestionsSeedId: normalizedSeedId,
          smartSuggestions: cached,
          smartNextTrack: bestFromCache,
        });
      }
      return { suggestions: cached, nextTrack: bestFromCache };
    }
  }

  if (typeof fetchSuggestedNext !== "function") {
    return { suggestions: [], nextTrack: null };
  }

  if (!forceRefresh && pendingSuggestionFetches.has(normalizedSeedId)) {
    return pendingSuggestionFetches.get(normalizedSeedId);
  }

  const requestPromise = (async () => {
    try {
      const excludeIds = buildSmartExcludeIds(normalizedSeedId, getState?.());
      const rawSongs = await fetchSuggestedNext(normalizedSeedId, excludeIds);
      const normalized = await normalizeTracks(
        Array.isArray(rawSongs) ? rawSongs : [],
      );
      const seenIds = new Set([normalizedSeedId]);
      const validTracks = [];
      for (const song of normalized) {
        const id = getTrackId(song);
        if (!id || !song?.url || seenIds.has(id)) continue;
        seenIds.add(id);
        validTracks.push(song);
      }

      if (smartSuggestionsCache.size >= SMART_SUGGESTIONS_CACHE_LIMIT) {
        const oldestKey = smartSuggestionsCache.keys().next().value;
        if (oldestKey !== undefined) {
          smartSuggestionsCache.delete(oldestKey);
        }
      }
      smartSuggestionsCache.set(normalizedSeedId, validTracks);

      const fresh = getState?.() || {};
      const bestNext = pickBestSmartNextTrack(validTracks, {
        currentTrackId: normalizedSeedId,
        playNextQueue: fresh.playNextQueue,
      });

      if (!bestNext) {
        exhaustedSuggestedSeeds.add(normalizedSeedId);
      } else {
        exhaustedSuggestedSeeds.delete(normalizedSeedId);
      }

      if (getTrackId(fresh.currentTrack) === normalizedSeedId) {
        setState?.({
          smartSuggestionsSeedId: normalizedSeedId,
          smartSuggestions: validTracks,
          smartNextTrack: bestNext,
        });
      }

      return { suggestions: validTracks, nextTrack: bestNext };
    } catch (err) {
      console.error("Smart Queue suggest fetch error:", err);
      const fresh = getState?.() || {};
      if (getTrackId(fresh.currentTrack) === normalizedSeedId) {
        setState?.({
          smartSuggestionsSeedId: normalizedSeedId,
          smartSuggestions: [],
          smartNextTrack: null,
        });
      }
      return { suggestions: [], nextTrack: null };
    }
  })();

  pendingSuggestionFetches.set(normalizedSeedId, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (pendingSuggestionFetches.get(normalizedSeedId) === requestPromise) {
      pendingSuggestionFetches.delete(normalizedSeedId);
    }
  }
};

export const prefetchNextPageIfNeeded = (
  state,
  currentIndex,
  smartQueueHelpers = null,
) => {
  if (state.smartQueueEnabled === true) {
    const activeId = getTrackId(state.currentTrack);
    if (
      activeId &&
      smartQueueHelpers?.getState &&
      smartQueueHelpers?.setState &&
      smartQueueHelpers?.fetchSuggestedNext
    ) {
      void resolveSmartSuggestionsForTrack({
        trackId: activeId,
        getState: smartQueueHelpers.getState,
        setState: smartQueueHelpers.setState,
        fetchSuggestedNext: smartQueueHelpers.fetchSuggestedNext,
      });
    }
    return;
  }

  const controller = state.playlistControllers?.[state.currentPlaylistId];
  if (
    controller &&
    controller.getHasNextPage() &&
    !controller.getIsFetchingNextPage() &&
    state.queue.length - currentIndex <= 3
  ) {
    const playlistId = state.currentPlaylistId;
    const prevRetry = prefetchRetryState.get(controller);
    if (prevRetry?.timer != null && typeof clearTimeout === "function") {
      clearTimeout(prevRetry.timer);
      prevRetry.timer = null;
    }
    const attempts = prevRetry?.attempts ?? 0;

    fetchNextPageOnce(controller).then(
      () => {
        clearPrefetchRetry(controller);
      },
      (e) => {
        console.error("Pagination prefetch error:", e);
        const getLatestState = smartQueueHelpers?.getState;
        if (
          typeof setTimeout !== "function" ||
          typeof getLatestState !== "function" ||
          attempts >= PREFETCH_RETRY_DELAYS_MS.length
        ) {
          return;
        }
        const delayMs = PREFETCH_RETRY_DELAYS_MS[attempts];
        const nextEntry = { attempts: attempts + 1, timer: null };
        prefetchRetryState.set(controller, nextEntry);
        nextEntry.timer = setTimeout(() => {
          if (prefetchRetryState.get(controller) !== nextEntry) return;
          nextEntry.timer = null;
          const fresh = getLatestState();
          if (
            !fresh ||
            fresh.smartQueueEnabled === true ||
            fresh.currentPlaylistId !== playlistId ||
            fresh.playlistControllers?.[playlistId] !== controller ||
            !controller.getHasNextPage() ||
            controller.getIsFetchingNextPage() ||
            fresh.queue.length - fresh.currentTrackIndex > 3
          ) {
            return;
          }
          prefetchNextPageIfNeeded(
            fresh,
            fresh.currentTrackIndex,
            smartQueueHelpers,
          );
        }, delayMs);
      },
    );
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

  const runAppend = (async () => {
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

    exhaustedSuggestedSeeds.clear();

    const boundaryIndex = fresh.queue.length;
    const wasAtLoadedBoundary =
      fresh.currentTrackIndex >= 0 &&
      fresh.currentTrackIndex === boundaryIndex - 1 &&
      (fresh.hasEnded || !fresh.isPlaying);

    if (fresh.player && !fresh._isPlayNextNativePlayer) {
      if (wasAtLoadedBoundary) {
        postAppendSkipTarget = { player: fresh.player, index: boundaryIndex };
      }
      appendSources(fresh.player, uniqueTracks);
    }

    setState((state) => ({
      queue: [...state.queue, ...uniqueTracks],
    }));
  })();

  trackPendingQueueAppend(playlistId, runAppend);
  try {
    await runAppend;
  } finally {
    const latest = getState();
    if (
      latest.player &&
      !latest._isPlayNextNativePlayer &&
      latest.currentPlaylistId === currentPlaylistId &&
      !hasPendingQueueAppend(currentPlaylistId)
    ) {
      setLoopMode(latest.player, getEffectiveLoopModeFn());
    }
  }

  const latestAfterAppend = getState();
  if (
    latestAfterAppend.currentPlaylistId === currentPlaylistId &&
    !latestAfterAppend.smartQueueEnabled
  ) {
    prefetchNextPageIfNeeded(
      latestAfterAppend,
      latestAfterAppend.currentTrackIndex,
      {
        getState,
        setState,
        getEffectiveLoopModeFn,
      },
    );
  }
};

export const advanceNextTrack = async ({
  getState,
  setState,
  playByIndex,
  playPlayNextTrack,
  fetchSuggestedNext,
  getEffectiveLoopModeFn,
  nativeAlreadyAtIndex = null,
  transitionCallbacks = null,
}) => {
  const initialState = getState();
  if (!initialState?.player) return;

  const advanceContext = createAdvanceContext(initialState);
  if (
    pendingAutoAdvance &&
    isSameAdvanceContext(pendingAutoAdvance.context, advanceContext)
  ) {
    return pendingAutoAdvance.promise;
  }

  const runPromise = (async () => {
    const {
      currentTrackIndex,
      queue,
      playNextQueue = [],
      isPlayingFromPlayNext = false,
      repeatMode,
      playlistControllers,
      currentPlaylistId,
      player,
      isLocalPlaylist,
      smartQueueEnabled = false,
      currentTrack,
      _playSeqId,
    } = initialState;

    if (repeatMode === "one") {
      nativeSeekTo(player, 0);
      nativePlay(player);
      return;
    }

    if (Array.isArray(playNextQueue) && playNextQueue.length > 0) {
      const [nextPlayNextTrack, ...remainingPlayNext] = playNextQueue;
      const nextId = getTrackId(nextPlayNextTrack);
      recordRecentlyPlayedId(nextId);

      setState({
        playNextQueue: remainingPlayNext,
        isPlayingFromPlayNext: true,
        currentTrack: nextPlayNextTrack,
        currentTrackId: nextId,
        smartNextTrack: null,
        smartSuggestions: [],
        smartSuggestionsSeedId: null,
        hasEnded: false,
        isWaitingForDownload: false,
      });

      if (playPlayNextTrack) {
        await playPlayNextTrack(nextPlayNextTrack);
      }
      return;
    }

    // When Smart Queue is enabled, ALWAYS pick & play the best Smart Suggest track next,
    // regardless of remaining playlist/queue tracks, pagination, or queue repeat mode.
    if (smartQueueEnabled) {
      const activeTrackId = getTrackId(currentTrack);
      if (activeTrackId) {
        recordRecentlyPlayedId(activeTrackId);

        const stateNow = getState();
        let nextSmartTrack = null;
        if (
          stateNow.smartSuggestionsSeedId === activeTrackId &&
          stateNow.smartNextTrack
        ) {
          const candidateId = getTrackId(stateNow.smartNextTrack);
          if (
            candidateId &&
            candidateId !== activeTrackId &&
            !recentlyPlayedSet.has(candidateId)
          ) {
            nextSmartTrack = stateNow.smartNextTrack;
          }
        }

        if (!nextSmartTrack && typeof fetchSuggestedNext === "function") {
          const resolved = await resolveSmartSuggestionsForTrack({
            trackId: activeTrackId,
            getState,
            setState,
            fetchSuggestedNext,
          });
          nextSmartTrack = resolved?.nextTrack || null;
        }

        const fresh = getState();
        if (
          fresh._playSeqId !== _playSeqId ||
          fresh.player !== player ||
          getTrackId(fresh.currentTrack) !== activeTrackId
        ) {
          return;
        }
        if (
          fresh.smartQueueEnabled &&
          fresh.repeatMode !== "one" &&
          !fresh.playNextQueue?.length &&
          nextSmartTrack
        ) {
          const nextId = getTrackId(nextSmartTrack);
          const nextSmartHistory =
            fresh.isPlayingFromPlayNext && fresh.currentTrack
              ? [...(fresh.smartHistory || []), fresh.currentTrack].slice(-50)
              : [];

          recordRecentlyPlayedId(nextId);
          setState({
            smartHistory: nextSmartHistory,
            isPlayingFromPlayNext: true,
            currentTrack: nextSmartTrack,
            currentTrackId: nextId,
            smartNextTrack: null,
            smartSuggestions: [],
            smartSuggestionsSeedId: null,
            hasEnded: false,
            isWaitingForDownload: false,
          });

          if (playPlayNextTrack) {
            await playPlayNextTrack(nextSmartTrack);
          }
          return;
        }
      }
    }

    const nextIndex = currentTrackIndex + 1;
    const controller = playlistControllers?.[currentPlaylistId];

    if (nextIndex >= queue.length) {
      if (
        (controller && controller.getHasNextPage()) ||
        hasPendingQueueAppend(currentPlaylistId)
      ) {
        if (controller && controller.getHasNextPage()) {
          try {
            await fetchNextPageOnce(controller);
            clearPrefetchRetry(controller);
          } catch (e) {
            console.error("Pagination error:", e);
          }
        }
        if (hasPendingQueueAppend(currentPlaylistId)) {
          await waitForPendingQueueAppends(currentPlaylistId);
        }
        const fresh = getState();

        if (
          fresh._playSeqId !== _playSeqId ||
          fresh.currentPlaylistId !== currentPlaylistId ||
          fresh.currentTrackIndex !== currentTrackIndex ||
          fresh.player !== player
        )
          return;

        if (nextIndex < fresh.queue.length) {
          if (fresh.isPlayingFromPlayNext) {
            setState({ isPlayingFromPlayNext: false, smartHistory: [] });
          }
          await playByIndex(nextIndex);
        }
        return;
      }

      if (isLocalPlaylist) {
        const newTracks = await fetchAppendedLocalTracks(currentPlaylistId);
        const fresh = getState();
        if (
          fresh._playSeqId !== _playSeqId ||
          fresh.currentPlaylistId !== currentPlaylistId ||
          fresh.currentTrackIndex !== currentTrackIndex ||
          fresh.player !== player
        )
          return;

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
            if (!fresh._isPlayNextNativePlayer) {
              appendSources(player, tracksToAppend);
            }
            setState({
              queue: [...fresh.queue, ...tracksToAppend],
              isWaitingForDownload: false,
              ...(fresh.isPlayingFromPlayNext
                ? { isPlayingFromPlayNext: false, smartHistory: [] }
                : {}),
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

      if (repeatMode === "queue" && queue.length > 0) {
        if (isPlayingFromPlayNext) {
          setState({ isPlayingFromPlayNext: false, smartHistory: [] });
        }
        await playByIndex(0);
        return;
      }

      if (isPlayingFromPlayNext) {
        setState({
          isPlayingFromPlayNext: false,
          smartHistory: [],
          hasEnded: true,
          isPlaying: false,
        });
      }
      return;
    }

    if (isPlayingFromPlayNext) {
      setState({ isPlayingFromPlayNext: false, smartHistory: [] });
      await playByIndex(nextIndex);
      prefetchNextPageIfNeeded(getState(), nextIndex, {
        getState,
        setState,
        fetchSuggestedNext,
        getEffectiveLoopModeFn,
      });
      return;
    }

    if (
      typeof nativeAlreadyAtIndex === "number" &&
      nativeAlreadyAtIndex === nextIndex
    ) {
      commitTrackTransition({
        currentIndex: nextIndex,
        getState,
        setState,
        setProgress: transitionCallbacks?.setProgress,
        resetShowLyrics: transitionCallbacks?.resetShowLyrics,
        updateWidget: transitionCallbacks?.updateWidget,
        loadTrackLyrics: transitionCallbacks?.loadTrackLyrics,
        fetchSuggestedNext,
        getEffectiveLoopModeFn,
      });
      return;
    }

    if (
      postAppendSkipTarget &&
      postAppendSkipTarget.player === player &&
      postAppendSkipTarget.index === nextIndex
    ) {
      postAppendSkipTarget = null;
      await playByIndex(nextIndex);
      prefetchNextPageIfNeeded(getState(), nextIndex, {
        getState,
        setState,
        fetchSuggestedNext,
        getEffectiveLoopModeFn,
      });
      return;
    }

    await nativeNext(player);
    prefetchNextPageIfNeeded(getState(), nextIndex, {
      getState,
      setState,
      fetchSuggestedNext,
      getEffectiveLoopModeFn,
    });
  })();

  const pendingEntry = { context: advanceContext, promise: runPromise };
  pendingAutoAdvance = pendingEntry;
  try {
    return await runPromise;
  } finally {
    if (pendingAutoAdvance === pendingEntry) {
      pendingAutoAdvance = null;
    }
  }
};

export const advancePrevTrack = async ({
  getState,
  setState,
  playByIndex,
  playPlayNextTrack,
}) => {
  const {
    currentTrackIndex,
    queue,
    smartHistory = [],
    repeatMode,
    player,
    isPlayingFromPlayNext = false,
  } = getState();
  if (!player) return;

  if (repeatMode === "one") {
    nativeSeekTo(player, 0);
    nativePlay(player);
    return;
  }

  if (isPlayingFromPlayNext) {
    if (
      Array.isArray(smartHistory) &&
      smartHistory.length > 0 &&
      playPlayNextTrack
    ) {
      const prevSmartTrack = smartHistory[smartHistory.length - 1];
      setState?.({
        smartHistory: smartHistory.slice(0, -1),
        smartNextTrack: null,
        smartSuggestions: [],
        smartSuggestionsSeedId: null,
      });
      await playPlayNextTrack(prevSmartTrack);
      return;
    }

    if (currentTrackIndex >= 0 && currentTrackIndex < queue.length) {
      setState?.({ isPlayingFromPlayNext: false, smartHistory: [] });
      await playByIndex(currentTrackIndex);
    } else {
      nativeSeekTo(player, 0);
      nativePlay(player);
    }
    return;
  }

  if (currentTrackIndex - 1 < 0) {
    if (repeatMode === "queue" && queue.length > 0) {
      await playByIndex(queue.length - 1);
    } else {
      nativeSeekTo(player, 0);
      nativePlay(player);
    }
    return;
  }

  await nativePrevious(player);
};

export const shouldHandleNaturalQueueEnd = (status, state) =>
  Boolean(
    status.didJustFinish &&
    status.loop === "none" &&
    !state.hasEnded &&
    state.repeatMode !== "one" &&
    (state.isPlayingFromPlayNext ||
      (state.currentTrackIndex >= 0 &&
        state.currentTrackIndex === state.queue.length - 1)),
  );

/**
 * A native loop of none stops at the loaded boundary. Route that natural end
 * through the same paging, Play Next, Smart Queue, download-waiting, and repeat policy as Next.
 */
export const handleNaturalQueueEnd = async ({
  status,
  state,
  getState,
  setState,
  playByIndex,
  playPlayNextTrack,
  fetchSuggestedNext,
  getEffectiveLoopModeFn,
}) => {
  if (!shouldHandleNaturalQueueEnd(status, state)) return false;
  await advanceNextTrack({
    getState,
    setState,
    playByIndex,
    playPlayNextTrack,
    fetchSuggestedNext,
    getEffectiveLoopModeFn,
  });
  return true;
};

const commitTrackTransition = ({
  currentIndex,
  getState,
  setState,
  setProgress,
  resetShowLyrics,
  updateWidget,
  loadTrackLyrics,
  fetchSuggestedNext,
  getEffectiveLoopModeFn,
}) => {
  const state = getState();
  const { queue } = state;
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

  if (
    postAppendSkipTarget &&
    postAppendSkipTarget.player === state.player &&
    currentIndex >= postAppendSkipTarget.index
  ) {
    postAppendSkipTarget = null;
  }

  recordRecentlyPlayedId(nextTrackId);

  setState({
    currentTrackIndex: currentIndex,
    currentTrackId: nextTrackId,
    currentTrack: nextTrack,
    smartNextTrack: null,
    smartSuggestions: [],
    smartSuggestionsSeedId: null,
    _explicitSkipToIndex: null,
    hasEnded: false,
  });
  setProgress?.({
    position: 0,
    duration: nextTrack?.duration || 0,
    progress: 0,
  });
  resetShowLyrics?.();

  const runTransitionSideEffects = () => {
    const latest = getState();
    if (!latest?.player || latest.isStopped) return;
    const latestIndex = latest.currentTrackIndex;
    const latestTrack = latest.queue?.[latestIndex];
    if (!latestTrack) return;
    if (latest.currentTrackId !== getTrackId(latestTrack)) return;

    const { activated } = updateLockScreenMetadataIfChanged(
      latest.player,
      latestIndex,
      latestTrack,
      latest.isActiveForLockScreen,
    );
    if (activated) setState({ isActiveForLockScreen: true });

    updateWidget?.(latestTrack, latest.isPlaying);
    loadTrackLyrics?.(latestTrack);

    persistPlaybackSession({
      playlistId: latest.currentPlaylistId,
      queue: latest.queue,
      currentIndex: latestIndex,
      isRandomPlaylist: latest.isRandomPlaylist,
      randomSeed: latest.randomSeed,
      isLocalPlaylist: latest.isLocalPlaylist,
    });
  };

  clearPendingTransitionEffects();
  if (typeof setTimeout === "function") {
    pendingTransitionEffectsTimer = setTimeout(() => {
      pendingTransitionEffectsTimer = null;
      runTransitionSideEffects();
    }, TRANSITION_SIDE_EFFECT_DEBOUNCE_MS);
  } else {
    runTransitionSideEffects();
  }

  prefetchNextPageIfNeeded(getState(), currentIndex, {
    getState,
    setState,
    fetchSuggestedNext,
    getEffectiveLoopModeFn:
      getEffectiveLoopModeFn || getState().getEffectiveLoopMode,
  });
};

export const executeTrackTransition = ({
  currentIndex,
  getState,
  setState,
  setProgress,
  resetShowLyrics,
  updateWidget,
  loadTrackLyrics,
  playPlayNextTrack,
  playByIndex,
  fetchSuggestedNext,
  getEffectiveLoopModeFn,
}) => {
  const state = getState();
  const pendingSkipIndex = state._explicitSkipToIndex;
  if (pendingSkipIndex != null && currentIndex !== pendingSkipIndex) {
    // Ignore intermediate native indices while an explicit nativeSkipTo is settling
    return "ignored";
  }

  const isExplicitJump = pendingSkipIndex === currentIndex;
  const isNaturalNextStep =
    currentIndex === state.currentTrackIndex + 1 ||
    (state.currentTrackIndex >= 0 &&
      state.currentTrackIndex === state.queue.length - 1 &&
      currentIndex === 0);

  if (
    !isExplicitJump &&
    isNaturalNextStep &&
    !state.isPlayingFromPlayNext &&
    state.repeatMode !== "one" &&
    currentIndex !== state.currentTrackIndex &&
    ((Array.isArray(state.playNextQueue) && state.playNextQueue.length > 0) ||
      state.smartQueueEnabled === true)
  ) {
    void advanceNextTrack({
      getState,
      setState,
      playByIndex: playByIndex || state.playByIndex,
      playPlayNextTrack: playPlayNextTrack || state.playPlayNextTrack,
      fetchSuggestedNext,
      getEffectiveLoopModeFn:
        getEffectiveLoopModeFn || state.getEffectiveLoopMode,
      nativeAlreadyAtIndex: currentIndex,
      transitionCallbacks: {
        setProgress,
        resetShowLyrics,
        updateWidget,
        loadTrackLyrics,
      },
    });
    return "intercepted";
  }

  commitTrackTransition({
    currentIndex,
    getState,
    setState,
    setProgress,
    resetShowLyrics,
    updateWidget,
    loadTrackLyrics,
    fetchSuggestedNext,
    getEffectiveLoopModeFn,
  });
  return "committed";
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

  const buildId = (getState()._buildSeqId ?? 0) + 1;
  setState({ _buildSeqId: buildId });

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

  if (!built || getState()._buildSeqId !== buildId) return false;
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

  const seqId = getState()._playSeqId + 1;

  detachPlaylistPlayer({
    playbackListener: state.playbackListener,
    trackChangedListener: state.trackChangedListener,
  });
  resetTransientSmartQueueState();

  const currentTrack = resolvedTracks[initialIndex];
  const currentId = getTrackId(currentTrack);
  recordRecentlyPlayedId(currentId);

  setState({
    _playSeqId: seqId,

    player: null,
    playbackListener: null,
    trackChangedListener: null,
    isActiveForLockScreen: false,
    isPlayingFromPlayNext: false,
    _isPlayNextNativePlayer: false,
    smartHistory: [],
    smartNextTrack: null,
    smartSuggestions: [],
    smartSuggestionsSeedId: null,
    _explicitSkipToIndex: null,
    currentPlaylistId: playlistId,
    isRandomPlaylist,
    randomSeed,
    isLocalPlaylist: isLocal,
    queue: resolvedTracks,
    currentTrackIndex: initialIndex,
    currentTrackId: currentId,
    currentTrack,
    isPlaying: true,
    isStopped: false,
    hasEnded: false,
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
    const startRes = await startPlaylistInstance(
      resolvedTracks,
      initialIndex,
      currentTrack,
      { expectedSeqId: seqId },
    );
    if (startRes?.cancelled || getState()._playSeqId !== seqId) {
      return false;
    }
  } catch (err) {
    console.error("changePlaylistAndPlay: failed to create player", err);
    if (getState()._playSeqId === seqId) {
      resetValues();
    }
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
  const {
    queue,
    playNextQueue = [],
    isPlayingFromPlayNext = false,
    currentTrack,
    currentTrackId,
    currentTrackIndex,
    player,
    _isPlayNextNativePlayer = false,
    currentPlaylistId,
  } = getState();

  const ids = Array.isArray(songIds) ? songIds : [songIds];
  const removeSet = new Set(ids);
  const filteredPlayNext = playNextQueue.filter(
    (t) => !removeSet.has(getTrackId(t)),
  );
  if (filteredPlayNext.length !== playNextQueue.length) {
    setState({ playNextQueue: filteredPlayNext });
  }

  if (playlistId && playlistId !== currentPlaylistId) return;

  if (isPlayingFromPlayNext && removeSet.has(getTrackId(currentTrack))) {
    const removal = computeQueueRemoval({
      queue,
      songIds,
      currentTrackId:
        currentTrackIndex >= 0 && currentTrackIndex < queue.length
          ? getTrackId(queue[currentTrackIndex])
          : null,
      currentTrackIndex,
    });
    if (removal) {
      setState({
        queue: removal.newQueue,
        currentTrackIndex: removal.newIndex,
      });
    }
    getState().next();
    return;
  }

  const anchorTrackId = isPlayingFromPlayNext
    ? currentTrackIndex >= 0 && currentTrackIndex < queue.length
      ? getTrackId(queue[currentTrackIndex])
      : null
    : currentTrackId;

  const removal = computeQueueRemoval({
    queue,
    songIds,
    currentTrackId: anchorTrackId,
    currentTrackIndex,
  });
  if (!removal) return;

  if (!_isPlayNextNativePlayer) {
    removeSourcesAtIndices(player, removal.indicesToRemove);
  }

  if (removal.removedActive && !isPlayingFromPlayNext) {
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
  } else if (isPlayingFromPlayNext && removal.removedActive) {
    const adjustedIndex =
      removal.newQueue.length > 0
        ? Math.max(
            0,
            Math.min(currentTrackIndex - 1, removal.newQueue.length - 1),
          )
        : -1;
    setState({
      queue: removal.newQueue,
      currentTrackIndex: adjustedIndex,
    });
  } else {
    setState({
      queue: removal.newQueue,
      currentTrackIndex: removal.newIndex,
    });
  }
};
