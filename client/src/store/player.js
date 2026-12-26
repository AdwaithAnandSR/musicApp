import { create } from "zustand";

import {
  getSmartQueueEnabled,
  setSmartQueueEnabled,
} from "@services/storage.js";
import { useDownloadStatus, useStatus } from "@store/appState.store.js";
import * as NativeAudio from "../player/audioEngine.js";
import {
  buildResolvedQueue,
  clearPrefetchRetry,
  computeQueueRepeatAllowed,
  clearPersistedPlaybackSession,
  fetchNextPageOnce,
  getEffectiveLoopMode,
  hasPendingQueueAppend,
  peekNext as peekNextTrack,
  persistPlaybackSession,
  pickBestSmartNextTrack,
  prefetchNextPageIfNeeded,
  prepareAppendTracks,
  recordRecentlyPlayedId,
  resetTransientSmartQueueState,
  resolveSmartSuggestionsForTrack,
  trackPendingQueueAppend,
  waitForPendingQueueAppends,
} from "../player/queueManager.js";
import {
  fetchQueuePaginationPage,
  withNextPaginationCursor,
} from "../player/queuePagination.js";
import {
  clearSleepTimerHandle,
  clearSleepTimerStorage,
  configureSleepTimer,
} from "../player/sleepTimer.js";
import {
  fetchAppendedLocalTracks,
  getTrackId,
  loadLyricsForCurrentTrack,
  normalizeTracks,
  revertDeletedTracks,
  syncDownloadedTracks,
} from "../player/trackNormalizer.js";

export const ensureBackgroundAudioMode = (...args) => {
  if (typeof NativeAudio.ensureBackgroundAudioMode === "function") {
    return NativeAudio.ensureBackgroundAudioMode(...args);
  }
  return Promise.resolve(true);
};

export const useProgress = create(() => ({
  position: 0,
  duration: 0,
  progress: 0,
}));

const DEFAULT_COMMANDS = {
  GET_STATE: "expo.modules.music.GET_STATE",
  GET_TIMELINE_PART: "expo.modules.music.GET_TIMELINE_PART",
  SET_QUEUE: "expo.modules.music.SET_QUEUE",
  SET_QUEUE_PAGINATION: "expo.modules.music.SET_QUEUE_PAGINATION",
  REPORT_QUEUE_CONTINUATION: "expo.modules.music.REPORT_QUEUE_CONTINUATION",
  APPEND_QUEUE: "expo.modules.music.APPEND_QUEUE",
  REMOVE_QUEUE: "expo.modules.music.REMOVE_QUEUE",
  REPLACE_ITEM: "expo.modules.music.REPLACE_ITEM",
  PLAY_INDEX: "expo.modules.music.PLAY_INDEX",
  ADD_PLAY_NEXT: "expo.modules.music.ADD_PLAY_NEXT",
  REMOVE_PLAY_NEXT: "expo.modules.music.REMOVE_PLAY_NEXT",
  CLEAR_PLAY_NEXT: "expo.modules.music.CLEAR_PLAY_NEXT",
  SET_SMART_NEXT: "expo.modules.music.SET_SMART_NEXT",
  SET_SMART_QUEUE_ENABLED: "expo.modules.music.SET_SMART_QUEUE_ENABLED",
  SET_REPEAT_MODE: "expo.modules.music.SET_REPEAT_MODE",
  SET_QUEUE_LOOP_ALLOWED: "expo.modules.music.SET_QUEUE_LOOP_ALLOWED",
  PLAY: "expo.modules.music.PLAY",
  PAUSE: "expo.modules.music.PAUSE",
  TOGGLE: "expo.modules.music.TOGGLE",
  NEXT: "expo.modules.music.NEXT",
  PREVIOUS: "expo.modules.music.PREVIOUS",
  SEEK_TO: "expo.modules.music.SEEK_TO",
  SET_PLAYBACK_RATE: "expo.modules.music.SET_PLAYBACK_RATE",
  SET_SLEEP_TIMER: "expo.modules.music.SET_SLEEP_TIMER",
  CLEAR_PLAYBACK: "expo.modules.music.CLEAR_PLAYBACK",
};

const getCommands = () => ({
  ...DEFAULT_COMMANDS,
  ...(NativeAudio.musicCommands || {}),
});

const fetchSuggestedNextLazy = (songId, excludeIds, limit) => {
  // Lazy require breaks static module cycle between store/player.js and controllers/song.controller.js
  try {
    if (typeof require !== "function") return Promise.resolve([]);
    const controller = require("@controllers/song.controller.js");
    if (typeof controller?.fetchSuggestedNext !== "function") {
      return Promise.resolve([]);
    }
    return controller.fetchSuggestedNext(songId, excludeIds, limit);
  } catch (error) {
    return Promise.reject(error);
  }
};

const cleanString = (value) => {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  return "";
};

const fallbackNativeToTrack = (item) => {
  if (!item || typeof item !== "object") return null;
  const id = cleanString(item.id) || cleanString(item.uri);
  const uri = cleanString(item.uri);
  if (!id || !uri) return null;
  const artwork = cleanString(item.artwork) || undefined;
  const title = cleanString(item.title);
  const artist = cleanString(item.artist);
  const album = cleanString(item.album);
  const durationMs = Number(item.durationMs);
  return {
    _id: id,
    id,
    url: uri,
    cloudUrl: item.isLocal ? undefined : uri,
    title,
    artist,
    album: album || undefined,
    cover: artwork,
    artwork,
    duration:
      Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 1000 : 0,
    isLocal: Boolean(item.isLocal),
    metadata: {
      title,
      artists: artist
        ? artist
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean)
        : [],
      ...(album ? { album_or_movie: album } : {}),
    },
  };
};

const nativeItemToTrack = (item) => {
  if (typeof NativeAudio.nativeMusicItemToTrack === "function") {
    return NativeAudio.nativeMusicItemToTrack(item);
  }
  return fallbackNativeToTrack(item);
};

const trackUrl = (track) =>
  cleanString(track?.url) ||
  cleanString(track?.localUrl) ||
  cleanString(track?.cloudUrl);

const copyLyricsFields = (source, target) => {
  if (!source) return target;
  const out = { ...target };
  for (const key of ["lyrics", "lyricsAsText", "synced"]) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
};

