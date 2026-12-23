import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

export const loadPlayerModule = async (filePath, stubs, options = {}) => {
  const context = vm.createContext({
    console,
    ...(options.globals || {}),
  });
  const modules = new Map();

  const load = async (resolvedPath) => {
    if (modules.has(resolvedPath)) return modules.get(resolvedPath);

    const source = await readFile(resolvedPath, "utf8");
    const module = new vm.SourceTextModule(source, {
      context,
      identifier: pathToFileURL(resolvedPath).href,
    });
    modules.set(resolvedPath, module);

    await module.link(async (specifier) => {
      if (specifier in stubs) {
        const exports = stubs[specifier];
        return new vm.SyntheticModule(
          Object.keys(exports),
          function initialize() {
            for (const [name, value] of Object.entries(exports)) {
              this.setExport(name, value);
            }
          },
          { context, identifier: `stub:${specifier}` },
        );
      }

      if (specifier.startsWith(".")) {
        return load(path.resolve(path.dirname(resolvedPath), specifier));
      }

      throw new Error(`Missing stub for ${specifier}`);
    });

    return module;
  };

  const module = await load(filePath);
  await module.evaluate();
  return module.namespace;
};

const COMMANDS = {
  GET_STATE: "expo.modules.music.GET_STATE",
  SET_QUEUE: "expo.modules.music.SET_QUEUE",
  APPEND_QUEUE: "expo.modules.music.APPEND_QUEUE",
  REMOVE_QUEUE: "expo.modules.music.REMOVE_QUEUE",
  REPLACE_ITEM: "expo.modules.music.REPLACE_ITEM",
  PLAY_INDEX: "expo.modules.music.PLAY_INDEX",
  ADD_PLAY_NEXT: "expo.modules.music.ADD_PLAY_NEXT",
  REMOVE_PLAY_NEXT: "expo.modules.music.REMOVE_PLAY_NEXT",
  CLEAR_PLAY_NEXT: "expo.modules.music.CLEAR_PLAY_NEXT",
  SET_SMART_NEXT: "expo.modules.music.SET_SMART_NEXT",
  SET_SMART_QUEUE_ENABLED:
    "expo.modules.music.SET_SMART_QUEUE_ENABLED",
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

const clone = (value) =>
  value == null ? value : JSON.parse(JSON.stringify(value));

const normalizeNativeItem = (item) => {
  if (!item) return null;
  return {
    id: String(item.id ?? item._id ?? ""),
    uri: String(item.uri ?? item.url ?? item.localUrl ?? ""),
    title: item.title || "",
    artist: item.artist || "",
    album: item.album || "",
    artwork: item.artwork || item.cover || "",
    durationMs: Number.isFinite(Number(item.durationMs))
      ? Number(item.durationMs)
      : 0,
    isLocal: Boolean(item.isLocal),
    mimeType: item.mimeType ?? null,
  };
};

const toNativeItem = (track) => {
  if (!track) return null;
  const id = String(track._id ?? track.id ?? "");
  const uri = String(
    track.url ?? track.localUrl ?? track.cloudUrl ?? "",
  );
  if (!id || !uri) return null;
  const metadataArtists = Array.isArray(track.metadata?.artists)
    ? track.metadata.artists.join(", ")
    : "";
  const artist =
    typeof track.artist === "string" && track.artist.trim()
      ? track.artist.trim()
      : metadataArtists ||
        (Array.isArray(track.artist)
          ? track.artist.filter(Boolean).join(", ")
          : "");
  return normalizeNativeItem({
    id,
    uri,
    title: track.title || track.metadata?.title || "",
    artist,
    album:
      track.album ||
      track.album_or_movie ||
      track.metadata?.album_or_movie ||
      "",
    artwork: track.artwork || track.cover || track.metadata?.artwork || "",
    durationMs:
      Number(track.duration) > 0
        ? Math.round(Number(track.duration) * 1000)
        : Number(track.durationMs) || 0,
    isLocal: Boolean(track.isLocal) || uri.startsWith("file://"),
    mimeType: track.mimeType ?? null,
  });
};

const fromNativeItem = (item) => {
  const native = normalizeNativeItem(item);
  if (!native || !native.id || !native.uri) return null;
  const artists = native.artist
    ? native.artist
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean)
    : [];
  return {
    _id: native.id,
    id: native.id,
    url: native.uri,
    cloudUrl: native.isLocal ? undefined : native.uri,
    title: native.title,
    artist: native.artist,
    album: native.album || undefined,
    cover: native.artwork || undefined,
    artwork: native.artwork || undefined,
    duration: native.durationMs > 0 ? native.durationMs / 1000 : 0,
    isLocal: native.isLocal,
    metadata: {
      title: native.title,
      artists,
      ...(native.album ? { album_or_movie: native.album } : {}),
    },
  };
};

