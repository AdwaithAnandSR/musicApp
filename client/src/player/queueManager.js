import { getDownloadedSongs } from "@services/downloads/downloadService";
import queryClient from "@services/queryClient";
import {
  clearLastPlaybackSession,
  saveLastPlaybackSession,
} from "@services/storage.js";
import { useDownloadStatus } from "@store/appState.store.js";
import { shuffleSongsWithSeed } from "../utils/smartSearchUtils.js";
import { getTrackId, normalizeTracks } from "./trackNormalizer.js";

const LOCAL_PAGE_SIZE = 20;
const SMART_SUGGESTIONS_CACHE_LIMIT = 40;
const RECENTLY_PLAYED_LIMIT = 150;
const PREFETCH_RETRY_DELAYS_MS = [2000, 5000, 15000];

const pendingPageFetches = new WeakMap();
const prefetchRetryState = new WeakMap();
const pendingAppendPromises = new Map();
const pendingPlayNextAdds = new Set();
const recentlyPlayedIds = [];
const recentlyPlayedSet = new Set();
const exhaustedSuggestedSeeds = new Set();
const smartSuggestionsCache = new Map();
const pendingSuggestionFetches = new Map();

export const hasPendingQueueAppend = (playlistId) => {
  if (!playlistId) return false;
  const pending = pendingAppendPromises.get(playlistId);
  return Boolean(pending && pending.size > 0);
};

export const trackPendingQueueAppend = (playlistId, promise) => {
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
    if (current.size === 0) pendingAppendPromises.delete(playlistId);
  };
  promise.then(cleanup, cleanup);
};

export const waitForPendingQueueAppends = async (playlistId) => {
  while (hasPendingQueueAppend(playlistId)) {
    const batch = Array.from(pendingAppendPromises.get(playlistId) || []);
    if (!batch.length) break;
    await Promise.allSettled(batch);
  }
};

export const clearPrefetchRetry = (controller) => {
  if (!controller) return;
  const retry = prefetchRetryState.get(controller);
  if (retry?.timer != null && typeof clearTimeout === "function") {
    clearTimeout(retry.timer);
  }
  prefetchRetryState.delete(controller);
};