export const usePlayer = create((set, get) => {
  const nativePlayerFacade = { __expoMusicNative: true };
  const richTracks = new Map();
  const pendingPlayNextAdds = new Set();
  const commands = getCommands();

  const initialStoredSmartPreference = (() => {
    try {
      return Boolean(getSmartQueueEnabled());
    } catch (_) {
      return false;
    }
  })();
  let storedSmartPreferenceCache = initialStoredSmartPreference;
  let lastNativeSmartQueueEnabled = false;
  let latestNativeSmartNextTrack = null;
  let lastContextPlaySeq = 0;
  let endedHandledKey = null;
  let handledBoundaryRequestKey = null;

  let timelineSyncPromise = null;
  let timelineSyncDirty = false;
  let lastPersistedPlaybackSessionSignature = null;
  const optimisticTrackUpdates = new Map();

  const stableDescriptorSignature = (value) => {
    if (value === undefined || value === null) return "null";
    if (typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) {
      return `[${value.map(stableDescriptorSignature).join(",")}]`;
    }
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableDescriptorSignature(value[key])}`,
      )
      .join(",")}}`;
  };

  let smartSyncPromise = null;
  let smartSyncRunning = false;
  let smartSyncQueued = false;
  let pendingForceSmartSync = false;

  let queuePolicyPromise = null;
  let queuePolicyDirty = false;
  let smartPreferenceSyncing = false;

  const writeSmartPreference = (enabled) => {
    storedSmartPreferenceCache = Boolean(enabled);
    try {
      setSmartQueueEnabled(storedSmartPreferenceCache);
    } catch (_) {}
  };

  const rememberTracks = (tracks) => {
    if (!Array.isArray(tracks)) return;
    for (const track of tracks) {
      const id = track ? getTrackId(track) : null;
      if (!id) continue;
      const key = String(id);
      if (richTracks.has(key)) richTracks.delete(key);
      richTracks.set(key, track);
      while (richTracks.size > 1200) {
        const oldest = richTracks.keys().next().value;
        if (oldest === undefined) break;
        richTracks.delete(oldest);
      }
    }
  };

  const buildExistingTrackMap = (state) => {
    const map = new Map();
    const add = (track) => {
      if (!track) return;
      const id = getTrackId(track);
      if (!id) return;
      const key = String(id);
      if (!map.has(key)) map.set(key, track);
    };
    add(state.currentTrack);
    (state.queue || []).forEach(add);
    (state.playNextQueue || []).forEach(add);
    (state.smartHistory || []).forEach(add);
    add(state.smartNextTrack);
    return map;
  };

  const nativeItemMatchesTrack = (item, expectedItem) => {
    if (!item || !expectedItem) return false;
    return (
      cleanString(item.uri) === cleanString(expectedItem.uri) &&
      Boolean(item.isLocal) === Boolean(expectedItem.isLocal) &&
      cleanString(item.title) === cleanString(expectedItem.title) &&
      cleanString(item.artist) === cleanString(expectedItem.artist) &&
      cleanString(item.album) === cleanString(expectedItem.album) &&
      cleanString(item.artwork) === cleanString(expectedItem.artwork) &&
      Number(item.durationMs || 0) === Number(expectedItem.durationMs || 0) &&
      (cleanString(item.mimeType) || null) ===
        (cleanString(expectedItem.mimeType) || null)
    );
  };

  const mapNativeItem = (item, existingById) => {
    const fallback = nativeItemToTrack(item);
    if (!fallback) return null;
    const id = String(item.id || getTrackId(fallback));
    const existing = existingById?.get(id) || richTracks.get(id) || null;
    let optimistic = optimisticTrackUpdates.get(id) || null;
    if (
      optimistic &&
      nativeItemMatchesTrack(item, optimistic.expectedItem)
    ) {
      optimisticTrackUpdates.delete(id);
      optimistic = null;
    }
    if (!existing || typeof existing !== "object") {
      return optimistic ? { ...fallback, ...optimistic.fields } : fallback;
    }

    const artwork =
      cleanString(item.artwork) ||
      cleanString(existing.artwork) ||
      cleanString(existing.cover) ||
      fallback.artwork;
    const subtitle =
      cleanString(item.title) ||
      cleanString(existing.title) ||
      fallback.title;
    const artist =
      cleanString(item.artist) ||
      cleanString(existing.artist) ||
      fallback.artist;
    const album =
      cleanString(item.album) ||
      cleanString(existing.album) ||
      fallback.album;
    const durationMs = Number(item.durationMs);
    const duration =
      Number.isFinite(existing.duration) && existing.duration > 0
        ? existing.duration
        : Number.isFinite(durationMs) && durationMs > 0
          ? durationMs / 1000
          : fallback.duration;
    const isLocal = Boolean(item.isLocal);
    const mapped = {
      ...existing,
      _id: existing._id ?? fallback._id,
      id: existing.id ?? fallback.id,
      url: cleanString(item.uri) || existing.url || fallback.url,
      cloudUrl:
        existing.cloudUrl ?? (isLocal ? fallback.cloudUrl : cleanString(item.uri)),
      title: subtitle,
      artist,
      album: album || existing.album,
      cover: artwork,
      artwork,
      duration,
      isLocal,
      metadata: existing.metadata || fallback.metadata,
    };
    if (!optimistic) return mapped;
    return copyLyricsFields(existing, {
      ...mapped,
      ...optimistic.fields,
    });
  };

  const mapNativeItems = (items, existingById) => {
    if (!Array.isArray(items)) return [];
    const result = [];
    for (const item of items) {
      const mapped = mapNativeItem(item, existingById);
      if (mapped) result.push(mapped);
    }
    return result;
  };

  const toNativeTrack = (track) => {
    if (typeof NativeAudio.toNativeMusicItem === "function") {
      return NativeAudio.toNativeMusicItem(track);
    }
    if (!track || typeof track !== "object") return null;
    const id = cleanString(track._id || track.id);
    const uri =
      cleanString(track.url) ||
      cleanString(track.localUrl) ||
      cleanString(track.cloudUrl);
    if (!id || !uri) return null;
    const durationMs = Number(track.durationMs);
    const duration = Number(track.duration);
    return {
      id,
      uri,
      title: cleanString(track.title) || cleanString(track.metadata?.title),
      artist:
        cleanString(track.artist) ||
        (Array.isArray(track.metadata?.artists)
          ? track.metadata.artists.map(cleanString).filter(Boolean).join(", ")
          : ""),
      album:
        cleanString(track.album) ||
        cleanString(track.album_or_movie) ||
        cleanString(track.albumTitle) ||
        cleanString(track.metadata?.album_or_movie),
      artwork:
        cleanString(track.artwork) ||
        cleanString(track.cover) ||
        cleanString(track.metadata?.artwork),
      durationMs:
        Number.isFinite(duration) && duration > 0
          ? Math.round(duration * 1000)
          : Number.isFinite(durationMs) && durationMs > 0
            ? Math.round(durationMs)
            : 0,
      isLocal: Boolean(track.isLocal) || uri.startsWith("file://"),
      mimeType: cleanString(track.mimeType) || null,
    };
  };

  const hasOwn = (object, key) =>
    Object.prototype.hasOwnProperty.call(object || {}, key);

  const overlayLocalTimelineChanges = (
    nativeItems,
    baselineItems,
    currentItems,
  ) => {
    const baselineById = new Map();
    for (const track of baselineItems || []) {
      const id = getTrackId(track);
      if (id && !baselineById.has(String(id))) {
        baselineById.set(String(id), track);
      }
    }
    const currentById = new Map();
    for (const track of currentItems || []) {
      const id = getTrackId(track);
      if (id && !currentById.has(String(id))) {
        currentById.set(String(id), track);
      }
    }
    const removedIds = new Set();
    for (const id of baselineById.keys()) {
      if (!currentById.has(id)) removedIds.add(id);
    }

    const result = [];
    for (const nativeItem of nativeItems || []) {
      const id = getTrackId(nativeItem);
      const key = id ? String(id) : "";
      if (key && removedIds.has(key)) continue;
      const baseline = key ? baselineById.get(key) : null;
      const current = key ? currentById.get(key) : null;
      if (current && !baseline) {
        result.push(current);
        continue;
      }
      if (!baseline || !current) {
        result.push(nativeItem);
        continue;
      }
      const keys = new Set([
        ...Object.keys(baseline),
        ...Object.keys(current),
      ]);
      let merged = null;
      for (const field of keys) {
        const inBaseline = hasOwn(baseline, field);
        const inCurrent = hasOwn(current, field);
        if (inBaseline === inCurrent) {
          if (!inCurrent || baseline[field] === current[field]) continue;
        }
        if (!merged) merged = { ...nativeItem };
        if (inCurrent) {
          merged[field] = current[field];
        } else {
          delete merged[field];
        }
      }
      result.push(merged || nativeItem);
    }

    const presentIds = new Set();
    for (const item of result) {
      const id = getTrackId(item);
      if (id) presentIds.add(String(id));
    }
    for (const track of currentItems || []) {
      const id = getTrackId(track);
      if (!id) continue;
      const key = String(id);
      if (!baselineById.has(key) && !presentIds.has(key)) {
        result.push(track);
        presentIds.add(key);
      }
    }
    return result;
  };

  const requestNativeTimelineSync = () => {
    if (typeof NativeAudio.getNativeTimelinePart !== "function") {
      set({ _nativeTimelineLoaded: true });
      return null;
    }
    timelineSyncDirty = true;
    if (timelineSyncPromise) return timelineSyncPromise;

    const runner = (async () => {
      while (timelineSyncDirty) {
        timelineSyncDirty = false;
        const baseline = get();
        const baselineQueue = baseline.queue || [];
        const baselinePlayNext = baseline.playNextQueue || [];
        const baselineSmartHistory = baseline.smartHistory || [];
        const fetchPart = async (kind) => {
          const items = [];
          let offset = 0;
          let total = Infinity;
          while (offset < total) {
            const part = await NativeAudio.getNativeTimelinePart(
              kind,
              offset,
              100,
            );
            if (!part || !Array.isArray(part.items)) break;
            const partTotal = Number(part.total);
            total =
              Number.isFinite(partTotal) && partTotal >= 0
                ? partTotal
                : offset + part.items.length;
            items.push(...part.items);
            if (part.items.length === 0) break;
            offset += part.items.length;
          }
          return items;
        };
        const [queueRaw, playNextRaw, smartRaw] = await Promise.all([
          fetchPart("queue"),
          fetchPart("playNextQueue"),
          fetchPart("smartHistory"),
        ]);
        set((state) => {
          const existingById = buildExistingTrackMap(state);
          const queue = overlayLocalTimelineChanges(
            mapNativeItems(queueRaw, existingById),
            baselineQueue,
            state.queue || [],
          );
          const playNextQueue = overlayLocalTimelineChanges(
            mapNativeItems(playNextRaw, existingById),
            baselinePlayNext,
            state.playNextQueue || [],
          );
          const smartHistory = overlayLocalTimelineChanges(
            mapNativeItems(smartRaw, existingById),
            baselineSmartHistory,
            state.smartHistory || [],
          );
          rememberTracks([...queue, ...playNextQueue, ...smartHistory]);
          const patch = {
            queue,
            playNextQueue,
            smartHistory,
            _nativeTimelineLoaded: true,
          };
          if (
            state.currentTrack &&
            state.currentTrackIndex >= 0 &&
            queue[state.currentTrackIndex] &&
            String(getTrackId(queue[state.currentTrackIndex])) ===
              String(getTrackId(state.currentTrack))
          ) {
            patch.currentTrack = copyLyricsFields(state.currentTrack, {
              ...state.currentTrack,
              ...queue[state.currentTrackIndex],
            });
          }
          return patch;
        });
        persistCurrentPlaybackSession();
      }
    })()
      .catch((error) => {
        timelineSyncDirty = false;
        console.error("Native timeline sync error:", error);
        set({ _nativeTimelineLoaded: true });
      })
      .finally(() => {
        timelineSyncPromise = null;
      });

    timelineSyncPromise = runner;
    return runner;
  };

  const waitForNativeTimelineSync = async () => {
    while (timelineSyncPromise) {
      const pending = timelineSyncPromise;
      try {
        await pending;
      } catch (_) {
        // Timeline sync errors leave the slim snapshot state intact.
      }
      if (timelineSyncPromise === pending) break;
    }
  };

  const dispatchNative = async (action, payload = {}, options = {}) => {
    if (typeof NativeAudio.sendNativeMusicCommand !== "function") return null;
    try {
      await waitForNativeTimelineSync();
      const snapshot = await NativeAudio.sendNativeMusicCommand(
        action,
        payload,
      );
      if (snapshot) {
        applyNativeSnapshot(snapshot, {
          skipTimelineSync: Boolean(options.suppressTimelineSync),
        });
        await waitForNativeTimelineSync();
      }
      return snapshot || null;
    } catch (error) {
      console.log("Native playback command failed:", action, error);
      return null;
    }
  };

  const applyNativeProgress = (progress) => {
    if (!progress || typeof progress.positionMs !== "number") return;
    const state = get();
    if (!state.currentTrack) return;

    const currentDurationMs = Number(state.currentTrack.duration) * 1000;
    const eventDurationMs = Number(progress.durationMs);
    const durationMs =
      Number.isFinite(eventDurationMs) && eventDurationMs > 0
        ? eventDurationMs
        : Number.isFinite(currentDurationMs) && currentDurationMs > 0
          ? currentDurationMs
          : 0;

    const position = Math.max(0, progress.positionMs / 1000);
    const duration = durationMs > 0 ? durationMs / 1000 : 0;
    const safePosition =
      duration > 0 ? Math.min(position, duration) : position;
    const progressRatio =
      duration > 0 ? Math.max(0, Math.min(1, position / duration)) : 0;

    useProgress.setState({
      position: safePosition,
      duration,
      progress: progressRatio,
    });
  };

  const persistCurrentPlaybackSession = () => {
    try {
      const state = get();
      const playlistId = state.currentPlaylistId;
      const track =
        state.currentTrack ||
        (state.currentTrackIndex >= 0
          ? state.queue?.[state.currentTrackIndex]
          : null);
      if (!playlistId || !track) return;
      const entry = state.queuePaginationByPlaylist?.[playlistId] || null;
      const controller = state.playlistControllers?.[playlistId] || null;
      const descriptor =
        entry?.descriptor ??
        controller?.pagination ??
        (state.currentPlaylistId === playlistId
          ? state.queuePagination
          : null) ??
        null;
      const hasMore = entry
        ? Boolean(entry.hasMore)
        : controller && typeof controller.getHasNextPage === "function"
          ? Boolean(controller.getHasNextPage())
          : Boolean(state.queueHasMore);
      const trackId = String(getTrackId(track) || "");
      const nextCandidate =
        state.playNextQueue?.[0] ||
        state.queue?.[Number(state.currentTrackIndex) + 1] ||
        null;
      const nextTrackId = nextCandidate
        ? String(getTrackId(nextCandidate) || "")
        : "";
      const signature = JSON.stringify([
        playlistId,
        trackId,
        nextTrackId,
        track?.title || "",
        track?.artist || "",
        track?.url || track?.localUrl || track?.cloudUrl || "",
        Number(state.currentTrackIndex),
        Boolean(state.isRandomPlaylist),
        state.randomSeed ?? null,
        Boolean(state.isLocalPlaylist),
        Boolean(hasMore),
        Boolean(state.smartQueueEnabled),
        state.repeatMode || "queue",
        Array.isArray(state.queue) ? state.queue.length : 0,
        stableDescriptorSignature(descriptor),
      ]);
      if (signature === lastPersistedPlaybackSessionSignature) return;
      lastPersistedPlaybackSessionSignature = signature;
      const fullTrack =
        richTracks.get(trackId) || state.currentTrack || track;
      persistPlaybackSession({
        playlistId,
        queue: state.queue || [],
        currentIndex: state.currentTrackIndex,
        isRandomPlaylist: state.isRandomPlaylist,
        randomSeed: state.randomSeed,
        isLocalPlaylist: state.isLocalPlaylist,
        currentTrack: fullTrack,
        playNextQueue: state.playNextQueue || [],
        queuePagination: descriptor,
        queueHasMore: hasMore,
        smartQueueEnabled: state.smartQueueEnabled,
        repeatMode: state.repeatMode,
      });
    } catch (_) {}
  };

  const scheduleSmartPreferenceSync = () => {
    Promise.resolve()
      .then(async () => {
        if (smartPreferenceSyncing) return;
        const state = get();
        const hasTimeline =
          state.queue.length > 0 ||
          state.playNextQueue.length > 0 ||
          Boolean(state.currentTrack) ||
          state.smartHistory.length > 0;
        if (hasTimeline) return;
        const desired = Boolean(state.smartQueueEnabled);
        if (lastNativeSmartQueueEnabled === desired) return;
        smartPreferenceSyncing = true;
        try {
          await dispatchNative(commands.SET_SMART_QUEUE_ENABLED, {
            enabled: desired,
          });
        } finally {
          smartPreferenceSyncing = false;
        }
      })
      .catch(() => {});
  };

  const applyNativeSnapshot = (snapshot, options = {}) => {
    if (!snapshot || typeof snapshot !== "object") return false;
    const prev = get();

    const revision = Number.isFinite(Number(snapshot.revision))
      ? Number(snapshot.revision)
      : null;
    const updatedAtMs = Number.isFinite(Number(snapshot.updatedAtMs))
      ? Number(snapshot.updatedAtMs)
      : null;
    if (
      revision !== null &&
      updatedAtMs !== null &&
      prev._nativeRevision === revision &&
      prev._nativeUpdatedAtMs === updatedAtMs
    ) {
      return false;
    }

    const existingById = buildExistingTrackMap(prev);
    const hasQueueArray = Array.isArray(snapshot.queue);
    const hasPlayNextArray = Array.isArray(snapshot.playNextQueue);
    const hasSmartHistoryArray = Array.isArray(snapshot.smartHistory);
    const hasAnyTimelineArrays =
      hasQueueArray || hasPlayNextArray || hasSmartHistoryArray;
    const mappedQueue = hasQueueArray
      ? mapNativeItems(snapshot.queue, existingById)
      : prev.queue || [];
    const mappedPlayNext = hasPlayNextArray
      ? mapNativeItems(snapshot.playNextQueue, existingById)
      : prev.playNextQueue || [];
    const mappedSmartHistory = hasSmartHistoryArray
      ? mapNativeItems(snapshot.smartHistory, existingById)
      : prev.smartHistory || [];
    const mappedNativeSmartNext = mapNativeItem(
      snapshot.smartNextTrack,
      existingById,
    );
    let mappedCurrent = mapNativeItem(snapshot.currentTrack, existingById);

    const snapshotMainIndex = Number(snapshot.currentTrackIndex);
    const normalizedMainIndex = Number.isFinite(snapshotMainIndex)
      ? Math.trunc(snapshotMainIndex)
      : -1;
    const nextOverride =
      snapshot.currentOverrideKind === "playNext" ||
      snapshot.currentOverrideKind === "smart"
        ? snapshot.currentOverrideKind
        : null;

    if (
      mappedCurrent &&
      nextOverride === null &&
      normalizedMainIndex >= 0 &&
      normalizedMainIndex < mappedQueue.length &&
      String(getTrackId(mappedQueue[normalizedMainIndex])) ===
        String(getTrackId(mappedCurrent))
    ) {
      mappedCurrent = copyLyricsFields(
        prev.currentTrack,
        mappedQueue[normalizedMainIndex],
      );
    }

    const prevId =
      prev.currentTrackId != null
        ? String(prev.currentTrackId)
        : prev.currentTrack
          ? String(getTrackId(prev.currentTrack))
          : null;
    const nextId = mappedCurrent
      ? String(getTrackId(mappedCurrent))
      : snapshot.currentTrackId != null
        ? String(snapshot.currentTrackId)
        : null;

    const nextPlaylistId =
      snapshot.currentPlaylistId !== undefined
        ? snapshot.currentPlaylistId
        : prev.currentPlaylistId;
    const nextIsRandomPlaylist =
      snapshot.isRandomPlaylist !== undefined
        ? Boolean(snapshot.isRandomPlaylist)
        : Boolean(prev.isRandomPlaylist);
    const nextRandomSeed =
      snapshot.randomSeed !== undefined
        ? (snapshot.randomSeed ?? null)
        : (prev.randomSeed ?? null);
    const nextIsLocalPlaylist =
      snapshot.isLocalPlaylist !== undefined
        ? Boolean(snapshot.isLocalPlaylist)
        : Boolean(prev.isLocalPlaylist);

    const playlistIdentityChanged =
      String(prev.currentPlaylistId ?? "") !==
        String(nextPlaylistId ?? "") ||
      Boolean(prev.isRandomPlaylist) !== nextIsRandomPlaylist ||
      String(prev.randomSeed ?? "") !== String(nextRandomSeed ?? "") ||
      Boolean(prev.isLocalPlaylist) !== nextIsLocalPlaylist;
    const playSeqChanged = prev._playSeqId !== lastContextPlaySeq;
    const contextChanged =
      prevId !== nextId ||
      (prev.currentOverrideKind ?? null) !== nextOverride ||
      playlistIdentityChanged ||
      playSeqChanged;

    const rawQueue = mappedQueue;
    const rawPlayNext = mappedPlayNext;
    const rawSmartHistory = mappedSmartHistory;
    const snapshotSmartRaw =
      typeof snapshot.smartQueueEnabled === "boolean"
        ? snapshot.smartQueueEnabled
        : Boolean(prev.smartQueueEnabled);
    const hasSession =
      rawQueue.length > 0 ||
      rawPlayNext.length > 0 ||
      rawSmartHistory.length > 0 ||
      Boolean(snapshot.currentTrack) ||
      Boolean(snapshot.smartNextTrack) ||
      Number(snapshot.timelineCount || 0) > 0;
    const nextSmartEnabled = hasSession
      ? snapshotSmartRaw
      : Boolean(prev.smartQueueEnabled);
    lastNativeSmartQueueEnabled = snapshotSmartRaw;
    if (
      hasSession &&
      storedSmartPreferenceCache !== nextSmartEnabled
    ) {
      writeSmartPreference(nextSmartEnabled);
    }

    latestNativeSmartNextTrack = nextSmartEnabled
      ? mappedNativeSmartNext
      : null;

    let nextSmartNextTrack = null;
    if (nextSmartEnabled) {
      nextSmartNextTrack = mappedNativeSmartNext;
    } else if (!contextChanged) {
      nextSmartNextTrack = prev.smartNextTrack ?? null;
    }

    const nextIsPlaying = Boolean(snapshot.isPlaying);
    const nextPlayWhenReady =
      typeof snapshot.playWhenReady === "boolean"
        ? snapshot.playWhenReady
        : Boolean(prev.playWhenReady);
    const nextIsBuffering = Boolean(snapshot.isBuffering);
    const nextIsLoaded = Boolean(snapshot.isLoaded);
    const nextHasEnded = Boolean(snapshot.hasEnded);
    const nextIsStopped =
      typeof snapshot.isStopped === "boolean"
        ? snapshot.isStopped
        : !mappedCurrent && mappedQueue.length === 0;
    const nextIsPlayingFromPlayNext =
      typeof snapshot.isPlayingFromPlayNext === "boolean"
        ? snapshot.isPlayingFromPlayNext
        : Boolean(nextOverride);
    const rawRate = Number(snapshot.playbackRate);
    const nextPlaybackRate =
      Number.isFinite(rawRate) && rawRate > 0 ? rawRate : prev.playbackRate;
    const nextRepeatMode =
      snapshot.repeatMode === "off" ||
      snapshot.repeatMode === "queue" ||
      snapshot.repeatMode === "one"
        ? snapshot.repeatMode
        : prev.repeatMode;
    const nextTimer =
      snapshot.timerEndMs === undefined
        ? prev.timer
        : snapshot.timerEndMs == null
          ? null
          : Number.isFinite(Number(snapshot.timerEndMs))
            ? Number(snapshot.timerEndMs)
            : prev.timer;
    const nextCurrentTrackIndex = Number.isFinite(normalizedMainIndex)
      ? normalizedMainIndex
      : -1;
    const nextPlayer =
      !mappedCurrent || nextIsStopped ? null : nativePlayerFacade;

    const durationMs = Number(snapshot.durationMs);
    const fallbackDurationMs = Number(mappedCurrent?.duration) * 1000;
    const resolvedDurationMs =
      Number.isFinite(durationMs) && durationMs > 0
        ? durationMs
        : Number.isFinite(fallbackDurationMs) && fallbackDurationMs > 0
          ? fallbackDurationMs
          : 0;
    const positionMs = Number(snapshot.positionMs);
    const position = Math.max(
      0,
      Number.isFinite(positionMs) ? positionMs / 1000 : 0,
    );
    const duration =
      resolvedDurationMs > 0 ? resolvedDurationMs / 1000 : 0;
    const safePosition =
      duration > 0 ? Math.min(position, duration) : position;
    const progressRatio =
      duration > 0 ? Math.max(0, Math.min(1, position / duration)) : 0;

    const nextNativeSmartId = mappedNativeSmartNext
      ? String(getTrackId(mappedNativeSmartNext))
      : null;

    const nextQueueHasMore =
      typeof snapshot.queueHasMore === "boolean"
        ? snapshot.queueHasMore
        : Boolean(prev.queueHasMore);
    const nextQueuePagination =
      snapshot.queuePagination !== undefined
        ? (snapshot.queuePagination ?? null)
        : (prev.queuePagination ?? null);
    const nextQueuePaginationSig =
      stableDescriptorSignature(nextQueuePagination);
    const validBoundaryStates = ["idle", "fetching", "retrying", "failed"];
    const nextBoundaryState = validBoundaryStates.includes(
      snapshot.queueBoundaryState,
    )
      ? snapshot.queueBoundaryState
      : prev._nativeQueueBoundaryState || "idle";
    const rawBoundaryRequestId = Number(snapshot.queueBoundaryRequestId);
    const nextBoundaryRequestId =
      Number.isFinite(rawBoundaryRequestId) && rawBoundaryRequestId >= 0
        ? Math.trunc(rawBoundaryRequestId)
        : Number(prev._nativeQueueBoundaryRequestId) || 0;
    const rawBoundaryAttempt = Number(snapshot.queueBoundaryAttempt);
    const nextBoundaryAttempt =
      Number.isFinite(rawBoundaryAttempt) && rawBoundaryAttempt >= 0
        ? Math.trunc(rawBoundaryAttempt)
        : Number(prev._nativeQueueBoundaryAttempt) || 0;
    const rawBoundaryMaxAttempts = Number(snapshot.queueBoundaryMaxAttempts);
    const nextBoundaryMaxAttempts =
      Number.isFinite(rawBoundaryMaxAttempts) && rawBoundaryMaxAttempts > 0
        ? Math.trunc(rawBoundaryMaxAttempts)
        : Number(prev._nativeQueueBoundaryMaxAttempts) || 5;
    const nextBoundaryError =
      snapshot.queueBoundaryError !== undefined
        ? snapshot.queueBoundaryError == null
          ? null
          : String(snapshot.queueBoundaryError)
        : (prev._nativeQueueBoundaryError ?? null);

    const snapshotQueueCount = Number(snapshot.queueCount);
    const hasQueueCount = Number.isFinite(snapshotQueueCount);
    const snapshotPlayNextCount = Number(snapshot.playNextCount);
    const hasPlayNextCount = Number.isFinite(snapshotPlayNextCount);
    const snapshotSmartHistoryCount = Number(snapshot.smartHistoryCount);
    const hasSmartHistoryCount = Number.isFinite(snapshotSmartHistoryCount);
    const nextQueueCount = hasQueueCount
      ? Math.max(0, Math.trunc(snapshotQueueCount))
      : mappedQueue.length;
    const nextPlayNextCount = hasPlayNextCount
      ? Math.max(0, Math.trunc(snapshotPlayNextCount))
      : mappedPlayNext.length;
    const nextSmartHistoryCount = hasSmartHistoryCount
      ? Math.max(0, Math.trunc(snapshotSmartHistoryCount))
      : mappedSmartHistory.length;
    const hasAnyTimeline =
      nextQueueCount > 0 ||
      nextPlayNextCount > 0 ||
      nextSmartHistoryCount > 0 ||
      Boolean(snapshot.currentTrack) ||
      Boolean(snapshot.smartNextTrack) ||
      Number(snapshot.timelineCount || 0) > 0;
    const countsDiffer =
      (hasQueueCount && nextQueueCount !== mappedQueue.length) ||
      (hasPlayNextCount && nextPlayNextCount !== mappedPlayNext.length) ||
      (hasSmartHistoryCount &&
        nextSmartHistoryCount !== mappedSmartHistory.length);
    const shouldSyncTimeline =
      !hasAnyTimelineArrays &&
      !options.skipTimelineSync &&
      ((hasAnyTimeline && !prev._nativeTimelineLoaded) || countsDiffer);
    let nextTimelineLoaded = hasAnyTimelineArrays
      ? true
      : Boolean(prev._nativeTimelineLoaded);
    if (
      !hasAnyTimelineArrays &&
      !hasAnyTimeline &&
      !prev._nativeTimelineLoaded
    ) {
      nextTimelineLoaded = true;
    }
    if (shouldSyncTimeline) nextTimelineLoaded = false;

    let nextQueuePaginationByPlaylist = prev.queuePaginationByPlaylist || {};
    if (nextPlaylistId) {
      const existingEntry =
        nextQueuePaginationByPlaylist[nextPlaylistId] || null;
      if (nextQueuePagination) {
        nextQueuePaginationByPlaylist = {
          ...nextQueuePaginationByPlaylist,
          [nextPlaylistId]: {
            descriptor: nextQueuePagination,
            hasMore: nextQueueHasMore,
          },
        };
      } else if (
        existingEntry &&
        typeof snapshot.queueHasMore === "boolean" &&
        Boolean(existingEntry.hasMore) !== nextQueueHasMore
      ) {
        nextQueuePaginationByPlaylist = {
          ...nextQueuePaginationByPlaylist,
          [nextPlaylistId]: {
            ...existingEntry,
            hasMore: nextQueueHasMore,
          },
        };
      }
    }

    const patch = {
      player: nextPlayer,
      playbackListener: null,
      trackChangedListener: null,
      isActiveForLockScreen: Boolean(mappedCurrent),
      queue: mappedQueue,
      playNextQueue: mappedPlayNext,
      isPlayingFromPlayNext: nextIsPlayingFromPlayNext,
      _isPlayNextNativePlayer: false,
      currentOverrideKind: nextOverride,
      smartQueueEnabled: nextSmartEnabled,
      smartNextTrack: nextSmartNextTrack,
      smartSuggestions: contextChanged ? [] : prev.smartSuggestions || [],
      smartSuggestionsSeedId: contextChanged
        ? null
        : prev.smartSuggestionsSeedId ?? null,
      smartHistory: mappedSmartHistory,
      _explicitSkipToIndex: null,
      currentPlaylistId: nextPlaylistId,
      isRandomPlaylist: nextIsRandomPlaylist,
      randomSeed: nextRandomSeed,
      isLocalPlaylist: nextIsLocalPlaylist,
      currentTrackId: nextId,
      currentTrack: mappedCurrent,
      currentTrackIndex: nextCurrentTrackIndex,
      isPlaying: nextIsPlaying,
      playWhenReady: nextPlayWhenReady,
      isBuffering: nextIsBuffering,
      isLoaded: nextIsLoaded,
      isStopped: nextIsStopped,
      isWaitingForDownload: contextChanged
        ? false
        : Boolean(prev.isWaitingForDownload),
      repeatMode: nextRepeatMode,
      timer: nextTimer,
      hasEnded: nextHasEnded,
      error: snapshot.error ?? null,
      playbackRate: nextPlaybackRate,
      _nativeConnected:
        snapshot.connected === false ? false : true,
      _nativeRevision:
        revision !== null ? revision : prev._nativeRevision,
      _nativeUpdatedAtMs:
        updatedAtMs !== null ? updatedAtMs : prev._nativeUpdatedAtMs,
      _nativeSmartNextId: nextNativeSmartId,
      _nativeQueueRepeatAllowed: Boolean(snapshot.queueRepeatAllowed),
      _nativeQueueHasMore: nextQueueHasMore,
      _nativeQueuePaginationSig: nextQueuePaginationSig,
      _nativeQueueBoundaryState: nextBoundaryState,
      _nativeQueueBoundaryRequestId: nextBoundaryRequestId,
      _nativeQueueBoundaryAttempt: nextBoundaryAttempt,
      _nativeQueueBoundaryMaxAttempts: nextBoundaryMaxAttempts,
      _nativeQueueBoundaryError: nextBoundaryError,
      _nativeTimelineFingerprint:
        snapshot.timelineFingerprint ?? prev._nativeTimelineFingerprint ?? null,
      _nativeTimelineLoaded: nextTimelineLoaded,
      queueHasMore: nextQueueHasMore,
      queuePagination: nextQueuePagination,
      queuePaginationByPlaylist: nextQueuePaginationByPlaylist,
      queueBoundaryState: nextBoundaryState,
      queueBoundaryRequestId: nextBoundaryRequestId,
      queueBoundaryAttempt: nextBoundaryAttempt,
      queueBoundaryMaxAttempts: nextBoundaryMaxAttempts,
      queueBoundaryError: nextBoundaryError,
    };

    rememberTracks(
      [
        ...mappedQueue,
        ...mappedPlayNext,
        ...mappedSmartHistory,
        mappedCurrent,
        mappedNativeSmartNext,
      ].filter(Boolean),
    );

    lastContextPlaySeq = prev._playSeqId;
    if (contextChanged) endedHandledKey = null;

    useProgress.setState({
      position: safePosition,
      duration,
      progress: progressRatio,
    });

    if (nextTimer == null && prev.timer != null) {
      clearSleepTimerStorage();
    } else if (nextTimer != null && prev.timer !== nextTimer) {
      configureSleepTimer(nextTimer);
    }

    set(patch);

    if (shouldSyncTimeline) {
      requestNativeTimelineSync();
    }

    if (contextChanged && mappedCurrent) {
      recordRecentlyPlayedId(nextId);
      useStatus.getState?.()?.resetShowLyrics?.();
      void get().loadTrackLyrics?.(mappedCurrent);
    }

    const playChanged = Boolean(prev.isPlaying) !== nextIsPlaying;
    if (contextChanged || playChanged) {
      get().updateWidget(mappedCurrent, nextIsPlaying);
    }

    if (contextChanged || !hasSession) {
      scheduleSmartPreferenceSync();
    }

    const latest = get();
    const queueChanged = latest.queue.length !== prev.queue.length;
    const indexChanged = latest.currentTrackIndex !== prev.currentTrackIndex;
    if (
      !options.skipTimelineSync &&
      (contextChanged || queueChanged || indexChanged) &&
      latest.currentTrack
    ) {
      prefetchNextPageIfNeeded(
        latest,
        latest.currentTrackIndex,
        prefetchHelpers(),
      );
    }

    if (
      nextBoundaryState === "fetching" &&
      nextBoundaryRequestId > 0 &&
      mappedCurrent
    ) {
      const boundaryKey = `${nextId}:${nextBoundaryRequestId}`;
      if (handledBoundaryRequestKey !== boundaryKey) {
        handledBoundaryRequestKey = boundaryKey;
        Promise.resolve()
          .then(() =>
            handleNativeQueueContinuation(
              nextBoundaryRequestId,
              boundaryKey,
              nextId,
            ),
          )
          .catch((error) =>
            console.error("Native queue continuation handler error:", error),
          );
      }
    } else if (nextBoundaryState === "idle") {
      handledBoundaryRequestKey = null;
    }

    if (
      nextHasEnded &&
      nextPlayWhenReady &&
      mappedCurrent &&
      nextBoundaryState === "idle"
    ) {
      const timelineIndex = Number(snapshot.timelineIndex);
      const key = `${nextId}:${nextCurrentTrackIndex}:${
        Number.isFinite(timelineIndex) ? timelineIndex : -1
      }`;
      if (endedHandledKey !== key) {
        endedHandledKey = key;
        Promise.resolve()
          .then(() => handleNativeEnded(key, nextId))
          .catch((error) =>
            console.error("Native queue end handler error:", error),
          );
      }
    } else if (
      !nextHasEnded ||
      !nextPlayWhenReady ||
      nextBoundaryState !== "idle"
    ) {
      endedHandledKey = null;
    }

    persistCurrentPlaybackSession();
    return true;
  };

  const prefetchHelpers = () => ({
    getState: get,
    setState: set,
    resolveSmart: () => requestSmartSync(false),
  });

  const syncQueuePolicy = () => {
    queuePolicyDirty = true;
    if (queuePolicyPromise) {
      return queuePolicyPromise.then(() => {
        if (queuePolicyDirty) return syncQueuePolicy();
      });
    }

    const runner = (async () => {
      let changed = false;
      while (queuePolicyDirty) {
        queuePolicyDirty = false;
        const state = get();
        if (!state.player || !state.currentTrack) continue;
        const playlistId = state.currentPlaylistId;
        const entry = playlistId
          ? state.queuePaginationByPlaylist?.[playlistId]
          : null;
        const controller = playlistId
          ? state.playlistControllers?.[playlistId]
          : null;
        const chunkedLocalController =
          controller?.chunkedLocalPages === true &&
          typeof controller.getHasNextPage === "function"
            ? controller
            : null;
        const desiredHasMore = chunkedLocalController
          ? Boolean(chunkedLocalController.getHasNextPage())
          : entry
            ? Boolean(entry.hasMore)
            : controller &&
                typeof controller.getHasNextPage === "function"
              ? Boolean(controller.getHasNextPage())
              : Boolean(state.queueHasMore);
        const desiredPagination =
          entry?.descriptor ??
          controller?.pagination ??
          state.queuePagination ??
          null;
        const desiredPaginationSig =
          stableDescriptorSignature(desiredPagination);
        if (
          desiredHasMore !== Boolean(state._nativeQueueHasMore) ||
          desiredPaginationSig !== state._nativeQueuePaginationSig
        ) {
          const snapshot = await dispatchNative(
            commands.SET_QUEUE_PAGINATION,
            {
              playlistId,
              hasMore: desiredHasMore,
              pagination: desiredPagination,
            },
          );
          if (snapshot) changed = true;
        }
        const latest = get();
        if (latest._playSeqId !== state._playSeqId) {
          queuePolicyDirty = true;
          continue;
        }
        if (!latest.player || !latest.currentTrack) continue;
        const allowed = computeQueueRepeatAllowed({
          repeatMode: latest.repeatMode,
          smartQueueEnabled: latest.smartQueueEnabled,
          currentPlaylistId: latest.currentPlaylistId,
          playlistControllers: latest.playlistControllers,
          queuePaginationByPlaylist: latest.queuePaginationByPlaylist,
          isLocalPlaylist: latest.isLocalPlaylist,
          queue: latest.queue,
          queueHasMore: latest.queueHasMore,
        });
        if (allowed === Boolean(latest._nativeQueueRepeatAllowed)) continue;
        const snapshot = await dispatchNative(
          commands.SET_QUEUE_LOOP_ALLOWED,
          { allowed },
        );
        if (snapshot) changed = true;
      }
      return changed;
    })();

    queuePolicyPromise = runner
      .catch(() => false)
      .finally(() => {
        queuePolicyPromise = null;
      });
    return queuePolicyPromise;
  };

  const runSmartSyncPass = async (forceRefresh) => {
    const initial = get();
    const trackId = getTrackId(initial.currentTrack);
    if (!trackId) return null;
    const normalizedTrackId = String(trackId);

    const result = await resolveSmartSuggestionsForTrack({
      trackId: normalizedTrackId,
      getState: get,
      setState: set,
      fetchSuggestedNext: fetchSuggestedNextLazy,
      forceRefresh: Boolean(forceRefresh),
    });

    const fresh = get();
    if (
      String(getTrackId(fresh.currentTrack) || "") !== normalizedTrackId
    ) {
      return result;
    }
    if (!fresh.smartQueueEnabled) return result;

    if (result?.failed) {
      if (latestNativeSmartNextTrack) {
        set({ smartNextTrack: latestNativeSmartNextTrack });
      }
      return result;
    }

    const suggestions = Array.isArray(result?.suggestions)
      ? result.suggestions
      : [];
    const best = pickBestSmartNextTrack(suggestions, {
      currentTrackId: normalizedTrackId,
      playNextQueue: fresh.playNextQueue,
      smartHistory: fresh.smartHistory,
    });
    set({
      smartSuggestionsSeedId: normalizedTrackId,
      smartSuggestions: suggestions,
      smartNextTrack: best,
    });

    const latest = get();
    const nativeId = latest._nativeSmartNextId
      ? String(latest._nativeSmartNextId)
      : null;
    const bestId = best ? String(getTrackId(best)) : null;
    if (nativeId !== bestId) {
      const nativeItem = best ? toNativeTrack(best) : null;
      if (best && !nativeItem) return result;
      await dispatchNative(commands.SET_SMART_NEXT, {
        track: nativeItem,
        forTrackId: normalizedTrackId,
      });
    }
    return result;
  };

  const requestSmartSync = (forceRefresh = false) => {
    if (smartSyncRunning) {
      smartSyncQueued = true;
      if (forceRefresh) pendingForceSmartSync = true;
      return smartSyncPromise || Promise.resolve(null);
    }

    smartSyncRunning = true;
    smartSyncQueued = false;
    let nextForce = Boolean(forceRefresh);
    let promise;
    const runner = async () => {
      let result = null;
      do {
        smartSyncQueued = false;
        const state = get();
        if (!state.smartQueueEnabled || !getTrackId(state.currentTrack)) {
          smartSyncQueued = false;
          pendingForceSmartSync = false;
          break;
        }
        const force = nextForce || pendingForceSmartSync;
        nextForce = false;
        pendingForceSmartSync = false;
        result = await runSmartSyncPass(force);
      } while (smartSyncQueued);
      return result;
    };

    promise = runner()
      .catch((error) => {
        console.error("Smart queue sync error:", error);
        return null;
      })
      .finally(() => {
        if (smartSyncPromise === promise) {
          smartSyncRunning = false;
          smartSyncPromise = null;
        }
      });
    smartSyncPromise = promise;
    return promise;
  };

  const hasNewAppendableTracks = (tracks, queue) => {
    const existingIds = new Set(
      (queue || [])
        .map((track) => getTrackId(track))
        .filter(Boolean)
        .map(String),
    );
    return (tracks || []).some((track) => {
      const id = getTrackId(track);
      if (!id) return false;
      const key = String(id);
      if (existingIds.has(key)) return false;
      return Boolean(toNativeTrack(track));
    });
  };

  const appendResolvedTracksInternal = async (tracks, options = {}) => {
    const current = get();
    if (
      options.playlistId &&
      current.currentPlaylistId !== options.playlistId
    ) {
      return false;
    }
    if (!Array.isArray(tracks) || tracks.length === 0) return false;

    const existingIds = new Set(
      (current.queue || [])
        .map((track) => getTrackId(track))
        .filter(Boolean)
        .map(String),
    );
    const uniqueTracks = [];
    const nativeItems = [];
    for (const track of tracks) {
      const id = getTrackId(track);
      if (!id) continue;
      const key = String(id);
      if (existingIds.has(key)) continue;
      const item = toNativeTrack(track);
      if (!item) continue;
      existingIds.add(key);
      uniqueTracks.push(track);
      nativeItems.push(item);
    }
    if (nativeItems.length === 0) return false;

    rememberTracks(uniqueTracks);
    const playSeq = current._playSeqId;
    const targetPlaylistId = options.playlistId || current.currentPlaylistId || null;
    const snapshot = await dispatchNative(
      commands.APPEND_QUEUE,
      { items: nativeItems },
      { suppressTimelineSync: true },
    );
    if (!snapshot) return false;
    const afterAppend = get();
    if (afterAppend._playSeqId === playSeq) {
      set((state) => {
        const queuedIds = new Set(
          (state.queue || [])
            .map((track) => getTrackId(track))
            .filter(Boolean)
            .map(String),
        );
        const pendingTracks = uniqueTracks.filter((track) => {
          const id = getTrackId(track);
          const key = id ? String(id) : "";
          if (!key || queuedIds.has(key)) return false;
          queuedIds.add(key);
          return true;
        });
        if (pendingTracks.length === 0) {
          return { _nativeTimelineLoaded: true };
        }
        return {
          queue: [...(state.queue || []), ...pendingTracks],
          _nativeTimelineLoaded: true,
        };
      });
    }
    const playlistId = targetPlaylistId || get().currentPlaylistId;
    if (
      get()._nativeQueueBoundaryState !== "fetching" &&
      (!playlistId || !hasPendingQueueAppend(playlistId))
    ) {
      await syncQueuePolicy();
    }
    return true;
  };

  const buildReplacePatch = (state, updatedTrack, customUpdate) => {
    if (typeof customUpdate === "function") return customUpdate(state);
    const id = getTrackId(updatedTrack);
    if (!id) return null;
    const key = String(id);
    const patch = {};
    const replaceList = (list) => {
      if (!Array.isArray(list)) return null;
      let changed = false;
      const next = list.map((track) => {
        if (String(getTrackId(track)) !== key) return track;
        changed = true;
        return { ...track, ...updatedTrack };
      });
      return changed ? next : null;
    };
    const queue = replaceList(state.queue);
    if (queue) patch.queue = queue;
    const playNextQueue = replaceList(state.playNextQueue);
    if (playNextQueue) patch.playNextQueue = playNextQueue;
    const smartHistory = replaceList(state.smartHistory);
    if (smartHistory) patch.smartHistory = smartHistory;
    if (state.smartNextTrack && String(getTrackId(state.smartNextTrack)) === key) {
      patch.smartNextTrack = { ...state.smartNextTrack, ...updatedTrack };
    }
    if (state.currentTrack && String(getTrackId(state.currentTrack)) === key) {
      patch.currentTrack = { ...state.currentTrack, ...updatedTrack };
    }
    return Object.keys(patch).length > 0 ? patch : null;
  };

  const replaceQueueTrackInternal = async (updatedTrack, options = {}) => {
    const id = getTrackId(updatedTrack);
    if (!id) return false;
    const key = String(id);
    const beforeState = get();
    const previousTrack = buildExistingTrackMap(beforeState).get(key) || null;
    const pending = optimisticTrackUpdates.get(key) || null;
    const optimisticFields = { ...(pending?.fields || {}) };
    for (const field of Object.keys(updatedTrack)) {
      if (
        !previousTrack ||
        previousTrack[field] !== updatedTrack[field]
      ) {
        optimisticFields[field] = updatedTrack[field];
      }
    }
    rememberTracks([updatedTrack]);
    set((state) => {
      const patch =
        typeof options.updateState === "function"
          ? options.updateState(state)
          : buildReplacePatch(state, updatedTrack);
      return patch || state;
    });

    const item = toNativeTrack(updatedTrack);
    if (item) {
      optimisticTrackUpdates.delete(key);
      optimisticTrackUpdates.set(key, {
        fields: optimisticFields,
        expectedItem: item,
      });
      while (optimisticTrackUpdates.size > 500) {
        const oldest = optimisticTrackUpdates.keys().next().value;
        if (oldest === undefined) break;
        optimisticTrackUpdates.delete(oldest);
      }
    }
    if (options.replaceNative === false) return true;
    if (!item) return false;
    const snapshot = await dispatchNative(commands.REPLACE_ITEM, {
      id: String(id),
      item,
    });
    return Boolean(snapshot);
  };

  const dispatchAdvance = async (action) => {
    const before = get();
    const snapshot = await dispatchNative(action, {});
    if (!snapshot) return null;
    const after = get();
    if (
      before.hasEnded &&
      after.playWhenReady &&
      !after.hasEnded &&
      !after.isPlaying
    ) {
      await dispatchNative(commands.PLAY, {});
    }
    return snapshot;
  };

  const continueQueueBoundary = async () => {
    const initial = get();
    if (!initial.player && !initial.currentTrack) return false;
    const anchorId =
      initial.currentTrackId != null
        ? String(initial.currentTrackId)
        : initial.currentTrack
          ? String(getTrackId(initial.currentTrack))
          : null;
    if (!anchorId) return false;

    const playlistId = initial.currentPlaylistId ?? null;
    const playSeq = initial._playSeqId;
    const isStale = () => {
      const state = get();
      const stateTrackId =
        state.currentTrackId != null
          ? String(state.currentTrackId)
          : state.currentTrack
            ? String(getTrackId(state.currentTrack))
            : null;
      return (
        state._playSeqId !== playSeq ||
        (state.currentPlaylistId ?? null) !== playlistId ||
        stateTrackId !== anchorId
      );
    };

    const controller = playlistId
      ? initial.playlistControllers?.[playlistId]
      : null;
    const persistentEntry = playlistId
      ? initial.queuePaginationByPlaylist?.[playlistId]
      : null;
    const controllerHasNextPage =
      Boolean(controller?.getHasNextPage?.()) &&
      (persistentEntry?.hasMore !== false ||
        controller?.chunkedLocalPages === true);
    let fetchError = null;
    if (controllerHasNextPage) {
      try {
        await fetchNextPageOnce(controller);
        clearPrefetchRetry(controller);
      } catch (error) {
        fetchError = error;
        console.error("Pagination error:", error);
      }
    }
    if (playlistId) await waitForPendingQueueAppends(playlistId);
    if (isStale()) return false;

    let fresh = get();
    if (
      fresh.currentTrackIndex >= 0 &&
      fresh.currentTrackIndex + 1 < fresh.queue.length
    ) {
      await dispatchAdvance(commands.NEXT);
      return true;
    }
    if ((fresh.playNextQueue?.length || 0) > 0) {
      await dispatchAdvance(commands.NEXT);
      return true;
    }

    if (controllerHasNextPage && controller?.getHasNextPage?.()) {
      if (fetchError) {
        prefetchNextPageIfNeeded(
          fresh,
          fresh.currentTrackIndex,
          prefetchHelpers(),
        );
      }
      return false;
    }

    if (fresh.isLocalPlaylist && fresh.currentPlaylistId) {
      let downloadedSongs = [];
      try {
        downloadedSongs = await fetchAppendedLocalTracks(
          fresh.currentPlaylistId,
        );
      } catch (error) {
        console.error("Local playlist append error:", error);
      }
      if (isStale()) return false;

      const beforeAppend = get();
      const queuedIds = new Set(
        beforeAppend.queue.map(getTrackId).filter(Boolean).map(String),
      );
      const tracksToAppend = [];
      for (const track of downloadedSongs || []) {
        const id = getTrackId(track);
        if (!id || !track?.url) continue;
        const key = String(id);
        if (queuedIds.has(key)) continue;
        queuedIds.add(key);
        tracksToAppend.push(track);
      }

      if (tracksToAppend.length > 0) {
        await appendResolvedTracksInternal(tracksToAppend, {
          playlistId: fresh.currentPlaylistId,
        });
        if (isStale()) return false;
        const afterAppend = get();
        if (
          afterAppend.currentTrackIndex >= 0 &&
          afterAppend.currentTrackIndex + 1 < afterAppend.queue.length
        ) {
          await dispatchAdvance(commands.NEXT);
          return true;
        }
      }

      fresh = get();
      if (isStale()) return false;
      const actualId = String(fresh.currentPlaylistId).replace(/^local-/, "");
      const downloading =
        useDownloadStatus?.getState?.().downloadingPlaylists?.[actualId];
      if (Array.isArray(downloading) && downloading.length > 0) {
        set({ isWaitingForDownload: true });
        return false;
      }
    }

    fresh = get();
    if (isStale()) return false;
    if (fresh.isWaitingForDownload) {
      set({ isWaitingForDownload: false });
    }

    if (fresh.queueHasMore) {
      const snapshot = await dispatchAdvance(commands.NEXT);
      return Boolean(snapshot);
    }

    if (fresh.queue.length > 0 && fresh.repeatMode === "queue") {
      if (fresh.smartQueueEnabled || !fresh._nativeQueueRepeatAllowed) {
        await get().playByIndex(0);
        return true;
      }
      const snapshot = await dispatchAdvance(commands.NEXT);
      return Boolean(snapshot);
    }
    return false;
  };

  const handleNativeEnded = async (key, trackId) => {
    try {
      let state = get();
      if (
        !state.hasEnded ||
        !state.playWhenReady ||
        String(getTrackId(state.currentTrack) || "") !== String(trackId)
      ) {
        return;
      }

      if (state.smartQueueEnabled) {
        await requestSmartSync(false);
        state = get();
        if (endedHandledKey !== key) return;
        if (
          !state.hasEnded ||
          !state.playWhenReady ||
          String(getTrackId(state.currentTrack) || "") !== String(trackId)
        ) {
          return;
        }
        if (state.smartQueueEnabled && state._nativeSmartNextId) {
          await dispatchAdvance(commands.NEXT);
          return;
        }
      }

      state = get();
      if (endedHandledKey !== key) return;
      if (
        !state.hasEnded ||
        !state.playWhenReady ||
        String(getTrackId(state.currentTrack) || "") !== String(trackId)
      ) {
        return;
      }
      await continueQueueBoundary();
    } catch (error) {
      console.error("Native queue end handling failed:", error);
    }
  };

  const reportQueueContinuation = async (requestId, payload) =>
    dispatchNative(commands.REPORT_QUEUE_CONTINUATION, {
      requestId,
      ...payload,
    });

  const handleNativeQueueContinuation = async (
    requestId,
    key,
    anchorId,
  ) => {
    const initial = get();
    const playlistId = initial.currentPlaylistId ?? null;
    const playSeq = initial._playSeqId;
    const normalizedRequestId = Number(requestId);
    const isStale = () => {
      const state = get();
      const stateTrackId =
        state.currentTrackId != null
          ? String(state.currentTrackId)
          : state.currentTrack
            ? String(getTrackId(state.currentTrack))
            : null;
      return (
        state._playSeqId !== playSeq ||
        (state.currentPlaylistId ?? null) !== playlistId ||
        stateTrackId !== String(anchorId) ||
        Number(state._nativeQueueBoundaryRequestId) !==
          normalizedRequestId ||
        state._nativeQueueBoundaryState !== "fetching"
      );
    };
    const isSameBoundaryContext = () => {
      const state = get();
      return (
        state._playSeqId === playSeq &&
        (state.currentPlaylistId ?? null) === playlistId &&
        Number(state._nativeQueueBoundaryRequestId) ===
          normalizedRequestId
      );
    };
    const applyReportedContinuation = (hasMore, updatedDescriptor) => {
      if (!isSameBoundaryContext()) return false;
      set((current) => ({
        queueHasMore: hasMore,
        queuePagination: updatedDescriptor,
        queuePaginationByPlaylist: playlistId
          ? {
              ...(current.queuePaginationByPlaylist || {}),
              [playlistId]: {
                descriptor: updatedDescriptor,
                hasMore,
              },
            }
          : current.queuePaginationByPlaylist,
      }));
      return true;
    };

    try {
      if (initial.smartQueueEnabled) {
        await requestSmartSync(false);
        if (isStale()) return;
        const afterSmart = get();
        if (afterSmart._nativeSmartNextId) {
          const reported = await reportQueueContinuation(requestId, {
            success: true,
            queueHasMore: Boolean(afterSmart.queueHasMore),
            queuePagination: afterSmart.queuePagination ?? null,
          });
          if (reported && isSameBoundaryContext()) await syncQueuePolicy();
          return;
        }
      }

      const state = get();
      if (isStale()) return;
      const entry = playlistId
        ? state.queuePaginationByPlaylist?.[playlistId]
        : null;
      const controller = playlistId
        ? state.playlistControllers?.[playlistId]
        : null;
      const descriptor =
        controller?.chunkedLocalPages === true && controller.getHasNextPage?.()
          ? null
          : entry?.descriptor ??
            state.queuePagination ??
            controller?.pagination ??
            null;

      if (descriptor) {
        const result = await fetchQueuePaginationPage(descriptor);
        if (isStale()) return;
        const tracks = Array.isArray(result?.tracks) ? result.tracks : [];
        const hasMore = Boolean(result?.hasMore);
        const hasNewTracks = hasNewAppendableTracks(tracks, get().queue);
        let appended = false;
        if (tracks.length > 0) {
          appended = await appendResolvedTracksInternal(tracks, {
            playlistId: playlistId || undefined,
          });
          if (isStale()) return;
          if (!appended && (hasMore || hasNewTracks)) {
            throw new Error("Queue continuation returned no new tracks");
          }
        } else if (hasMore) {
          throw new Error("Queue continuation returned an empty page");
        }
        const updatedDescriptor = withNextPaginationCursor(descriptor, {
          nextPageParam:
            result?.nextPageParam !== undefined
              ? result.nextPageParam
              : null,
        });
        const reported = await reportQueueContinuation(requestId, {
          success: true,
          queueHasMore: hasMore,
          queuePagination: updatedDescriptor,
        });
        if (!reported) return;
        if (applyReportedContinuation(hasMore, updatedDescriptor)) {
          await syncQueuePolicy();
        }
        return;
      }

      if (controller?.getHasNextPage?.()) {
        const beforeCount = (get().queue || []).length;
        await fetchNextPageOnce(controller);
        clearPrefetchRetry(controller);
        if (playlistId) await waitForPendingQueueAppends(playlistId);
        if (isStale()) return;
        if (
          playlistId &&
          get().playlistControllers?.[playlistId] !== controller
        ) {
          return;
        }
        const fresh = get();
        if (
          (fresh.queue || []).length <= beforeCount &&
          controller?.getHasNextPage?.()
        ) {
          throw new Error("Queue continuation did not append tracks");
        }
        const updatedDescriptor =
          controller?.pagination ?? fresh.queuePagination ?? null;
        const hasMore = Boolean(controller?.getHasNextPage?.());
        const reported = await reportQueueContinuation(requestId, {
          success: true,
          queueHasMore: hasMore,
          queuePagination: updatedDescriptor,
        });
        if (!reported) return;
        if (applyReportedContinuation(hasMore, updatedDescriptor)) {
          await syncQueuePolicy();
        }
        return;
      }

      if (state.isLocalPlaylist && playlistId) {
        const localDescriptor = {
          source: "local",
          playlistId: String(playlistId).replace(/^local-/, ""),
        };
        const result = await fetchQueuePaginationPage(localDescriptor);
        if (isStale()) return;
        const tracks = Array.isArray(result?.tracks) ? result.tracks : [];
        const hasNewTracks = hasNewAppendableTracks(tracks, get().queue);
        let appended = false;
        if (tracks.length > 0) {
          appended = await appendResolvedTracksInternal(tracks, {
            playlistId,
          });
          if (isStale()) return;
          if (!appended && hasNewTracks) {
            throw new Error("Queue continuation returned no new local tracks");
          }
        }
        const updatedDescriptor = {
          ...localDescriptor,
          nextPageParam: null,
        };
        const reported = await reportQueueContinuation(requestId, {
          success: true,
          queueHasMore: false,
          queuePagination: updatedDescriptor,
        });
        if (!reported) return;
        if (applyReportedContinuation(false, updatedDescriptor)) {
          await syncQueuePolicy();
        }
        return;
      }

      throw new Error("No queue pagination source available");
    } catch (error) {
      if (isStale()) return;
      console.error("Queue continuation fetch failed:", error);
      await reportQueueContinuation(requestId, {
        success: false,
        error: String(error?.message || error || "Failed to load more songs"),
      });
    }
  };

  const mergeResolvedQueueIntoState = (resolvedTracks) => {
    rememberTracks(resolvedTracks);
    set((state) => {
      const previousQueue = state.queue || [];
      const queue = resolvedTracks.map((resolved, index) => {
        const existing = previousQueue[index];
        if (
          existing &&
          String(getTrackId(existing)) === String(getTrackId(resolved))
        ) {
          return copyLyricsFields(existing, { ...existing, ...resolved });
        }
        return resolved;
      });
      const patch = { queue };
      if (
        state.currentTrack &&
        !state.isPlayingFromPlayNext &&
        state.currentTrackIndex >= 0 &&
        queue[state.currentTrackIndex] &&
        String(getTrackId(queue[state.currentTrackIndex])) ===
          String(getTrackId(state.currentTrack))
      ) {
        patch.currentTrack = copyLyricsFields(
          state.currentTrack,
          { ...state.currentTrack, ...queue[state.currentTrackIndex] },
        );
      }
      return patch;
    });
  };

  const recreateQueue = async ({
    playlistId,
    trackId,
    resolvedTracks,
    isLocal,
    isRandomPlaylist,
    randomSeed,
    paginationDescriptor = null,
    paginationHasMore = null,
    search = null,
    smartQueueEnabled = null,
    repeatMode = null,
  }) => {
    const playableTracks = [];
    const nativeItems = [];
    for (const track of resolvedTracks) {
      const item = toNativeTrack(track);
      if (!item) continue;
      nativeItems.push(item);
      playableTracks.push(track);
    }
    if (nativeItems.length === 0) return false;

    let initialIndex = 0;
    if (trackId != null) {
      const target = String(trackId);
      initialIndex = playableTracks.findIndex(
        (track) => String(getTrackId(track)) === target,
      );
      if (initialIndex < 0) return false;
    }
    initialIndex = Math.max(
      0,
      Math.min(initialIndex, playableTracks.length - 1),
    );

    resetTransientSmartQueueState();
    rememberTracks(playableTracks);
    set((state) => ({ _playSeqId: state._playSeqId + 1 }));

    const state = get();
    const effectiveRepeatMode =
      repeatMode === "off" || repeatMode === "one" || repeatMode === "queue"
        ? repeatMode
        : state.repeatMode || "queue";
    const samePlaylist = state.currentPlaylistId === playlistId;
    const paginationEntry = playlistId
      ? state.queuePaginationByPlaylist?.[playlistId]
      : null;
    const controller = playlistId
      ? state.playlistControllers?.[playlistId]
      : null;
    const chunkedLocalController =
      controller?.chunkedLocalPages === true &&
      typeof controller.getHasNextPage === "function"
        ? controller
        : null;
    const descriptor =
      paginationDescriptor ??
      paginationEntry?.descriptor ??
      controller?.pagination ??
      (samePlaylist ? state.queuePagination : null) ??
      null;
    const desiredHasMore = chunkedLocalController
      ? Boolean(chunkedLocalController.getHasNextPage())
      : paginationHasMore !== null && paginationHasMore !== undefined
        ? Boolean(paginationHasMore)
        : paginationEntry
          ? Boolean(paginationEntry.hasMore)
          : controller && typeof controller.getHasNextPage === "function"
            ? Boolean(controller.getHasNextPage())
            : samePlaylist
              ? Boolean(state.queueHasMore)
              : false;
    const effectiveSmartQueueEnabled =
      typeof smartQueueEnabled === "boolean"
        ? smartQueueEnabled
        : Boolean(state.smartQueueEnabled);
    const allowed = computeQueueRepeatAllowed({
      repeatMode: effectiveRepeatMode,
      smartQueueEnabled: effectiveSmartQueueEnabled,
      currentPlaylistId: playlistId,
      playlistControllers: state.playlistControllers,
      queuePaginationByPlaylist: state.queuePaginationByPlaylist,
      isLocalPlaylist: isLocal,
      queue: playableTracks,
      queueHasMore: desiredHasMore,
    });

    useProgress.setState({
      position: 0,
      duration: Number(playableTracks[initialIndex]?.duration) || 0,
      progress: 0,
    });

    const snapshot = await dispatchNative(
      commands.SET_QUEUE,
      {
        items: nativeItems,
        startIndex: initialIndex,
        playWhenReady: true,
        repeatMode: effectiveRepeatMode,
        queueRepeatAllowed: allowed,
        smartQueueEnabled: effectiveSmartQueueEnabled,
        queueHasMore: desiredHasMore,
        queuePagination: descriptor,
        meta: {
          playlistId,
          isRandomPlaylist: Boolean(isRandomPlaylist),
          randomSeed: randomSeed ?? null,
          isLocalPlaylist: Boolean(isLocal),
        },
      },
      { suppressTimelineSync: true },
    );
    if (!snapshot) {
      get().resetValues();
      return false;
    }

    const currentTrack = playableTracks[initialIndex];
    set((currentState) => ({
      queue: playableTracks,
      playNextQueue: [],
      smartHistory: [],
      currentTrack,
      currentTrackId: currentTrack ? String(getTrackId(currentTrack)) : null,
      currentTrackIndex: initialIndex,
      currentPlaylistId: playlistId,
      isRandomPlaylist: Boolean(isRandomPlaylist),
      randomSeed: randomSeed ?? null,
      isLocalPlaylist: Boolean(isLocal),
      currentOverrideKind: null,
      isPlayingFromPlayNext: false,
      queueHasMore: desiredHasMore,
      queuePagination: descriptor,
      smartQueueEnabled: effectiveSmartQueueEnabled,
      repeatMode: effectiveRepeatMode,
      _nativeTimelineLoaded: true,
      queuePaginationByPlaylist:
        playlistId && (descriptor || paginationEntry)
          ? {
              ...(currentState.queuePaginationByPlaylist || {}),
              [playlistId]: {
                descriptor,
                hasMore: desiredHasMore,
              },
            }
          : currentState.queuePaginationByPlaylist,
    }));
    const latest = get();
    if (latest.currentTrack) {
      prefetchNextPageIfNeeded(
        latest,
        latest.currentTrackIndex,
        prefetchHelpers(),
      );
    }
    persistCurrentPlaybackSession();
    return true;
  };

  const actions = {
    player: null,
    playbackListener: null,
    trackChangedListener: null,
    isActiveForLockScreen: false,
    queue: [],
    playNextQueue: [],
    isPlayingFromPlayNext: false,
    _isPlayNextNativePlayer: false,
    smartQueueEnabled: initialStoredSmartPreference,
    smartNextTrack: null,
    smartSuggestions: [],
    smartSuggestionsSeedId: null,
    smartHistory: [],
    _explicitSkipToIndex: null,
    currentOverrideKind: null,
    currentPlaylistId: null,
    isRandomPlaylist: false,
    randomSeed: null,
    isLocalPlaylist: false,
    currentTrackId: null,
    currentTrack: null,
    currentTrackIndex: -1,
    isPlaying: false,
    playWhenReady: false,
    isBuffering: false,
    isLoaded: false,
    isStopped: true,
    isWaitingForDownload: false,
    repeatMode: "queue",
    timer: null,
    hasEnded: false,
    error: null,
    _playSeqId: 0,
    _buildSeqId: 0,
    _nativeConnected: false,
    _nativeRevision: null,
    _nativeUpdatedAtMs: null,
    _nativeSmartNextId: null,
    _nativeQueueRepeatAllowed: false,
    _nativeQueueHasMore: false,
    _nativeQueuePaginationSig: "null",
    _nativeQueueBoundaryState: "idle",
    _nativeQueueBoundaryRequestId: 0,
    _nativeQueueBoundaryAttempt: 0,
    _nativeQueueBoundaryMaxAttempts: 5,
    _nativeQueueBoundaryError: null,
    _nativeTimelineFingerprint: null,
    _nativeTimelineLoaded: false,
    queuePagination: null,
    queueHasMore: false,
    queuePaginationByPlaylist: {},
    queueBoundaryState: "idle",
    queueBoundaryRequestId: 0,
    queueBoundaryAttempt: 0,
    queueBoundaryMaxAttempts: 5,
    queueBoundaryError: null,
    playbackRate: 1.0,
    playlistControllers: {},

    setPlaylistController: (id, controller) => {
      if (!id) return;
      if (get().playlistControllers[id] !== controller) {
        set((state) => ({
          playlistControllers: {
            ...state.playlistControllers,
            [id]: controller,
          },
        }));
      }
      if (controller?.pagination) {
        const controllerHasMore = Boolean(controller.getHasNextPage?.());
        const entry = get().queuePaginationByPlaylist?.[id];
        const sameDescriptor =
          stableDescriptorSignature(entry?.descriptor ?? null) ===
          stableDescriptorSignature(controller.pagination);
        if (
          !entry ||
          !sameDescriptor ||
          Boolean(entry.hasMore) !== controllerHasMore
        ) {
          set((state) => {
            const nextMap = {
              ...(state.queuePaginationByPlaylist || {}),
              [id]: {
                descriptor: controller.pagination,
                hasMore: controllerHasMore,
              },
            };
            const patch = { queuePaginationByPlaylist: nextMap };
            if (state.currentPlaylistId === id) {
              patch.queuePagination = controller.pagination;
              patch.queueHasMore = controllerHasMore;
            }
            return patch;
          });
        }
      }
      if (get().player && get().currentPlaylistId === id) {
        void syncQueuePolicy();
      }
      persistCurrentPlaybackSession();
    },

    setQueuePagination: (playlistId, descriptor = null, hasMore = false) => {
      if (!playlistId) return;
      const normalizedDescriptor = descriptor ?? null;
      const nextHasMore = Boolean(hasMore);
      const signature = stableDescriptorSignature(normalizedDescriptor);
      const state = get();
      const existingEntry =
        state.queuePaginationByPlaylist?.[playlistId] || null;
      if (
        existingEntry &&
        stableDescriptorSignature(existingEntry.descriptor ?? null) ===
          signature &&
        Boolean(existingEntry.hasMore) === nextHasMore &&
        (state.currentPlaylistId !== playlistId ||
          (Boolean(state.queueHasMore) === nextHasMore &&
            stableDescriptorSignature(state.queuePagination ?? null) ===
              signature))
      ) {
        return;
      }
      set((current) => {
        const map = {
          ...(current.queuePaginationByPlaylist || {}),
          [playlistId]: {
            descriptor: normalizedDescriptor,
            hasMore: nextHasMore,
          },
        };
        const patch = { queuePaginationByPlaylist: map };
        if (current.currentPlaylistId === playlistId) {
          patch.queuePagination = normalizedDescriptor;
          patch.queueHasMore = nextHasMore;
        }
        return patch;
      });
      if (state.player && state.currentPlaylistId === playlistId) {
        void syncQueuePolicy();
      }
      persistCurrentPlaybackSession();
    },

    unregisterPlaylistController: (id) => {
      if (!id) return;
      const current = get().playlistControllers;
      if (!current[id]) return;
      const rest = { ...current };
      delete rest[id];
      set({ playlistControllers: rest });
      const entry = get().queuePaginationByPlaylist?.[id] || null;
      if (get().currentPlaylistId === id && !entry?.descriptor) {
        set({
          queueHasMore: false,
          queuePagination: null,
          queuePaginationByPlaylist: {
            ...(get().queuePaginationByPlaylist || {}),
            [id]: {
              descriptor: null,
              hasMore: false,
            },
          },
        });
      }
      if (get().player && get().currentPlaylistId === id) {
        void syncQueuePolicy();
      }
      persistCurrentPlaybackSession();
    },

    syncLoopMode: (id) => {
      const state = get();
      if (state.player && (!id || id === state.currentPlaylistId)) {
        return syncQueuePolicy();
      }
      return Promise.resolve(false);
    },

    getEffectiveLoopMode: () => getEffectiveLoopMode(get()),

    activateLockScreen: (track) => {
      if (!track && !get().currentTrack) return;
      if (!get().isActiveForLockScreen) {
        set({ isActiveForLockScreen: true });
      }
    },

    onTrackTransition: () => "committed",

    peekNext: () => peekNextTrack(get()),

    playPlayNextTrack: async (track) => {
      if (!track) return false;
      const result = await get().addToPlayNext(track);
      return Boolean(result?.added);
    },

    refreshSmartSuggestions: async ({ force = false } = {}) => {
      const state = get();
      const trackId = getTrackId(state.currentTrack);
      if (!trackId) {
        set({
          smartSuggestionsSeedId: null,
          smartSuggestions: [],
          smartNextTrack: null,
        });
        return { suggestions: [], nextTrack: null, failed: false };
      }
      if (state.smartQueueEnabled) {
        return requestSmartSync(force);
      }

      const normalizedTrackId = String(trackId);
      const result = await resolveSmartSuggestionsForTrack({
        trackId: normalizedTrackId,
        getState: get,
        setState: set,
        fetchSuggestedNext: fetchSuggestedNextLazy,
        forceRefresh: Boolean(force),
      });
      const fresh = get();
      if (
        String(getTrackId(fresh.currentTrack) || "") !== normalizedTrackId
      ) {
        return result;
      }
      const suggestions = Array.isArray(result?.suggestions)
        ? result.suggestions
        : [];
      const best =
        result?.failed && latestNativeSmartNextTrack
          ? latestNativeSmartNextTrack
          : pickBestSmartNextTrack(suggestions, {
              currentTrackId: normalizedTrackId,
              playNextQueue: fresh.playNextQueue,
              smartHistory: fresh.smartHistory,
            });
      set({
        smartSuggestionsSeedId: normalizedTrackId,
        smartSuggestions: suggestions,
        smartNextTrack: best,
      });
      return result;
    },

    addToPlayNext: async (track) => {
      const rawId = getTrackId(track);
      if (!track || !rawId) return { added: false, startedPlayback: false };
      const rawKey = String(rawId);
      const existingQueue = get().playNextQueue || [];
      if (
        existingQueue.some((item) => String(getTrackId(item)) === rawKey) ||
        pendingPlayNextAdds.has(rawKey)
      ) {
        return { added: false, startedPlayback: false };
      }

      pendingPlayNextAdds.add(rawKey);
      try {
        const normalizedTracks = await normalizeTracks([track]);
        const normalizedTrack = normalizedTracks?.[0];
        const normalizedId = getTrackId(normalizedTrack);
        const nativeItem = toNativeTrack(normalizedTrack);
        if (!normalizedTrack || !normalizedId || !nativeItem) {
          return { added: false, startedPlayback: false };
        }

        const fresh = get();
        const freshQueue = fresh.playNextQueue || [];
        if (
          freshQueue.some(
            (item) => String(getTrackId(item)) === String(normalizedId),
          )
        ) {
          return { added: false, startedPlayback: false };
        }

        const hasActive =
          !fresh.isStopped &&
          !(fresh.hasEnded && !fresh.isPlaying) &&
          Boolean(
            fresh.isPlaying ||
              (fresh.player &&
                (fresh.currentTrack ||
                  fresh.currentTrackId ||
                  fresh.currentTrackIndex >= 0)),
          );

        rememberTracks([normalizedTrack]);
        const snapshot = await dispatchNative(
          commands.ADD_PLAY_NEXT,
          { track: nativeItem },
          { suppressTimelineSync: true },
        );
        if (!snapshot) {
          return { added: false, startedPlayback: false };
        }
        if (hasActive) {
          set((state) => {
            const currentList = state.playNextQueue || [];
            if (
              currentList.some(
                (item) =>
                  String(getTrackId(item)) === String(normalizedId),
              )
            ) {
              return { _nativeTimelineLoaded: true };
            }
            return {
              playNextQueue: [...currentList, normalizedTrack],
              _nativeTimelineLoaded: true,
            };
          });
        } else {
          set({ _nativeTimelineLoaded: true });
        }

        if (get().smartQueueEnabled) {
          void requestSmartSync(false);
        }
        const now = get();
        const startedPlayback =
          !hasActive &&
          String(now.currentTrackId || "") === String(normalizedId);
        return {
          added: true,
          startedPlayback,
          track: normalizedTrack,
        };
      } catch (error) {
        console.error("addToPlayNext error:", error);
        return { added: false, startedPlayback: false };
      } finally {
        pendingPlayNextAdds.delete(rawKey);
      }
    },

    removeFromPlayNext: (trackId) => {
      const id = trackId ? String(trackId) : "";
      if (!id) return false;
      const current = get();
      const existing = current.playNextQueue || [];
      if (!existing.some((track) => String(getTrackId(track)) === id)) {
        return false;
      }

      set((state) => {
        const playNextQueue = (state.playNextQueue || []).filter(
          (track) => String(getTrackId(track)) !== id,
        );
        const activeId = getTrackId(state.currentTrack);
        const patch = { playNextQueue };
        if (
          state.smartSuggestionsSeedId === activeId &&
          Array.isArray(state.smartSuggestions)
        ) {
          patch.smartNextTrack = pickBestSmartNextTrack(
            state.smartSuggestions,
            {
              currentTrackId: activeId,
              playNextQueue,
              smartHistory: state.smartHistory,
            },
          );
        }
        return patch;
      });

      void (async () => {
        try {
          await dispatchNative(commands.REMOVE_PLAY_NEXT, { id });
          if (get().smartQueueEnabled && getTrackId(get().currentTrack)) {
            await requestSmartSync(false);
          }
        } catch (error) {
          console.error("removeFromPlayNext error:", error);
        }
      })();
      return true;
    },

    clearPlayNextQueue: () => {
      const current = get();
      if ((current.playNextQueue || []).length === 0) return false;

      set((state) => {
        const activeId = getTrackId(state.currentTrack);
        const patch = { playNextQueue: [] };
        if (
          state.smartSuggestionsSeedId === activeId &&
          Array.isArray(state.smartSuggestions)
        ) {
          patch.smartNextTrack = pickBestSmartNextTrack(
            state.smartSuggestions,
            {
              currentTrackId: activeId,
              playNextQueue: [],
              smartHistory: state.smartHistory,
            },
          );
        }
        return patch;
      });

      void (async () => {
        try {
          await dispatchNative(commands.CLEAR_PLAY_NEXT, {});
          if (get().smartQueueEnabled && getTrackId(get().currentTrack)) {
            await requestSmartSync(false);
          }
        } catch (error) {
          console.error("clearPlayNextQueue error:", error);
        }
      })();
      return true;
    },

    toggleSmartQueue: () => {
      const nextValue = !get().smartQueueEnabled;
      writeSmartPreference(nextValue);
      set({
        smartQueueEnabled: nextValue,
        ...(!nextValue ? { smartHistory: [] } : {}),
      });
      persistCurrentPlaybackSession();

      void (async () => {
        try {
          await dispatchNative(commands.SET_SMART_QUEUE_ENABLED, {
            enabled: nextValue,
          });
          if (get().smartQueueEnabled !== nextValue) {
            // Native state is authoritative if it responded with another value.
          }
          await syncQueuePolicy();
          if (nextValue && getTrackId(get().currentTrack)) {
            await requestSmartSync(false);
          }
        } catch (error) {
          console.error("toggleSmartQueue error:", error);
        }
      })();
      return nextValue;
    },

    updateWidget: (track, isPlaying, options) => {
      try {
        if (typeof require !== "function") return;
        const currentTrack =
          track !== undefined ? track : get().currentTrack;
        const currentPlaying =
          isPlaying !== undefined ? isPlaying : get().isPlaying;
        const { updateMusicWidgetSnapshot } = require(
          "@services/widgetService",
        );
        updateMusicWidgetSnapshot?.(currentTrack, currentPlaying, options);
      } catch (error) {
        console.log("Error updating widget:", error);
      }
    },

    playByTrackId: (trackId) => {
      if (trackId == null) return false;
      const target = String(trackId);
      const index = get().queue.findIndex(
        (track) => String(getTrackId(track)) === target,
      );
      if (index === -1) return false;
      void get().playByIndex(index);
      return true;
    },

    playPause: async () => {
      const state = get();
      if (!state.player) return false;
      const previousPlaying = state.isPlaying;
      const shouldPlay = !previousPlaying;
      set({ isPlaying: shouldPlay });
      get().updateWidget(state.currentTrack, shouldPlay);
      const snapshot = await dispatchNative(
        shouldPlay ? commands.PLAY : commands.PAUSE,
        {},
      );
      if (!snapshot) {
        set({ isPlaying: previousPlaying });
        get().updateWidget(state.currentTrack, previousPlaying);
        return false;
      }
      return true;
    },

    playByIndex: async (index) => {
      if (typeof index !== "number" || !Number.isFinite(index)) {
        return false;
      }
      const targetIndex = Math.trunc(index);
      const state = get();
      if (targetIndex < 0 || targetIndex >= state.queue.length) return false;
      const track = state.queue[targetIndex];
      if (!track) return false;
      const item = toNativeTrack(track);
      if (!item) return false;

      if (
        state.player &&
        targetIndex === state.currentTrackIndex &&
        !state.isPlayingFromPlayNext &&
        state.currentOverrideKind == null &&
        !state.isStopped
      ) {
        if (state.isPlaying || state.hasEnded) {
          await dispatchNative(commands.SEEK_TO, { positionMs: 0 });
        }
        const snapshot = await dispatchNative(commands.PLAY, {});
        return Boolean(snapshot);
      }

      const buildSeqId = (state._buildSeqId ?? 0) + 1;
      set({
        _buildSeqId: buildSeqId,
        _playSeqId: state._playSeqId + 1,
      });
      useProgress.setState({
        position: 0,
        duration: Number(track.duration) || 0,
        progress: 0,
      });
      rememberTracks([track]);
      const snapshot = await dispatchNative(commands.PLAY_INDEX, {
        index: targetIndex,
      });
      return Boolean(snapshot);
    },

    next: async () => {
      const state = get();
      if (!state.player) return false;

      if (state.repeatMode === "one") {
        const snapshot = await dispatchAdvance(commands.NEXT);
        return Boolean(snapshot);
      }

      if ((state.playNextQueue?.length || 0) > 0) {
        const snapshot = await dispatchAdvance(commands.NEXT);
        return Boolean(snapshot);
      }

      if (state.smartQueueEnabled) {
        const trackId = getTrackId(state.currentTrack);
        if (!trackId) return false;
        await requestSmartSync(false);
        const fresh = get();
        if (
          String(getTrackId(fresh.currentTrack) || "") !== String(trackId)
        ) {
          return true;
        }
        const hasNativeNext =
          Boolean(fresh._nativeSmartNextId) ||
          Boolean(fresh.queueHasMore) ||
          (fresh.playNextQueue?.length || 0) > 0 ||
          (fresh.currentTrackIndex >= 0 &&
            fresh.currentTrackIndex + 1 < fresh.queue.length);
        if (hasNativeNext) {
          const snapshot = await dispatchAdvance(commands.NEXT);
          return Boolean(snapshot);
        }
        return continueQueueBoundary();
      }

      const hasMainNext =
        state.currentTrackIndex >= 0 &&
        state.currentTrackIndex + 1 < state.queue.length;
      if (
        (state.playNextQueue?.length || 0) > 0 ||
        hasMainNext ||
        state.queueHasMore
      ) {
        const snapshot = await dispatchAdvance(commands.NEXT);
        return Boolean(snapshot);
      }
      return continueQueueBoundary();
    },

    prev: async () => {
      const state = get();
      if (!state.player) return false;

      if (state.repeatMode === "one") {
        const snapshot = await dispatchAdvance(commands.PREVIOUS);
        return Boolean(snapshot);
      }

      if (
        !state.isPlayingFromPlayNext &&
        state.currentTrackIndex <= 0 &&
        state.repeatMode === "queue" &&
        state.queue.length > 1 &&
        !state.queueHasMore &&
        state._nativeQueueRepeatAllowed
      ) {
        return Boolean(await get().playByIndex(state.queue.length - 1));
      }

      const snapshot = await dispatchAdvance(commands.PREVIOUS);
      return Boolean(snapshot);
    },

    changePlaylistAndPlay: async (params = {}) => {
      const {
        playlistId,
        trackId,
        tracksOverride,
        isRandomPlaylist = false,
        randomSeed = null,
      } = params;
      if (!playlistId) return false;
      const isLocal = Boolean(params.isLocal || params.isLocalPlaylist);
      const randomFlag = Boolean(isRandomPlaylist);
      const normalizedSeed = randomSeed ?? null;
      const targetId = trackId != null ? String(trackId) : null;
      const rawDescriptor =
        params.queuePagination ??
        params.pagination ??
        params.paginationDescriptor ??
        params.descriptor ??
        null;
      const explicitSearch =
        params.search ?? params.filter ?? params.filterQuery ?? null;
      const paginationDescriptor =
        rawDescriptor && typeof rawDescriptor === "object"
          ? {
              ...rawDescriptor,
              ...(explicitSearch != null && rawDescriptor.search == null
                ? { search: explicitSearch }
                : {}),
            }
          : null;
      const paginationHasMore =
        params.queueHasMore !== undefined
          ? Boolean(params.queueHasMore)
          : params.hasMore !== undefined
            ? Boolean(params.hasMore)
            : null;

      const buildId = (get()._buildSeqId ?? 0) + 1;
      set({ _buildSeqId: buildId });

      const built = await buildResolvedQueue({
        playlistId,
        trackId: targetId,
        tracksOverride,
        isLocal,
        isRandomPlaylist: randomFlag,
        randomSeed: normalizedSeed,
        setPlaylistController: get().setPlaylistController,
        clearPlaylistController: get().unregisterPlaylistController,
        onAppendChunk: get().appendToQueue,
      });

      if (!built || get()._buildSeqId !== buildId) return false;
      const { resolvedTracks, initialIndex } = built;
      if (!Array.isArray(resolvedTracks) || resolvedTracks.length === 0) {
        return false;
      }

      const state = get();
      const queue = state.queue || [];
      const queueIds = queue.map((track) => String(getTrackId(track)));
      const resolvedIds = resolvedTracks.map((track) =>
        String(getTrackId(track)),
      );
      const sameIdentity =
        Boolean(state.player) &&
        state.currentPlaylistId === playlistId &&
        Boolean(state.isRandomPlaylist) === randomFlag &&
        String(state.randomSeed ?? "") === String(normalizedSeed ?? "") &&
        Boolean(state.isLocalPlaylist) === isLocal &&
        queue.length > 0;
      const exactIds =
        queueIds.length === resolvedIds.length &&
        queueIds.every((id, index) => id === resolvedIds[index]);
      const activeIndex = state.currentTrackIndex;
      const hasUrlMismatchAtOrBeforeActive =
        exactIds &&
        activeIndex >= 0 &&
        resolvedTracks.some(
          (track, index) =>
            index <= activeIndex &&
            trackUrl(track) !== trackUrl(queue[index]),
        );
      const currentPlayingSame =
        sameIdentity &&
        targetId !== null &&
        state.currentTrackId != null &&
        String(state.currentTrackId) === targetId &&
        state.isPlaying &&
        !state.isPlayingFromPlayNext &&
        !state.hasEnded;

      if (
        sameIdentity &&
        exactIds &&
        !hasUrlMismatchAtOrBeforeActive
      ) {
        if (currentPlayingSame) {
          for (
            let index = activeIndex + 1;
            index < resolvedTracks.length;
            index += 1
          ) {
            if (
              resolvedTracks[index] &&
              queue[index] &&
              trackUrl(resolvedTracks[index]) !== trackUrl(queue[index])
            ) {
              await replaceQueueTrackInternal(resolvedTracks[index], {
                replaceNative: true,
              });
            }
          }
          mergeResolvedQueueIntoState(resolvedTracks);
          return true;
        }
        const played = await get().playByIndex(initialIndex);
        return Boolean(played);
      }

      if (sameIdentity && currentPlayingSame) {
        const prefixMatches =
          activeIndex >= 0 &&
          activeIndex < queue.length &&
          resolvedTracks.length > activeIndex &&
          resolvedTracks
            .slice(0, activeIndex + 1)
            .every(
              (track, index) =>
                String(getTrackId(track)) === queueIds[index] &&
                trackUrl(track) === trackUrl(queue[index]),
            );

        if (prefixMatches) {
          const queueIsPrefix =
            resolvedTracks.length >= queue.length &&
            queue.every(
              (track, index) =>
                String(getTrackId(track)) === resolvedIds[index] &&
                (index <= activeIndex
                  ? trackUrl(track) === trackUrl(resolvedTracks[index])
                  : true),
            );

          if (queueIsPrefix) {
            for (
              let index = activeIndex + 1;
              index < queue.length;
              index += 1
            ) {
              if (
                trackUrl(resolvedTracks[index]) !== trackUrl(queue[index])
              ) {
                await replaceQueueTrackInternal(resolvedTracks[index], {
                  replaceNative: true,
                });
              }
            }
            if (get()._buildSeqId !== buildId) return false;
            const suffix = resolvedTracks.slice(queue.length);
            if (suffix.length > 0) {
              const appended = await appendResolvedTracksInternal(suffix, {
                playlistId,
              });
              if (!appended) return false;
            }
            if (get()._buildSeqId !== buildId) return false;
            mergeResolvedQueueIntoState(resolvedTracks);
            return true;
          }

          const oldTail = queue.slice(activeIndex + 1);
          const newTail = resolvedTracks.slice(activeIndex + 1);
          const prefixIds = new Set(
            queue.slice(0, activeIndex + 1).map((track) =>
              String(getTrackId(track)),
            ),
          );
          const oldTailIds = oldTail
            .map((track) => String(getTrackId(track)))
            .filter(Boolean);
          const uniqueOldTailIds = new Set(oldTailIds);
          const reservedIds = new Set([
            ...(state.playNextQueue || []).map((track) => String(getTrackId(track))),
            ...(state.smartHistory || []).map((track) => String(getTrackId(track))),
          ]);
          if (state.smartNextTrack) {
            reservedIds.add(String(getTrackId(state.smartNextTrack)));
          }
          const canRemoveTail =
            oldTailIds.length > 0 &&
            uniqueOldTailIds.size === oldTailIds.length &&
            oldTailIds.every(
              (id) => id && !prefixIds.has(id) && !reservedIds.has(id),
            );

          if (canRemoveTail) {
            const knownQueue = get().queue || [];
            const oldTailSet = new Set(oldTailIds);
            set((current) => ({
              queue: (current.queue || []).filter(
                (track) => !oldTailSet.has(String(getTrackId(track))),
              ),
            }));
            const removeSnapshot = await dispatchNative(
              commands.REMOVE_QUEUE,
              { ids: oldTailIds },
              { suppressTimelineSync: true },
            );
            if (!removeSnapshot) {
              if (get()._buildSeqId === buildId) {
                set({ queue: knownQueue });
              }
            } else {
              if (get()._buildSeqId !== buildId) return false;
              if (newTail.length > 0) {
                const appended = await appendResolvedTracksInternal(newTail, {
                  playlistId,
                });
                if (!appended) return false;
              }
              if (get()._buildSeqId !== buildId) return false;
              mergeResolvedQueueIntoState(resolvedTracks);
              return true;
            }
          }
        }
      }

      return recreateQueue({
        playlistId,
        trackId: targetId,
        resolvedTracks,
        isLocal,
        isRandomPlaylist: randomFlag,
        randomSeed: normalizedSeed,
        paginationDescriptor,
        paginationHasMore,
        search: explicitSearch,
        smartQueueEnabled:
          typeof params.smartQueueEnabled === "boolean"
            ? params.smartQueueEnabled
            : null,
        repeatMode:
          typeof params.repeatMode === "string" ? params.repeatMode : null,
      });
    },

    appendToQueue: async (
      playlistId,
      tracks,
      isRandom = false,
      seed = null,
    ) => {
      const initial = get();
      if (playlistId !== initial.currentPlaylistId) return false;
      if (Boolean(isRandom) !== Boolean(initial.isRandomPlaylist)) {
        return false;
      }
      if (isRandom && seed !== initial.randomSeed) return false;
      if (!Array.isArray(tracks) || tracks.length === 0) return false;

      const identity = {
        playlistId: initial.currentPlaylistId,
        isRandomPlaylist: Boolean(initial.isRandomPlaylist),
        randomSeed: initial.randomSeed,
      };
      const queueSnapshot = initial.queue || [];

      const runAppend = (async () => {
        const resolvedTracks = await prepareAppendTracks(
          queueSnapshot,
          tracks,
        );
        if (!resolvedTracks.length) return false;

        const fresh = get();
        if (
          fresh.currentPlaylistId !== identity.playlistId ||
          Boolean(fresh.isRandomPlaylist) !== identity.isRandomPlaylist ||
          (identity.isRandomPlaylist &&
            fresh.randomSeed !== identity.randomSeed)
        ) {
          return false;
        }

        const freshIds = new Set(
          (fresh.queue || [])
            .map((track) => getTrackId(track))
            .filter(Boolean)
            .map(String),
        );
        const uniqueTracks = resolvedTracks.filter((track) => {
          const id = getTrackId(track);
          return id && !freshIds.has(String(id));
        });
        if (!uniqueTracks.length) return false;

        resetTransientSmartQueueState();
        return appendResolvedTracksInternal(uniqueTracks, {
          playlistId: identity.playlistId,
        });
      })();

      trackPendingQueueAppend(identity.playlistId, runAppend);
      try {
        return await runAppend;
      } finally {
        const beforePolicy = get();
        const boundaryFetching =
          beforePolicy._nativeQueueBoundaryState === "fetching";
        if (
          !boundaryFetching &&
          beforePolicy.currentPlaylistId === identity.playlistId &&
          !hasPendingQueueAppend(identity.playlistId)
        ) {
          await syncQueuePolicy();
        }
        const after = get();
        if (
          !boundaryFetching &&
          after.currentTrack &&
          after.currentPlaylistId === identity.playlistId
        ) {
          prefetchNextPageIfNeeded(
            after,
            after.currentTrackIndex,
            prefetchHelpers(),
          );
        }
      }
    },

    removeFromQueue: (songIds, playlistId) => {
      const idsRaw = Array.isArray(songIds) ? songIds : [songIds];
      const ids = idsRaw
        .filter((value) => value != null)
        .map((value) => String(value));
      if (ids.length === 0) return Promise.resolve(false);
      const idSet = new Set(ids);
      const state = get();

      const matchingPlayNext = (state.playNextQueue || []).filter((track) =>
        idSet.has(String(getTrackId(track))),
      );

      if (playlistId && playlistId !== state.currentPlaylistId) {
        if (matchingPlayNext.length === 0) return Promise.resolve(false);
        set((current) => ({
          playNextQueue: (current.playNextQueue || []).filter(
            (track) => !idSet.has(String(getTrackId(track))),
          ),
        }));
        return (async () => {
          for (const track of matchingPlayNext) {
            const id = String(getTrackId(track));
            await dispatchNative(commands.REMOVE_PLAY_NEXT, { id });
          }
          if (get().smartQueueEnabled && getTrackId(get().currentTrack)) {
            await requestSmartSync(false);
          }
          return true;
        })();
      }

      const timelineIds = new Set();
      (state.queue || []).forEach((track) =>
        timelineIds.add(String(getTrackId(track))),
      );
      (state.playNextQueue || []).forEach((track) =>
        timelineIds.add(String(getTrackId(track))),
      );
      (state.smartHistory || []).forEach((track) =>
        timelineIds.add(String(getTrackId(track))),
      );
      if (state.smartNextTrack) {
        timelineIds.add(String(getTrackId(state.smartNextTrack)));
      }
      if (state.currentTrack) {
        timelineIds.add(String(getTrackId(state.currentTrack)));
      }

      const effectiveIds = ids.filter((id) => timelineIds.has(id));
      if (effectiveIds.length === 0) return Promise.resolve(false);
      const effectiveSet = new Set(effectiveIds);

      set((current) => {
        const patch = {
          queue: (current.queue || []).filter(
            (track) => !effectiveSet.has(String(getTrackId(track))),
          ),
          playNextQueue: (current.playNextQueue || []).filter(
            (track) => !effectiveSet.has(String(getTrackId(track))),
          ),
          smartHistory: (current.smartHistory || []).filter(
            (track) => !effectiveSet.has(String(getTrackId(track))),
          ),
        };
        if (
          current.smartNextTrack &&
          effectiveSet.has(String(getTrackId(current.smartNextTrack)))
        ) {
          patch.smartNextTrack = null;
        }
        return patch;
      });

      return (async () => {
        const snapshot = await dispatchNative(commands.REMOVE_QUEUE, {
          ids: effectiveIds,
        });
        if (!snapshot) return false;
        if (get().smartQueueEnabled && getTrackId(get().currentTrack)) {
          await requestSmartSync(false);
        }
        return true;
      })();
    },

    seekTo: async (seconds) => {
      const positionSeconds = Number(seconds);
      if (!Number.isFinite(positionSeconds)) return false;
      const safeSeconds = Math.max(0, positionSeconds);
      const currentProgress = useProgress.getState();
      const progressRatio =
        currentProgress.duration > 0
          ? Math.max(
              0,
              Math.min(1, safeSeconds / currentProgress.duration),
            )
          : 0;
      useProgress.setState({
        position: safeSeconds,
        progress: progressRatio,
      });
      const snapshot = await dispatchNative(commands.SEEK_TO, {
        positionMs: Math.round(safeSeconds * 1000),
      });
      return Boolean(snapshot);
    },

    setRate: async (rate = 1.0) => {
      const numericRate = Number(rate);
      if (!Number.isFinite(numericRate) || numericRate <= 0) return false;
      const previousRate = get().playbackRate;
      set({ playbackRate: numericRate });
      const snapshot = await dispatchNative(commands.SET_PLAYBACK_RATE, {
        rate: numericRate,
      });
      if (!snapshot) {
        set({ playbackRate: previousRate });
        return false;
      }
      return true;
    },

    setTimer: async (time) => {
      const nextTimer = configureSleepTimer(time);
      set({ timer: nextTimer });
      const snapshot = await dispatchNative(commands.SET_SLEEP_TIMER, {
        endMs: nextTimer,
      });
      if (!snapshot) {
        set({ timer: null });
        clearSleepTimerStorage();
      }
      get().updateWidget();
      return snapshot ? nextTimer : null;
    },

    updateRepeatMode: (mode) => {
      if (mode !== "off" && mode !== "one" && mode !== "queue") {
        return Promise.resolve(false);
      }
      const nextMode = mode;
      set({ repeatMode: nextMode });
      return (async () => {
        const snapshot = await dispatchNative(commands.SET_REPEAT_MODE, {
          mode: nextMode,
        });
        if (!snapshot) return false;
        await syncQueuePolicy();
        if (
          nextMode !== "one" &&
          get().smartQueueEnabled &&
          getTrackId(get().currentTrack)
        ) {
          void get().refreshSmartSuggestions();
        }
        persistCurrentPlaybackSession();
        return true;
      })();
    },

    clearPlayer: () => {
      clearSleepTimerHandle();
      clearPersistedPlaybackSession();
      lastPersistedPlaybackSessionSignature = null;
      set((state) => ({ _playSeqId: state._playSeqId + 1 }));
      get().updateWidget(null, false, { clearPersisted: true });
      get().resetValues();
      richTracks.clear();
      set({
        queue: [],
        currentPlaylistId: null,
        isRandomPlaylist: false,
        randomSeed: null,
        isLocalPlaylist: false,
        smartNextTrack: null,
        smartSuggestions: [],
        smartSuggestionsSeedId: null,
        smartHistory: [],
        playNextQueue: [],
        _nativeSmartNextId: null,
        _nativeQueueRepeatAllowed: false,
        _nativeQueueHasMore: false,
        _nativeQueuePaginationSig: "null",
        _nativeQueueBoundaryState: "idle",
        _nativeQueueBoundaryRequestId: 0,
        _nativeQueueBoundaryAttempt: 0,
        _nativeQueueBoundaryMaxAttempts: 5,
        _nativeQueueBoundaryError: null,
        _nativeTimelineFingerprint: null,
        _nativeTimelineLoaded: false,
        queuePagination: null,
        queueHasMore: false,
        queuePaginationByPlaylist: {},
        queueBoundaryState: "idle",
        queueBoundaryRequestId: 0,
        queueBoundaryAttempt: 0,
        queueBoundaryMaxAttempts: 5,
        queueBoundaryError: null,
        isActiveForLockScreen: false,
      });
      void dispatchNative(commands.CLEAR_PLAYBACK, {});
    },

    resetValues: () => {
      resetTransientSmartQueueState();
      optimisticTrackUpdates.clear();
      endedHandledKey = null;
      handledBoundaryRequestKey = null;
      latestNativeSmartNextTrack = null;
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
        currentOverrideKind: null,
        isPlayingFromPlayNext: false,
        _isPlayNextNativePlayer: false,
        isPlaying: false,
        playWhenReady: false,
        isBuffering: false,
        isLoaded: false,
        isStopped: true,
        hasEnded: false,
        error: null,
        currentTrackIndex: -1,
        currentTrack: null,
        currentTrackId: null,
        timer: null,
        isWaitingForDownload: false,
        isLocalPlaylist: false,
        playbackRate: 1.0,
        _nativeSmartNextId: null,
        _nativeQueueRepeatAllowed: false,
        _nativeQueueHasMore: false,
        _nativeQueuePaginationSig: "null",
        _nativeQueueBoundaryState: "idle",
        _nativeQueueBoundaryRequestId: 0,
        _nativeQueueBoundaryAttempt: 0,
        _nativeQueueBoundaryMaxAttempts: 5,
        _nativeQueueBoundaryError: null,
        _nativeTimelineFingerprint: null,
        queuePagination: null,
        queueHasMore: false,
        queueBoundaryState: "idle",
        queueBoundaryRequestId: 0,
        queueBoundaryAttempt: 0,
        queueBoundaryMaxAttempts: 5,
        queueBoundaryError: null,
      });
    },

    onLocalSongDownloaded: () =>
      syncDownloadedTracks({
        getState: get,
        setState: set,
        getEffectiveLoopMode: get().getEffectiveLoopMode,
        playByIndex: get().playByIndex,
        appendQueueTracks: async (tracks) => {
          const state = get();
          const playlistId = state.currentPlaylistId;
          if (!playlistId) return false;
          return appendResolvedTracksInternal(tracks, { playlistId });
        },
        replaceQueueTrack: replaceQueueTrackInternal,
      }),

    onLocalSongDeleted: (deletedSongId) =>
      revertDeletedTracks({
        deletedSongId,
        getState: get,
        setState: set,
        replaceQueueTrack: replaceQueueTrackInternal,
      }),

    loadTrackLyrics: (track) => loadLyricsForCurrentTrack(track, get, set),
  };

  // Event subscriptions and initial native connection are registered after
  // actions are created so callbacks can safely access get()/set().
  if (typeof NativeAudio.subscribeNativePlaybackState === "function") {
    NativeAudio.subscribeNativePlaybackState((snapshot) => {
      try {
        applyNativeSnapshot(snapshot);
      } catch (error) {
        console.error("applyNativeSnapshot error:", error);
      }
    });
  }
  if (typeof NativeAudio.subscribeNativePlaybackProgress === "function") {
    NativeAudio.subscribeNativePlaybackProgress((progress) => {
      try {
        applyNativeProgress(progress);
      } catch (error) {
        console.error("applyNativeProgress error:", error);
      }
    });
  }

  Promise.resolve()
    .then(async () => {
      if (typeof NativeAudio.connectNativeMusic !== "function") return;
      let connected = false;
      try {
        connected = await NativeAudio.connectNativeMusic();
      } catch (_) {
        connected = false;
      }
      if (!connected) return;
      set({ _nativeConnected: true });
      const snapshot = await dispatchNative(commands.GET_STATE, {});
      if (!snapshot) {
        scheduleSmartPreferenceSync();
      }
    })
    .catch((error) => {
      console.error("Native music connection error:", error);
    });

  return actions;
});