export const createNativeMusicMock = (initial = {}) => {
  const stateListeners = new Set();
  const progressListeners = new Set();
  const commands = [];
  let revision = 0;
  let updatedAtMs = 1000;
  let timelineIndexOverride = null;
  let timelineCountOverride = null;

  const initialMeta = initial.meta || {};
  const nativeState = {
    queue: clone(initial.queue || []).map(normalizeNativeItem).filter(Boolean),
    playNext: clone(initial.playNextQueue || [])
      .map(normalizeNativeItem)
      .filter(Boolean),
    smartHistory: clone(initial.smartHistory || [])
      .map(normalizeNativeItem)
      .filter(Boolean),
    smartNext: normalizeNativeItem(initial.smartNextTrack || null),
    current: normalizeNativeItem(initial.currentTrack || null),
    currentIndex:
      initial.currentTrackIndex === undefined
        ? (initial.queue?.length || 0) > 0
          ? 0
          : -1
        : Number(initial.currentTrackIndex),
    overrideKind: initial.currentOverrideKind || null,
    isPlaying: Boolean(initial.isPlaying),
    playWhenReady: Boolean(initial.playWhenReady),
    isBuffering: Boolean(initial.isBuffering),
    isLoaded: Boolean(initial.isLoaded),
    isStopped:
      initial.isStopped === undefined ? !initial.currentTrack : Boolean(initial.isStopped),
    hasEnded: Boolean(initial.hasEnded),
    positionMs: Number(initial.positionMs) || 0,
    bufferedPositionMs: Number(initial.bufferedPositionMs) || 0,
    playbackRate: Number(initial.playbackRate) || 1,
    repeatMode: initial.repeatMode || "queue",
    queueRepeatAllowed:
      initial.queueRepeatAllowed === undefined
        ? true
        : Boolean(initial.queueRepeatAllowed),
    smartQueueEnabled: Boolean(initial.smartQueueEnabled),
    timerEndMs:
      initial.timerEndMs == null ? null : Number(initial.timerEndMs),
    error: initial.error ?? null,
    meta: {
      playlistId: initial.currentPlaylistId ?? initialMeta.playlistId ?? null,
      isRandomPlaylist: Boolean(
        initial.isRandomPlaylist ?? initialMeta.isRandomPlaylist,
      ),
      randomSeed: initial.randomSeed ?? initialMeta.randomSeed ?? null,
      isLocalPlaylist: Boolean(
        initial.isLocalPlaylist ?? initialMeta.isLocalPlaylist,
      ),
    },
  };
  if (!nativeState.current && nativeState.queue.length > 0 && nativeState.currentIndex >= 0) {
    nativeState.current = clone(nativeState.queue[nativeState.currentIndex]);
  }
  if (initial.timelineIndex != null) timelineIndexOverride = Number(initial.timelineIndex);
  if (initial.timelineCount != null) timelineCountOverride = Number(initial.timelineCount);

  const touch = () => {
    revision += 1;
    updatedAtMs = 1000 + revision;
  };

  const currentItem = () => {
    if (nativeState.overrideKind && nativeState.current) {
      return nativeState.current;
    }
    if (nativeState.currentIndex >= 0 && nativeState.currentIndex < nativeState.queue.length) {
      return nativeState.queue[nativeState.currentIndex];
    }
    return nativeState.current;
  };

  const hasCurrent = () => Boolean(currentItem());

  const currentDurationMs = () => {
    const item = currentItem();
    return item ? Number(item.durationMs) || 0 : 0;
  };

  const buildSnapshot = () => {
    const current = hasCurrent() ? clone(currentItem()) : null;
    const isPlaying =
      Boolean(current) &&
      Boolean(nativeState.playWhenReady) &&
      !nativeState.hasEnded &&
      !nativeState.isStopped;
    const playbackState = !current
      ? "idle"
      : nativeState.hasEnded
        ? "ended"
        : nativeState.isBuffering
          ? "buffering"
          : "ready";
    const loopMode =
      nativeState.repeatMode === "one"
        ? "single"
        : nativeState.repeatMode === "queue" &&
            nativeState.queueRepeatAllowed &&
            !nativeState.smartQueueEnabled
          ? "all"
          : "none";
    const mainCount = nativeState.queue.length;
    const timelineCount =
      timelineCountOverride ??
      mainCount +
        nativeState.playNext.length +
        (nativeState.smartNext ? 1 : 0) +
        nativeState.smartHistory.length +
        (nativeState.overrideKind ? 1 : 0);
    const timelineIndex =
      timelineIndexOverride ??
      (nativeState.overrideKind
        ? nativeState.currentIndex + 1
        : nativeState.currentIndex);
    return {
      revision,
      updatedAtMs,
      connected: true,
      queue: clone(nativeState.queue),
      playNextQueue: clone(nativeState.playNext),
      smartHistory: clone(nativeState.smartHistory),
      smartNextTrack:
        nativeState.smartQueueEnabled && nativeState.smartNext
          ? clone(nativeState.smartNext)
          : null,
      currentTrack: current,
      currentTrackId: current?.id ?? null,
      currentTrackIndex: current ? nativeState.currentIndex : -1,
      currentOverrideKind: nativeState.overrideKind,
      isPlayingFromPlayNext: Boolean(nativeState.overrideKind),
      isPlaying,
      playWhenReady: Boolean(nativeState.playWhenReady),
      isBuffering: Boolean(nativeState.isBuffering),
      isLoaded: Boolean(current),
      isStopped: !current,
      hasEnded: Boolean(nativeState.hasEnded),
      playbackState,
      timelineIndex,
      timelineCount,
      positionMs: current ? Math.max(0, nativeState.positionMs) : 0,
      durationMs: currentDurationMs(),
      bufferedPositionMs: Math.max(
        current ? nativeState.bufferedPositionMs : 0,
        current ? nativeState.positionMs : 0,
      ),
      playbackRate: nativeState.playbackRate,
      repeatMode: nativeState.repeatMode,
      queueRepeatAllowed: Boolean(nativeState.queueRepeatAllowed),
      loopMode,
      smartQueueEnabled: Boolean(nativeState.smartQueueEnabled),
      timerEndMs: nativeState.timerEndMs,
      error: nativeState.error,
      currentPlaylistId: nativeState.meta.playlistId,
      isRandomPlaylist: Boolean(nativeState.meta.isRandomPlaylist),
      randomSeed: nativeState.meta.randomSeed,
      isLocalPlaylist: Boolean(nativeState.meta.isLocalPlaylist),
    };
  };

  const emitState = () => {
    const snapshot = buildSnapshot();
    for (const listener of Array.from(stateListeners)) {
      listener(snapshot);
    }
    return snapshot;
  };

  const applySnapshotPatch = (patch = {}) => {
    if ("queue" in patch && Array.isArray(patch.queue)) {
      nativeState.queue = clone(patch.queue)
        .map(normalizeNativeItem)
        .filter(Boolean);
    }
    if ("playNextQueue" in patch && Array.isArray(patch.playNextQueue)) {
      nativeState.playNext = clone(patch.playNextQueue)
        .map(normalizeNativeItem)
        .filter(Boolean);
    }
    if ("smartHistory" in patch && Array.isArray(patch.smartHistory)) {
      nativeState.smartHistory = clone(patch.smartHistory)
        .map(normalizeNativeItem)
        .filter(Boolean);
    }
    if ("smartNextTrack" in patch) {
      nativeState.smartNext = normalizeNativeItem(patch.smartNextTrack);
    }
    if ("currentTrack" in patch) {
      nativeState.current = normalizeNativeItem(patch.currentTrack);
    }
    if ("currentTrackIndex" in patch) {
      nativeState.currentIndex = Number(patch.currentTrackIndex);
    }
    if ("currentOverrideKind" in patch) {
      nativeState.overrideKind = patch.currentOverrideKind || null;
    } else if ("isPlayingFromPlayNext" in patch) {
      nativeState.overrideKind = patch.isPlayingFromPlayNext
        ? nativeState.overrideKind || "playNext"
        : null;
    }
    if ("isPlaying" in patch) nativeState.isPlaying = Boolean(patch.isPlaying);
    if ("playWhenReady" in patch) {
      nativeState.playWhenReady = Boolean(patch.playWhenReady);
    }
    if ("isBuffering" in patch) {
      nativeState.isBuffering = Boolean(patch.isBuffering);
    }
    if ("isLoaded" in patch) nativeState.isLoaded = Boolean(patch.isLoaded);
    if ("isStopped" in patch) nativeState.isStopped = Boolean(patch.isStopped);
    if ("hasEnded" in patch) nativeState.hasEnded = Boolean(patch.hasEnded);
    if ("positionMs" in patch) {
      nativeState.positionMs = Number(patch.positionMs) || 0;
    }
    if ("bufferedPositionMs" in patch) {
      nativeState.bufferedPositionMs = Number(patch.bufferedPositionMs) || 0;
    }
    if ("playbackRate" in patch) {
      nativeState.playbackRate = Number(patch.playbackRate);
    }
    if ("repeatMode" in patch) nativeState.repeatMode = patch.repeatMode;
    if ("queueRepeatAllowed" in patch) {
      nativeState.queueRepeatAllowed = Boolean(patch.queueRepeatAllowed);
    }
    if ("smartQueueEnabled" in patch) {
      nativeState.smartQueueEnabled = Boolean(patch.smartQueueEnabled);
    }
    if ("timerEndMs" in patch) {
      nativeState.timerEndMs =
        patch.timerEndMs == null ? null : Number(patch.timerEndMs);
    }
    if ("error" in patch) nativeState.error = patch.error ?? null;
    if ("currentPlaylistId" in patch) {
      nativeState.meta.playlistId = patch.currentPlaylistId;
    }
    if ("isRandomPlaylist" in patch) {
      nativeState.meta.isRandomPlaylist = Boolean(patch.isRandomPlaylist);
    }
    if ("randomSeed" in patch) {
      nativeState.meta.randomSeed = patch.randomSeed ?? null;
    }
    if ("isLocalPlaylist" in patch) {
      nativeState.meta.isLocalPlaylist = Boolean(patch.isLocalPlaylist);
    }
    if ("timelineIndex" in patch) {
      timelineIndexOverride = Number(patch.timelineIndex);
    }
    if ("timelineCount" in patch) {
      timelineCountOverride = Number(patch.timelineCount);
    }
    if (
      nativeState.currentIndex >= 0 &&
      nativeState.currentIndex < nativeState.queue.length &&
      !nativeState.overrideKind
    ) {
      nativeState.current = clone(nativeState.queue[nativeState.currentIndex]);
    }
  };

  const clearNativeState = () => {
    nativeState.queue = [];
    nativeState.playNext = [];
    nativeState.smartHistory = [];
    nativeState.smartNext = null;
    nativeState.current = null;
    nativeState.currentIndex = -1;
    nativeState.overrideKind = null;
    nativeState.isPlaying = false;
    nativeState.playWhenReady = false;
    nativeState.isBuffering = false;
    nativeState.isLoaded = false;
    nativeState.isStopped = true;
    nativeState.hasEnded = false;
    nativeState.positionMs = 0;
    nativeState.bufferedPositionMs = 0;
    nativeState.playbackRate = 1;
    nativeState.timerEndMs = null;
    nativeState.error = null;
    nativeState.meta = {
      playlistId: null,
      isRandomPlaylist: false,
      randomSeed: null,
      isLocalPlaylist: false,
    };
    timelineIndexOverride = null;
    timelineCountOverride = null;
  };

  const startOverride = (item, kind) => {
    nativeState.current = clone(item);
    nativeState.overrideKind = kind;
    nativeState.hasEnded = false;
    nativeState.isStopped = false;
    nativeState.positionMs = 0;
  };

  const transitionToMain = (index, forcePlay = false) => {
    if (index < 0 || index >= nativeState.queue.length) return;
    nativeState.currentIndex = index;
    nativeState.current = clone(nativeState.queue[index]);
    nativeState.overrideKind = null;
    nativeState.smartHistory = [];
    nativeState.hasEnded = false;
    nativeState.isStopped = false;
    nativeState.positionMs = 0;
    if (forcePlay) {
      nativeState.playWhenReady = true;
      nativeState.isPlaying = true;
    }
  };

  const performNext = () => {
    if (!hasCurrent()) return;
    if (nativeState.repeatMode === "one") {
      nativeState.hasEnded = false;
      nativeState.playWhenReady = true;
      nativeState.isPlaying = true;
      nativeState.positionMs = 0;
      return;
    }
    const current = currentItem();
    const kind = nativeState.overrideKind;
    if (!kind) {
      if (nativeState.playNext.length > 0) {
        const next = nativeState.playNext.shift();
        startOverride(next, "playNext");
        nativeState.smartNext = null;
        nativeState.smartHistory = [];
        nativeState.isPlaying = Boolean(nativeState.playWhenReady);
        return;
      }
      if (nativeState.smartQueueEnabled && nativeState.smartNext) {
        const next = nativeState.smartNext;
        nativeState.smartNext = null;
        nativeState.smartHistory = [];
        startOverride(next, "smart");
        nativeState.isPlaying = Boolean(nativeState.playWhenReady);
        return;
      }
      if (nativeState.currentIndex + 1 < nativeState.queue.length) {
        transitionToMain(nativeState.currentIndex + 1);
        nativeState.isPlaying = Boolean(nativeState.playWhenReady);
        return;
      }
      if (
        nativeState.repeatMode === "queue" &&
        nativeState.queueRepeatAllowed &&
        nativeState.queue.length > 0
      ) {
        transitionToMain(0);
        nativeState.isPlaying = Boolean(nativeState.playWhenReady);
      }
      return;
    }

    if (nativeState.playNext.length > 0) {
      const next = nativeState.playNext.shift();
      if (kind === "smart") {
        nativeState.smartHistory = [...nativeState.smartHistory, clone(current)];
      }
      startOverride(next, "playNext");
      nativeState.smartNext = null;
      nativeState.isPlaying = Boolean(nativeState.playWhenReady);
      return;
    }
    if (
      kind === "smart" &&
      nativeState.smartQueueEnabled &&
      nativeState.smartNext
    ) {
      const next = nativeState.smartNext;
      nativeState.smartNext = null;
      nativeState.smartHistory = [...nativeState.smartHistory, clone(current)];
      startOverride(next, "smart");
      nativeState.isPlaying = Boolean(nativeState.playWhenReady);
      return;
    }
    if (nativeState.currentIndex + 1 < nativeState.queue.length) {
      transitionToMain(nativeState.currentIndex + 1);
      nativeState.isPlaying = Boolean(nativeState.playWhenReady);
      return;
    }
    if (
      nativeState.repeatMode === "queue" &&
      nativeState.queueRepeatAllowed &&
      nativeState.queue.length > 0
    ) {
      transitionToMain(0);
      nativeState.isPlaying = Boolean(nativeState.playWhenReady);
      return;
    }
    if (kind === "smart") {
      const next = nativeState.smartNext;
      if (nativeState.smartQueueEnabled && next) {
        nativeState.smartNext = null;
        nativeState.smartHistory = [
          ...nativeState.smartHistory,
          clone(current),
        ];
        startOverride(next, "smart");
        nativeState.isPlaying = Boolean(nativeState.playWhenReady);
        return;
      }
    }
    if (kind === "playNext") {
      // No further timeline item.
      return;
    }
  };

  const performPrevious = () => {
    if (!hasCurrent()) return;
    if (nativeState.repeatMode === "one") {
      nativeState.hasEnded = false;
      nativeState.playWhenReady = true;
      nativeState.isPlaying = true;
      nativeState.positionMs = 0;
      return;
    }
    const kind = nativeState.overrideKind;
    if (kind === "smart" && nativeState.smartHistory.length > 0) {
      const previous = nativeState.smartHistory[nativeState.smartHistory.length - 1];
      nativeState.smartHistory = nativeState.smartHistory.slice(0, -1);
      startOverride(previous, "smart");
      nativeState.isPlaying = Boolean(nativeState.playWhenReady);
      return;
    }
    if (kind === "playNext" && nativeState.smartHistory.length > 0) {
      const previous = nativeState.smartHistory[nativeState.smartHistory.length - 1];
      nativeState.smartHistory = nativeState.smartHistory.slice(0, -1);
      startOverride(previous, "smart");
      nativeState.isPlaying = Boolean(nativeState.playWhenReady);
      return;
    }
    if (kind) {
      const anchor = Math.max(
        0,
        Math.min(nativeState.currentIndex, nativeState.queue.length - 1),
      );
      if (nativeState.queue.length > 0) {
        transitionToMain(anchor);
        nativeState.isPlaying = Boolean(nativeState.playWhenReady);
        return;
      }
    }
    if (nativeState.currentIndex > 0) {
      transitionToMain(nativeState.currentIndex - 1);
      nativeState.isPlaying = Boolean(nativeState.playWhenReady);
      return;
    }
    if (
      nativeState.repeatMode === "queue" &&
      nativeState.queueRepeatAllowed &&
      nativeState.queue.length > 0
    ) {
      transitionToMain(nativeState.queue.length - 1);
      nativeState.isPlaying = Boolean(nativeState.playWhenReady);
      return;
    }
    nativeState.hasEnded = false;
    nativeState.isStopped = false;
    nativeState.playWhenReady = true;
    nativeState.isPlaying = true;
    nativeState.positionMs = 0;
  };

  const dispatchCommand = (action, payload = {}) => {
    const item = normalizeNativeItem(payload.track || null);
    switch (action) {
      case COMMANDS.GET_STATE:
        break;
      case COMMANDS.SET_QUEUE: {
        nativeState.queue = clone(payload.items || [])
          .map(normalizeNativeItem)
          .filter(Boolean);
        const startIndex = Math.max(
          0,
          Math.min(
            Number(payload.startIndex) || 0,
            Math.max(0, nativeState.queue.length - 1),
          ),
        );
        nativeState.currentIndex = startIndex;
        nativeState.current = nativeState.queue[startIndex]
          ? clone(nativeState.queue[startIndex])
          : null;
        nativeState.playNext = [];
        nativeState.smartHistory = [];
        nativeState.smartNext = null;
        nativeState.overrideKind = null;
        nativeState.isPlaying = payload.playWhenReady !== false;
        nativeState.playWhenReady = payload.playWhenReady !== false;
        nativeState.isBuffering = false;
        nativeState.isLoaded = Boolean(nativeState.current);
        nativeState.isStopped = !nativeState.current;
        nativeState.hasEnded = false;
        nativeState.positionMs = 0;
        if (payload.repeatMode) nativeState.repeatMode = payload.repeatMode;
        if ("queueRepeatAllowed" in payload) {
          nativeState.queueRepeatAllowed = Boolean(payload.queueRepeatAllowed);
        }
        if ("smartQueueEnabled" in payload) {
          nativeState.smartQueueEnabled = Boolean(payload.smartQueueEnabled);
        }
        if (payload.meta) {
          nativeState.meta = {
            playlistId: payload.meta.playlistId ?? null,
            isRandomPlaylist: Boolean(payload.meta.isRandomPlaylist),
            randomSeed: payload.meta.randomSeed ?? null,
            isLocalPlaylist: Boolean(payload.meta.isLocalPlaylist),
          };
        }
        nativeState.error = null;
        break;
      }
      case COMMANDS.APPEND_QUEUE: {
        const items = clone(payload.items || [])
          .map(normalizeNativeItem)
          .filter(Boolean);
        nativeState.queue = [...nativeState.queue, ...items];
        break;
      }
      case COMMANDS.REPLACE_ITEM: {
        const id = String(payload.id || payload.item?.id || payload.track?.id || "");
        const replacement = normalizeNativeItem(
          payload.item || payload.track || null,
        );
        if (!id || !replacement) break;
        const replace = (entry) => (entry?.id === id ? clone(replacement) : entry);
        nativeState.queue = nativeState.queue.map(replace);
        nativeState.playNext = nativeState.playNext.map(replace);
        nativeState.smartHistory = nativeState.smartHistory.map(replace);
        nativeState.smartNext = replace(nativeState.smartNext);
        nativeState.current = replace(nativeState.current);
        break;
      }
      case COMMANDS.PLAY_INDEX: {
        const index = Number(payload.index);
        if (index >= 0 && index < nativeState.queue.length) {
          nativeState.overrideKind = null;
          nativeState.smartNext = null;
          nativeState.smartHistory = [];
          nativeState.hasEnded = false;
          nativeState.isStopped = false;
          transitionToMain(index, true);
        }
        break;
      }
      case COMMANDS.ADD_PLAY_NEXT: {
        if (!item) break;
        const active =
          Boolean(currentItem()) &&
          !nativeState.isStopped &&
          !nativeState.hasEnded;
        if (!active) {
          if (nativeState.queue.length === 0) {
            nativeState.queue = [];
            nativeState.currentIndex = -1;
            nativeState.smartHistory = [];
            nativeState.smartNext = null;
            startOverride(item, "playNext");
            nativeState.playWhenReady = true;
            nativeState.isPlaying = true;
            break;
          }
          nativeState.smartNext = null;
          nativeState.smartHistory = [];
          startOverride(item, "playNext");
          nativeState.playWhenReady = true;
          nativeState.isPlaying = true;
          break;
        }
        if (
          !nativeState.playNext.some((entry) => entry.id === item.id)
        ) {
          nativeState.playNext = [...nativeState.playNext, item];
        }
        break;
      }
      case COMMANDS.REMOVE_PLAY_NEXT: {
        const id = String(payload.id || "");
        nativeState.playNext = nativeState.playNext.filter(
          (entry) => entry.id !== id,
        );
        break;
      }
      case COMMANDS.CLEAR_PLAY_NEXT: {
        nativeState.playNext = [];
        break;
      }
      case COMMANDS.SET_SMART_NEXT: {
        if (!nativeState.smartQueueEnabled) break;
        const current = currentItem();
        if (
          payload.forTrackId &&
          String(payload.forTrackId) !== String(current?.id ?? "")
        ) {
          break;
        }
        nativeState.smartNext = item;
        break;
      }
      case COMMANDS.SET_SMART_QUEUE_ENABLED: {
        nativeState.smartQueueEnabled = Boolean(payload.enabled);
        if (!nativeState.smartQueueEnabled) {
          nativeState.smartNext = null;
          nativeState.smartHistory = [];
        }
        break;
      }
      case COMMANDS.SET_REPEAT_MODE: {
        nativeState.repeatMode =
          payload.mode === "one" || payload.mode === "off"
            ? payload.mode
            : "queue";
        break;
      }
      case COMMANDS.SET_QUEUE_LOOP_ALLOWED: {
        nativeState.queueRepeatAllowed = Boolean(payload.allowed);
        break;
      }
      case COMMANDS.PLAY: {
        if (!currentItem()) break;
        if (nativeState.hasEnded) {
          nativeState.hasEnded = false;
          nativeState.positionMs = 0;
        }
        nativeState.playWhenReady = true;
        nativeState.isPlaying = true;
        nativeState.isStopped = false;
        break;
      }
      case COMMANDS.PAUSE: {
        nativeState.playWhenReady = false;
        nativeState.isPlaying = false;
        break;
      }
      case COMMANDS.TOGGLE: {
        if (nativeState.playWhenReady && !nativeState.hasEnded) {
          nativeState.playWhenReady = false;
          nativeState.isPlaying = false;
        } else if (currentItem()) {
          nativeState.hasEnded = false;
          nativeState.playWhenReady = true;
          nativeState.isPlaying = true;
        }
        break;
      }
      case COMMANDS.NEXT: {
        performNext();
        break;
      }
      case COMMANDS.PREVIOUS: {
        performPrevious();
        break;
      }
      case COMMANDS.SEEK_TO: {
        if (!currentItem()) break;
        let position = Math.max(0, Number(payload.positionMs) || 0);
        const duration = currentDurationMs();
        if (duration > 0 && position > duration) position = duration;
        nativeState.positionMs = position;
        if (nativeState.hasEnded) nativeState.hasEnded = false;
        break;
      }
      case COMMANDS.SET_PLAYBACK_RATE: {
        const rate = Number(payload.rate);
        if (Number.isFinite(rate) && rate > 0) {
          nativeState.playbackRate = Math.min(4, Math.max(0.25, rate));
        }
        break;
      }
      case COMMANDS.SET_SLEEP_TIMER: {
        const end = payload.endMs == null ? null : Number(payload.endMs);
        nativeState.timerEndMs =
          end != null && Number.isFinite(end) && end > 0 ? end : null;
        break;
      }
      case COMMANDS.CLEAR_PLAYBACK: {
        clearNativeState();
        break;
      }
      case COMMANDS.REMOVE_QUEUE: {
        const ids = new Set(
          (payload.ids || []).map((value) => String(value)),
        );
        const current = currentItem();
        const currentRemoved = Boolean(current && ids.has(current.id));
        const oldQueue = nativeState.queue;
        const oldIndex = nativeState.currentIndex;
        const hadOverride = Boolean(nativeState.overrideKind);
        const oldKind = nativeState.overrideKind;
        const removedMainBefore = oldQueue
          .slice(0, Math.max(0, hadOverride ? oldIndex + 1 : oldIndex))
          .filter((entry) => ids.has(entry.id)).length;
        const newQueue = oldQueue.filter((entry) => !ids.has(entry.id));
        const removedBeforeOrAtAnchor = oldQueue
          .slice(0, Math.max(0, oldIndex + 1))
          .filter((entry) => ids.has(entry.id)).length;
        nativeState.playNext = nativeState.playNext.filter(
          (entry) => !ids.has(entry.id),
        );
        nativeState.smartHistory = nativeState.smartHistory.filter(
          (entry) => !ids.has(entry.id),
        );
        if (nativeState.smartNext && ids.has(nativeState.smartNext.id)) {
          nativeState.smartNext = null;
        }

        if (!hadOverride) {
          if (currentRemoved) {
            if (newQueue.length > 0) {
              const nextOrdinal = Math.max(
                0,
                Math.min(
                  oldIndex - removedMainBefore,
                  newQueue.length - 1,
                ),
              );
              nativeState.queue = newQueue;
              const wasPlaying =
                nativeState.playWhenReady && !nativeState.hasEnded;
              transitionToMain(nextOrdinal);
              nativeState.isPlaying = Boolean(wasPlaying);
              nativeState.hasEnded = false;
            } else {
              nativeState.queue = newQueue;
              clearNativeState();
            }
          } else {
            nativeState.queue = newQueue;
            nativeState.currentIndex =
              oldIndex >= 0
                ? Math.max(
                    0,
                    Math.min(oldIndex - removedMainBefore, newQueue.length - 1),
                  )
                : -1;
            nativeState.current =
              nativeState.currentIndex >= 0
                ? clone(newQueue[nativeState.currentIndex])
                : null;
          }
          break;
        }

        nativeState.queue = newQueue;
        nativeState.currentIndex = Math.max(
          -1,
          oldIndex - removedBeforeOrAtAnchor,
        );
        if (currentRemoved) {
          if (
            oldKind === "playNext" &&
            nativeState.playNext.length > 0
          ) {
            const next = nativeState.playNext.shift();
            startOverride(next, "playNext");
            nativeState.isPlaying = Boolean(nativeState.playWhenReady);
          } else if (newQueue.length > 0) {
            const target = Math.min(
              Math.max(nativeState.currentIndex + 1, 0),
              newQueue.length - 1,
            );
            transitionToMain(target);
            nativeState.isPlaying = Boolean(nativeState.playWhenReady);
          } else if (
            oldKind === "smart" &&
            nativeState.smartQueueEnabled &&
            nativeState.smartNext
          ) {
            const next = nativeState.smartNext;
            nativeState.smartNext = null;
            startOverride(next, "smart");
            nativeState.isPlaying = Boolean(nativeState.playWhenReady);
          } else {
            clearNativeState();
          }
        }
        break;
      }
      default:
        break;
    }
    touch();
    const snapshot = buildSnapshot();
    commands.push({ action, payload: clone(payload), snapshot });
    return snapshot;
  };

  const sendCommand = async (action, payload = {}) => {
    return dispatchCommand(action, payload);
  };

  const emitSnapshot = (patch = {}) => {
    applySnapshotPatch(patch);
    touch();
    return emitState();
  };

  const emitRawSnapshot = (snapshot) => {
    for (const listener of Array.from(stateListeners)) {
      listener(snapshot);
    }
  };

  const emitEnded = (patch = {}) => {
    nativeState.hasEnded = true;
    nativeState.isPlaying = false;
    nativeState.playWhenReady = true;
    nativeState.isStopped = false;
    nativeState.isBuffering = false;
    nativeState.meta = nativeState.meta;
    const emitted = emitSnapshot({ ...patch, isPlaying: false, hasEnded: true });
    return emitted;
  };

  const emitProgress = (progress = {}) => {
    const durationMs = currentDurationMs();
    const event = {
      positionMs: Math.max(0, Number(nativeState.positionMs) || 0),
      bufferedPositionMs: Math.max(0, Number(nativeState.bufferedPositionMs) || 0),
      durationMs: durationMs || null,
      isPlaying: Boolean(
        currentItem() && nativeState.playWhenReady && !nativeState.hasEnded,
      ),
      isBuffering: Boolean(nativeState.isBuffering),
      playbackState: nativeState.hasEnded ? 4 : 3,
      currentIndex: nativeState.currentIndex,
      updatedAtMs: updatedAtMs + 1,
      ...progress,
    };
    for (const listener of Array.from(progressListeners)) {
      listener(event);
    }
    return event;
  };

  const subscribe = (listener) => {
    stateListeners.add(listener);
    return () => stateListeners.delete(listener);
  };
  const subscribeProgress = (listener) => {
    progressListeners.add(listener);
    return () => progressListeners.delete(listener);
  };

  const nativeAudio = {
    musicCommands: COMMANDS,
    toNativeMusicItem: toNativeItem,
    toNativeMusicItems: (tracks) =>
      (tracks || []).map(toNativeItem).filter(Boolean),
    nativeMusicItemToTrack: fromNativeItem,
    connectNativeMusic: async () => true,
    sendNativeMusicCommand: async (action, payload = {}) =>
      dispatchCommand(action, payload),
    subscribeNativePlaybackState: (listener) => subscribe(listener),
    subscribeNativePlaybackProgress: (listener) =>
      subscribeProgress(listener),
    ensureBackgroundAudioMode: async () => true,
    isNativeMusicAvailable: () => true,
  };

  return {
    audioEngine: nativeAudio,
    commands,
    sendCommand,
    dispatchCommand,
    snapshot: buildSnapshot,
    emitSnapshot,
    emitRawSnapshot,
    emitEnded,
    emitProgress,
    subscribe,
    subscribeProgress,
    getState: () => nativeState,
    clearCommands: () => {
      commands.length = 0;
    },
  };
};