export const recordRecentlyPlayedId = (trackOrId) => {
  const id = typeof trackOrId === "string" ? trackOrId : getTrackId(trackOrId);
  if (!id) return;
  if (recentlyPlayedSet.has(id)) {
    const existingIdx = recentlyPlayedIds.indexOf(id);
    if (existingIdx !== -1) recentlyPlayedIds.splice(existingIdx, 1);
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
  pendingAppendPromises.clear();
  pendingPlayNextAdds.clear();
  recentlyPlayedIds.length = 0;
  recentlyPlayedSet.clear();
  exhaustedSuggestedSeeds.clear();
  smartSuggestionsCache.clear();
  pendingSuggestionFetches.clear();
};

export const resetTransientSmartQueueState = () => {
  exhaustedSuggestedSeeds.clear();
};

export const fetchNextPageOnce = (controller) => {
  const fetchNextPage = controller?.fetchNextPage;
  if (typeof fetchNextPage !== "function") {
    return Promise.reject(new Error("Playlist controller has no fetchNextPage"));
  }
  const pending = pendingPageFetches.get(fetchNextPage);
  if (pending) return pending;

  let request;
  try {
    request = Promise.resolve(fetchNextPage({ cancelRefetch: false }));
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
  Array.isArray(a) &&
  Array.isArray(b) &&
  a.length === b.length &&
  a.every((t, i) => getTrackId(t) === getTrackId(b[i]));

export const computeQueueRepeatAllowed = ({
  repeatMode,
  smartQueueEnabled = false,
  currentPlaylistId,
  playlistControllers = {},
  queuePaginationByPlaylist = {},
  isLocalPlaylist,
  queue = [],
  queueHasMore = false,
} = {}) => {
  if (repeatMode !== "queue" || smartQueueEnabled) return false;
  if (queueHasMore) return false;
  const paginationEntry = currentPlaylistId
    ? queuePaginationByPlaylist?.[currentPlaylistId]
    : null;
  const persistentFinalPage =
    Boolean(paginationEntry) && paginationEntry.hasMore === false;
  const controller = playlistControllers?.[currentPlaylistId];
  if (
    controller?.getHasNextPage?.() &&
    (!persistentFinalPage || controller?.chunkedLocalPages === true)
  ) {
    return false;
  }
  if (hasPendingQueueAppend(currentPlaylistId)) return false;

  if (isLocalPlaylist && currentPlaylistId) {
    const actualId = String(currentPlaylistId).replace(/^local-/, "");
    const downloading =
      useDownloadStatus?.getState?.().downloadingPlaylists?.[actualId];
    if (Array.isArray(downloading) && downloading.length > 0) return false;
  }
  return Array.isArray(queue) ? true : false;
};

export const getEffectiveLoopMode = (state) => {
  if (!state) return "none";
  if (state.repeatMode === "one") return "single";
  if (state.smartQueueEnabled) return "none";
  if (state.repeatMode === "queue" && computeQueueRepeatAllowed(state)) {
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
    queueHasMore = false,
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
    !queueHasMore &&
    (queue.length > 1 || (isPlayingFromPlayNext && queue.length > 0))
  ) {
    return queue[0] ?? null;
  }
  return null;
};

const inferPlaybackPlaylistSource = (playlistId, isLocalPlaylist) => {
  const id = String(playlistId || "");
  if (isLocalPlaylist || id.startsWith("local-")) return "local";
  if (id === "HOME") return "home";
  if (id.startsWith("artist_")) return "artist";
  if (id.startsWith("SEARCH-")) return "search";
  if (id.startsWith("VIRTUAL-")) return "smart-search";
  return "playlist";
};

const buildSessionTrackSnapshot = (track) => {
  if (!track || typeof track !== "object") return null;
  const id = getTrackId(track);
  return {
    ...track,
    id: id || track.id,
    _id: track._id || id || track.id,
    isLocal: Boolean(track.isLocal),
  };
};

export const persistPlaybackSession = ({
  playlistId,
  queue = [],
  currentIndex = 0,
  isRandomPlaylist = false,
  randomSeed = null,
  isLocalPlaylist = false,
  currentTrack = null,
  playNextQueue = [],
  queuePagination = null,
  pagination = null,
  queueHasMore = false,
  smartQueueEnabled = false,
  repeatMode = "queue",
  search = null,
  filter = null,
  filterQuery = null,
}) => {
  try {
    const safeQueue = Array.isArray(queue) ? queue : [];
    const safeIndex = Math.max(0, Number(currentIndex) || 0);
    const activeTrack = currentTrack || safeQueue[safeIndex];
    if (!activeTrack) return;
    const nextPlayNext = playNextQueue?.[0] || null;
    const upcomingTrack = nextPlayNext || safeQueue[safeIndex + 1];
    const descriptor =
      (queuePagination && typeof queuePagination === "object"
        ? queuePagination
        : null) ||
      (pagination && typeof pagination === "object" ? pagination : null);
    const playlistSource = descriptor?.source ||
      inferPlaybackPlaylistSource(playlistId, isLocalPlaylist);
    const descriptorSearch =
      descriptor?.search ??
      descriptor?.filter ??
      descriptor?.filterQuery ??
      null;
    const filterValue =
      search ?? filter ?? filterQuery ?? descriptorSearch ?? null;
    const trackSnapshot = buildSessionTrackSnapshot(activeTrack);
    const trackId = String(getTrackId(activeTrack) || "");
    saveLastPlaybackSession({
      version: 2,
      playlistId,
      playlistType: playlistSource,
      songId: trackId,
      trackId,
      nextSongId: upcomingTrack ? getTrackId(upcomingTrack) : null,
      isRandom: Boolean(isRandomPlaylist),
      isRandomPlaylist: Boolean(isRandomPlaylist),
      randomSeed: randomSeed ?? null,
      isLocal: Boolean(isLocalPlaylist),
      isLocalPlaylist: Boolean(isLocalPlaylist),
      pageNum: Math.floor(safeIndex / 20) + 1,
      currentTrackIndex: safeIndex,
      queueLength: safeQueue.length,
      currentTrack: trackSnapshot,
      track: trackSnapshot,
      queueHasMore: Boolean(queueHasMore),
      queuePagination: descriptor,
      pagination: descriptor,
      smartQueueEnabled: Boolean(smartQueueEnabled),
      repeatMode: repeatMode || "queue",
      search: filterValue,
      filter: filterValue,
      filterQuery: filterValue,
      searchQuery: filterValue,
      smartQuery:
        descriptor?.source === "smart-search" ? descriptor.query ?? null : null,
      smartGroupId:
        descriptor?.source === "smart-search" ? descriptor.group ?? null : null,
      sorting: {
        mode: isRandomPlaylist ? "random" : "default",
        random: Boolean(isRandomPlaylist),
        seed: randomSeed ?? null,
        source: playlistSource,
      },
      filtering: {
        query: filterValue,
        group: descriptor?.group ?? null,
      },
      savedAtMs: Date.now(),
    });
  } catch (_) {}
};

export const clearPersistedPlaybackSession = () => {
  try {
    clearLastPlaybackSession();
  } catch (_) {}
};

const shuffleTracks = (tracks, targetTrackId, randomSeed = null) => {
  const numericSeed = Number(randomSeed);
  const seed =
    randomSeed !== null &&
    randomSeed !== undefined &&
    Number.isFinite(numericSeed)
      ? numericSeed
      : Math.random();
  const allShuffled = shuffleSongsWithSeed(tracks, seed);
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
      const allShuffled = shuffleTracks(tracks, trackId, randomSeed);
      if (allShuffled.length > LOCAL_PAGE_SIZE) {
        let offset = LOCAL_PAGE_SIZE;
        let isFetching = false;
        setPlaylistController?.(playlistId, {
          chunkedLocalPages: true,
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
              await onAppendChunk?.(playlistId, nextChunk, true, randomSeed);
            } finally {
              isFetching = false;
            }
          },
        });
        tracks = allShuffled.slice(0, LOCAL_PAGE_SIZE);
      } else {
        tracks = allShuffled;
        clearPlaylistController?.(playlistId);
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

export const prepareAppendTracks = async (queue, tracks) => {
  const existingIds = new Set((queue || []).map(getTrackId));
  const newTracks = (tracks || []).filter(
    (t) => !existingIds.has(getTrackId(t)),
  );
  if (!newTracks.length) return [];
  return normalizeTracks(newTracks);
};

export const pickBestSmartNextTrack = (
  candidates = [],
  {
    currentTrackId = null,
    playNextQueue = [],
    smartHistory = [],
    extraExcludeIds = null,
  } = {},
) => {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const excluded = new Set(recentlyPlayedIds);
  if (Array.isArray(playNextQueue)) {
    for (const item of playNextQueue) {
      const id = getTrackId(item);
      if (id) excluded.add(id);
    }
  }
  if (Array.isArray(smartHistory)) {
    for (const item of smartHistory) {
      const id = getTrackId(item);
      if (id) excluded.add(id);
    }
  }
  if (extraExcludeIds) {
    for (const id of extraExcludeIds) {
      if (id) excluded.add(String(id));
    }
  }

  for (const item of candidates) {
    const id = getTrackId(item);
    if (!id || !item?.url) continue;
    if (currentTrackId && id === String(currentTrackId)) continue;
    if (excluded.has(id)) continue;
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

const bestSmartFromState = (suggestions, trackId, state) =>
  pickBestSmartNextTrack(suggestions, {
    currentTrackId: trackId,
    playNextQueue: state?.playNextQueue,
    smartHistory: state?.smartHistory,
  });

/**
 * Fetches & caches smart-suggest candidates for trackId (shared by continuous
 * Smart Queue playback and the Full View Recommended Next sheet).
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
    return { suggestions: [], nextTrack: null, failed: false };
  }

  const initialState = getState?.() || {};
  const cached = !forceRefresh
    ? smartSuggestionsCache.get(normalizedSeedId)
    : undefined;
  if (cached !== undefined) {
    const bestFromCache = bestSmartFromState(
      cached,
      normalizedSeedId,
      initialState,
    );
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
      return {
        suggestions: cached,
        nextTrack: bestFromCache,
        failed: false,
      };
    }
  }

  if (typeof fetchSuggestedNext !== "function") {
    return { suggestions: [], nextTrack: null, failed: false };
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
      const bestNext = bestSmartFromState(
        validTracks,
        normalizedSeedId,
        fresh,
      );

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

      return {
        suggestions: validTracks,
        nextTrack: bestNext,
        failed: false,
      };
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
      return { suggestions: [], nextTrack: null, failed: true };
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
  if (state?.smartQueueEnabled === true) {
    const activeId = getTrackId(state.currentTrack);
    if (activeId) {
      if (typeof smartQueueHelpers?.resolveSmart === "function") {
        void smartQueueHelpers.resolveSmart();
      } else if (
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
    }
  }

  const playlistId = state?.currentPlaylistId;
  const persistentEntry = playlistId
    ? state?.queuePaginationByPlaylist?.[playlistId]
    : null;
  const controller = state?.playlistControllers?.[playlistId];
  const chunkedLocalController = controller?.chunkedLocalPages === true;
  if (persistentEntry?.hasMore === false && !chunkedLocalController) return;
  if (
    !controller ||
    !controller.getHasNextPage() ||
    controller.getIsFetchingNextPage() ||
    state.queue.length - currentIndex > 3
  ) {
    return;
  }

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
          fresh.currentPlaylistId !== playlistId ||
          fresh.playlistControllers?.[playlistId] !== controller ||
          (fresh.queuePaginationByPlaylist?.[playlistId]?.hasMore === false &&
            controller?.chunkedLocalPages !== true) ||
          !controller.getHasNextPage() ||
          controller.getIsFetchingNextPage() ||
          fresh.queue.length - fresh.currentTrackIndex > 3
        ) {
          return;
        }
        prefetchNextPageIfNeeded(fresh, fresh.currentTrackIndex, {
          ...smartQueueHelpers,
          getState: getLatestState,
          setState: smartQueueHelpers?.setState,
        });
      }, delayMs);
    },
  );
};