const createZustandStub = () => {
  const create = (creator) => {
    let state;
    const listeners = new Set();
    const getState = () => state;
    const setState = (partial, replace = false) => {
      const next =
        typeof partial === "function" ? partial(state) : partial;
      if (next === undefined || next === state) return;
      const nextState = replace ? next : { ...state, ...next };
      if (Object.is(nextState, state)) return;
      state = nextState;
      for (const listener of Array.from(listeners)) listener(state);
    };
    const subscribe = (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    };
    const api = { getState, setState, subscribe, destroy: () => listeners.clear() };
    state = creator(setState, getState, api);
    const hook = (selector) => {
      const snapshot = state;
      return typeof selector === "function"
        ? selector(snapshot)
        : snapshot;
    };
    hook.getState = getState;
    hook.setState = setState;
    hook.subscribe = subscribe;
    hook.destroy = api.destroy;
    return hook;
  };
  return { create };
};

export const flushAsync = async (turns = 6) => {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
  await new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
};

export const createPlayerStoreHarness = async (options = {}) => {
  const backend = createNativeMusicMock(options.native || {});
  const services = {
    smartPreference: Boolean(options.smartPreference),
    savedSessions: [],
    widgetCalls: [],
    resetLyricsCalls: 0,
    lyricsCalls: [],
    downloadedSongsImpl:
      options.getDownloadedSongs || (async () => options.downloadedSongs || []),
    localInfoImpl:
      options.getLocalSongInfo ||
      (async (id) => options.localInfo?.[id] || null),
    suggestedNextImpl:
      options.fetchSuggestedNext || (async () => []),
    lyricsImpl: options.getLyricsForTrack || (async () => null),
    downloadingPlaylists: options.downloadingPlaylists || {},
    queryData: options.queryData || null,
    storageValues: new Map(),
  };

  const storageStub = {
    getSmartQueueEnabled: () => services.smartPreference,
    setSmartQueueEnabled: (enabled) => {
      services.smartPreference = Boolean(enabled);
    },
    saveLastPlaybackSession: (session) => {
      services.savedSessions.push(session);
    },
    storage: {
      set: (key, value) => services.storageValues.set(key, value),
      delete: (key) => services.storageValues.delete(key),
      getString: (key) => services.storageValues.get(key),
    },
  };

  const appStateStub = {
    useDownloadStatus: {
      getState: () => ({
        downloadingPlaylists: services.downloadingPlaylists,
      }),
    },
    useStatus: {
      getState: () => ({
        resetShowLyrics: () => {
          services.resetLyricsCalls += 1;
        },
      }),
    },
  };

  const downloadStub = {
    getDownloadedSongs: (...args) => services.downloadedSongsImpl(...args),
    getLocalSongInfo: (...args) => services.localInfoImpl(...args),
  };

  const lyricsStub = {
    getLyricsForTrack: (...args) => {
      services.lyricsCalls.push(args);
      return services.lyricsImpl(...args);
    },
  };

  const queryClientStub = {
    default: {
      getQueryData: (key) => {
        if (!services.queryData) return undefined;
        if (typeof services.queryData.getQueryData === "function") {
          return services.queryData.getQueryData(key);
        }
        return services.queryData[JSON.stringify(key)];
      },
      getQueriesData: () => [],
    },
  };

  const requireStub = (id) => {
    if (id === "@services/widgetService") {
      return {
        updateMusicWidgetSnapshot: (...args) => {
          services.widgetCalls.push(args);
        },
      };
    }
    if (id === "@controllers/song.controller.js") {
      return {
        fetchSuggestedNext: (...args) =>
          services.suggestedNextImpl(...args),
      };
    }
    throw new Error(`Unexpected test require: ${id}`);
  };

  const storePath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../../src/store/player.js",
  );

  const storeModule = await loadPlayerModule(
    storePath,
    {
      zustand: createZustandStub(),
      "@services/storage.js": storageStub,
      "@store/appState.store.js": appStateStub,
      "@services/downloads/downloadService": downloadStub,
      "@services/lyricsService.js": lyricsStub,
      "@services/queryClient": queryClientStub,
      "../player/audioEngine.js": backend.audioEngine,
    },
    { globals: { require: requireStub } },
  );

  const usePlayer = storeModule.usePlayer;
  const useProgress = storeModule.useProgress;

  const waitFor = async (predicate, { attempts = 40 } = {}) => {
    for (let i = 0; i < attempts; i += 1) {
      if (predicate()) return true;
      await flushAsync(2);
    }
    return Boolean(predicate());
  };

  await waitFor(() => usePlayer.getState()._nativeRevision !== null);

  const harness = {
    store: usePlayer,
    getState: () => usePlayer.getState(),
    useProgress,
    backend,
    services,
    ensureBackgroundAudioMode: storeModule.ensureBackgroundAudioMode,
    commands: backend.commands,
    clearCommands: backend.clearCommands,
    actions: () =>
      backend.commands.map((entry) => ({
        action: entry.action,
        payload: entry.payload,
      })),
    lastCommand: () => backend.commands[backend.commands.length - 1],
    flush: flushAsync,
    waitFor,
    setSuggestedNext: (fn) => {
      services.suggestedNextImpl = fn;
    },
    setDownloadedSongs: (fn) => {
      services.downloadedSongsImpl = fn;
    },
    setLocalInfo: (fn) => {
      services.localInfoImpl = fn;
    },
    setLyrics: (fn) => {
      services.lyricsImpl = fn;
    },
  };
  await flushAsync();
  return harness;
};
