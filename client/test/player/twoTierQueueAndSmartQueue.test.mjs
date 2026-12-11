import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { loadPlayerModule } from "./helpers/loadPlayerModule.mjs";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(testDir, "../../src");

const trackNormalizerPath = path.join(srcDir, "player/trackNormalizer.js");
const queueManagerPath = path.join(srcDir, "player/queueManager.js");
const audioEnginePath = path.join(srcDir, "player/audioEngine.js");
const playlistUtilsPath = path.join(srcDir, "utils/playlistUtils.js");
const storagePath = path.join(srcDir, "services/storage.js");
const songControllerPath = path.join(srcDir, "controllers/song.controller.js");
const playerStorePath = path.join(srcDir, "store/player.js");

const noop = () => {};

const loadNormalizer = async (localInfoMap = {}) =>
  loadPlayerModule(trackNormalizerPath, {
    "@services/downloads/downloadService": {
      getDownloadedSongs: async () => [],
      getLocalSongInfo: async (id) => localInfoMap[id] || null,
    },
    "@services/lyricsService.js": {
      getLyricsForTrack: async () => null,
    },
    "./audioEngine.js": {
      appendSources: noop,
      setLoopMode: noop,
      swapSourceAt: noop,
    },
  });

const loadQueueManager = async (overrides = {}) => {
  const appendedNative = [];
  const loopModes = [];
  const seekCalls = [];
  const playCalls = [];
  const nextCalls = [];
  const prevCalls = [];

  const audioEngine = {
    appendSources: (_player, tracks) => appendedNative.push(...tracks),
    destroyPlaylistPlayer: noop,
    isSameMetadataTrackKey: () => false,
    next: (player) => nextCalls.push(player),
    play: (player) => playCalls.push(player),
    previous: (player) => prevCalls.push(player),
    reconcileNativeTail: noop,
    removeSourcesAtIndices: noop,
    seekTo: (_player, seconds) => seekCalls.push(seconds),
    setLoopMode: (_player, mode) => loopModes.push(mode),
    updateLockScreenMetadataIfChanged: () => ({ activated: false }),
    ...overrides.audioEngine,
  };

  const localInfoMap = overrides.localInfoMap || {};
  const normalizerStub = {
    fetchAppendedLocalTracks: async () => null,
    getTrackId: (track) => track?._id || track?.id,
    normalizeTracks: async (tracks) =>
      tracks.map((t) => ({
        ...t,
        metadata: t.metadata || {
          title: t.title,
          artists: t.artist ? [t.artist] : [],
        },
      })),
    ...overrides.trackNormalizer,
  };

  const mod = await loadPlayerModule(queueManagerPath, {
    "@services/downloads/downloadService": {
      getDownloadedSongs: overrides.getDownloadedSongs || (async () => []),
      getLocalSongInfo: async (id) => localInfoMap[id] || null,
    },
    "@services/queryClient": { default: {} },
    "@services/storage.js": { saveLastPlaybackSession: noop },
    "@store/appState.store.js": {
      useDownloadStatus: {
        getState: () => ({
          downloadingPlaylists: overrides.downloadingPlaylists || {},
        }),
      },
    },
    "./audioEngine.js": audioEngine,
    "./trackNormalizer.js": normalizerStub,
  });

  return {
    mod,
    appendedNative,
    loopModes,
    seekCalls,
    playCalls,
    nextCalls,
    prevCalls,
  };
};

const createHarness = (stateOverrides = {}) => {
  let state = {
    currentTrackIndex: 0,
    queue: [
      { id: "a", title: "Track A", url: "https://a" },
      { id: "b", title: "Track B", url: "https://b" },
      { id: "c", title: "Track C", url: "https://c" },
    ],
    playNextQueue: [],
    isPlayingFromPlayNext: false,
    _isPlayNextNativePlayer: false,
    smartQueueEnabled: false,
    repeatMode: "off",
    playlistControllers: {},
    currentPlaylistId: "HOME",
    player: { id: "native-player" },
    currentTrack: { id: "a", title: "Track A", url: "https://a" },
    currentTrackId: "a",
    isPlaying: true,
    isStopped: false,
    isLocalPlaylist: false,
    hasEnded: false,
    ...stateOverrides,
  };

  const playedIndices = [];
  const playedPlayNextTracks = [];
  let loopSyncCount = 0;

  const getState = () => state;
  const setState = (update) => {
    const patch = typeof update === "function" ? update(state) : update;
    if (!patch || patch === state) return;
    state = { ...state, ...patch };
  };

  return {
    getState,
    setState,
    playByIndex: async (index) => {
      playedIndices.push(index);
      const target = state.queue[index];
      setState({
        currentTrackIndex: index,
        currentTrack: target,
        currentTrackId: target?._id || target?.id || null,
        isPlayingFromPlayNext: false,
        _isPlayNextNativePlayer: false,
        isPlaying: true,
        isStopped: false,
        hasEnded: false,
      });
    },
    playPlayNextTrack: async (track) => {
      playedPlayNextTracks.push(track);
      setState({
        currentTrack: track,
        currentTrackId: track?._id || track?.id || null,
        isPlayingFromPlayNext: true,
        _isPlayNextNativePlayer: true,
        isPlaying: true,
        isStopped: false,
        hasEnded: false,
      });
    },
    syncLoopMode: () => {
      loopSyncCount += 1;
    },
    getLoopSyncCount: () => loopSyncCount,
    getEffectiveLoopModeFn: () => "none",
    playedIndices,
    playedPlayNextTracks,
  };
};

test("normalizeTrack preserves lightweight metadata and builds lockscreen fallbacks", async () => {
  const { normalizeTrack } = await loadNormalizer({
    legacy1: { localUrl: "file:///legacy1.mp3", localVideoUrl: null },
  });
  const { formatLockScreenMetadata } = await loadPlayerModule(audioEnginePath, {
    "expo-audio": { createAudioPlaylist: noop, setAudioModeAsync: noop },
  });

  // Rich backend track retains lightweight fields and strips heavy ones
  const normalizedRich = await normalizeTrack({
    _id: "rich1",
    title: "Uyire",
    artist: "Hariharan",
    url: "https://cdn/uyire.mp3",
    metadata: {
      title: "Uyire",
      artists: ["Hariharan", "K.S. Chithra"],
      album_or_movie: "Bombay",
      language: "Tamil",
      release_year: 1995,
      decade: "1990s",
      genre: "Melody",
      moods: ["Romantic"],
      activities: ["Bedtime"],
      similar_tracks: ["Heavy track array"],
      similarTracks: ["Another heavy field"],
    },
  });

  assert.equal(normalizedRich.metadata.album_or_movie, "Bombay");
  assert.deepEqual(Array.from(normalizedRich.metadata.artists), [
    "Hariharan",
    "K.S. Chithra",
  ]);
  assert.deepEqual(Array.from(normalizedRich.metadata.moods), ["Romantic"]);
  assert.equal("similar_tracks" in normalizedRich.metadata, false);
  assert.equal("similarTracks" in normalizedRich.metadata, false);

  const richLock = formatLockScreenMetadata(normalizedRich);
  assert.equal(richLock.artist, "Hariharan, K.S. Chithra");
  assert.equal(richLock.albumTitle, "Bombay");

  // Legacy / downloaded song without metadata gets safe fallback fields
  const normalizedLegacy = await normalizeTrack({
    _id: "legacy1",
    title: "Harimuraleeravam",
    artist: "K.J. Yesudas, Chorus",
    album: "Aaram Thampuran",
    lang: "ml",
    url: "https://cdn/legacy1.mp3",
    metadata: null,
  });

  assert.equal(normalizedLegacy.isLocal, true);
  assert.equal(normalizedLegacy.url, "file:///legacy1.mp3");
  assert.equal(normalizedLegacy.metadata.title, "Harimuraleeravam");
  assert.deepEqual(Array.from(normalizedLegacy.metadata.artists), [
    "K.J. Yesudas",
    "Chorus",
  ]);
  assert.equal(normalizedLegacy.metadata.album_or_movie, "Aaram Thampuran");
  assert.equal(normalizedLegacy.metadata.language, "ml");

  const legacyLock = formatLockScreenMetadata(normalizedLegacy);
  assert.equal(legacyLock.artist, "K.J. Yesudas, Chorus");
  assert.equal(legacyLock.albumTitle, "Aaram Thampuran");
});

test("addToPlayNext appends FIFO without mutating main queue, deduplicates, and plays immediately when idle", async () => {
  const { mod } = await loadQueueManager();

  // Active playback: appends FIFO & deduplicates without mutating queue or currentTrackIndex
  const active = createHarness({
    currentTrackIndex: 0,
    queue: [
      { id: "a", title: "A", url: "https://a" },
      { id: "b", title: "B", url: "https://b" },
    ],
  });

  const res1 = await mod.addToPlayNext({
    track: { id: "x", title: "X", url: "https://x" },
    ...active,
  });
  const resDup = await mod.addToPlayNext({
    track: { id: "x", title: "X", url: "https://x" },
    ...active,
  });
  const res2 = await mod.addToPlayNext({
    track: { id: "y", title: "Y", url: "https://y" },
    ...active,
  });

  assert.equal(res1.added, true);
  assert.equal(res1.startedPlayback, false);
  assert.equal(resDup.added, false);
  assert.equal(res2.added, true);
  assert.deepEqual(
    Array.from(active.getState().playNextQueue, (t) => t.id),
    ["x", "y"],
  );
  assert.deepEqual(
    Array.from(active.getState().queue, (t) => t.id),
    ["a", "b"],
  );
  assert.equal(active.getState().currentTrackIndex, 0);
  assert.equal(active.getLoopSyncCount(), 2);

  // Idle player: starts playing immediately
  const idle = createHarness({
    player: null,
    currentTrack: null,
    currentTrackId: null,
    currentTrackIndex: -1,
    queue: [],
    isPlaying: false,
    isStopped: true,
  });
  const resIdle = await mod.addToPlayNext({
    track: { id: "z", title: "Z", url: "https://z" },
    ...idle,
  });

  assert.equal(resIdle.added, true);
  assert.equal(resIdle.startedPlayback, true);
  assert.equal(idle.playedPlayNextTracks.length, 1);
  assert.equal(idle.getState().currentTrackId, "z");
  assert.equal(idle.getState().isPlayingFromPlayNext, true);
  assert.deepEqual(Array.from(idle.getState().playNextQueue), []);
  assert.deepEqual(Array.from(idle.getState().queue), []);
});

test("two-tier next/prev, repeat-one, natural end, and peekNext preserve main queue anchor", async () => {
  const { mod, seekCalls, playCalls } = await loadQueueManager();
  const { getAdjacentTracks } = await loadPlayerModule(playlistUtilsPath, {});

  const harness = createHarness({
    currentTrackIndex: 0,
    playNextQueue: [
      { id: "x", title: "X", url: "https://x" },
      { id: "y", title: "Y", url: "https://y" },
    ],
  });

  // Swipe preview peeks playNextQueue[0] when repeatMode !== "one"
  assert.equal(mod.peekNext(harness.getState()).id, "x");
  assert.equal(getAdjacentTracks(harness.getState()).nextTrack.id, "x");

  // Repeat-one overrides playNextQueue
  harness.setState({ repeatMode: "one" });
  assert.equal(mod.peekNext(harness.getState()), null);
  await mod.advanceNextTrack(harness);
  assert.deepEqual(seekCalls, [0]);
  assert.equal(playCalls.length, 1);
  assert.equal(harness.getState().playNextQueue.length, 2);

  // Resume normal mode and shift X -> keeps currentTrackIndex at 0 (A)
  harness.setState({ repeatMode: "off" });
  await mod.advanceNextTrack(harness);
  assert.equal(harness.getState().currentTrackId, "x");
  assert.equal(harness.getState().isPlayingFromPlayNext, true);
  assert.equal(harness.getState().currentTrackIndex, 0);
  assert.deepEqual(
    Array.from(harness.getState().playNextQueue, (t) => t.id),
    ["y"],
  );
  assert.deepEqual(
    Array.from(harness.getState().queue, (t) => t.id),
    ["a", "b", "c"],
  );

  // Swipe previews while X plays: next is Y, prev is anchor A (queue[0])
  assert.equal(getAdjacentTracks(harness.getState()).nextTrack.id, "y");
  assert.equal(getAdjacentTracks(harness.getState()).prevTrack.id, "a");

  // skipPrevious from X returns to queue[0] (A)
  await mod.advancePrevTrack(harness);
  assert.deepEqual(harness.playedIndices, [0]);
  assert.equal(harness.getState().isPlayingFromPlayNext, false);
  assert.equal(harness.getState().currentTrackId, "a");
  assert.deepEqual(
    Array.from(harness.getState().playNextQueue, (t) => t.id),
    ["y"],
  );

  // If native A->B transition fires while Y is in playNextQueue, executeTrackTransition diverts to Y
  mod.executeTrackTransition({
    currentIndex: 1,
    ...harness,
    setProgress: noop,
    resetShowLyrics: noop,
    updateWidget: noop,
    loadTrackLyrics: noop,
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(harness.getState().currentTrackId, "y");
  assert.equal(harness.getState().isPlayingFromPlayNext, true);
  assert.equal(harness.getState().currentTrackIndex, 0);
  assert.equal(harness.getState().playNextQueue.length, 0);

  // Natural end while playing Y advances into main queue[currentTrackIndex + 1] (B at index 1)
  const handled = await mod.handleNaturalQueueEnd({
    status: { didJustFinish: true, loop: "none" },
    state: harness.getState(),
    ...harness,
  });
  assert.equal(handled, true);
  assert.deepEqual(harness.playedIndices, [0, 1]);
  assert.equal(harness.getState().isPlayingFromPlayNext, false);
  assert.equal(harness.getState().currentTrackIndex, 1);
  assert.equal(harness.getState().currentTrackId, "b");
});

test("storage persists smartQueueEnabled defaulting to false and controller calls suggest-next", async () => {
  const storeMap = new Map();
  const mmkvStub = {
    MMKV: class {
      getString(k) {
        return storeMap.get(k);
      }
      getNumber(k) {
        return storeMap.get(k);
      }
      getBoolean(k) {
        return storeMap.get(k);
      }
      set(k, v) {
        storeMap.set(k, v);
      }
      delete(k) {
        storeMap.delete(k);
      }
      trim() {}
      get size() {
        return 0;
      }
    },
  };

  const storageMod = await loadPlayerModule(storagePath, {
    "react-native-mmkv": mmkvStub,
  });

  assert.equal(storageMod.getSmartQueueEnabled(), false);
  storageMod.setSmartQueueEnabled(true);
  assert.equal(storageMod.getSmartQueueEnabled(), true);
  storageMod.setSmartQueueEnabled(false);
  assert.equal(storageMod.getSmartQueueEnabled(), false);

  const requests = [];
  const songControllerMod = await loadPlayerModule(songControllerPath, {
    "@services/axios": {
      default: {
        get: async (url, config) => {
          requests.push({ url, config });
          return {
            data: {
              songs: [{ _id: "s2", title: "Next Hit", url: "https://s2" }],
            },
          };
        },
      },
    },
    "@store/player": { usePlayer: { getState: () => ({ appendToQueue: noop }) } },
  });

  const songs = await songControllerMod.fetchSuggestedNext("song/1", [
    "ex1",
    "",
    "ex2",
  ]);
  assert.equal(songs.length, 1);
  assert.equal(requests[0].url, "/api/songs/song%2F1/suggest-next");
  assert.equal(requests[0].config.params.exclude, "ex1,ex2");
});

test("smartQueueEnabled gate controls automatic fetchSuggestedNext, in-flight sharing, and deduplication", async () => {
  const { mod, appendedNative } = await loadQueueManager();
  let fetchCalls = 0;
  let capturedExclude = null;

  // 1. Disabled by default -> does not fetch
  const disabledHarness = createHarness({
    smartQueueEnabled: false,
    repeatMode: "off",
    currentTrackIndex: 2,
  });
  const didRunDisabled = await mod.fetchSuggestedNextIfNeeded({
    ...disabledHarness,
    fetchSuggestedNext: async () => {
      fetchCalls += 1;
      return [];
    },
  });
  assert.equal(didRunDisabled, false);
  assert.equal(fetchCalls, 0);

  // 2. Blocked when repeatMode === "queue" or playNextQueue is non-empty or pagination remains
  for (const overrides of [
    { smartQueueEnabled: true, repeatMode: "queue", currentTrackIndex: 2 },
    {
      smartQueueEnabled: true,
      repeatMode: "off",
      currentTrackIndex: 2,
      playNextQueue: [{ id: "x", url: "https://x" }],
    },
    {
      smartQueueEnabled: true,
      repeatMode: "off",
      currentTrackIndex: 2,
      playlistControllers: { HOME: { getHasNextPage: () => true } },
    },
  ]) {
    const h = createHarness(overrides);
    const ran = await mod.fetchSuggestedNextIfNeeded({
      ...h,
      fetchSuggestedNext: async () => {
        fetchCalls += 1;
        return [];
      },
    });
    assert.equal(ran, false);
    assert.equal(fetchCalls, 0);
  }

  // 3. Enabled near queue end -> shares single in-flight request, excludes recently played + queue IDs, deduplicates
  mod.clearSmartQueueTracking();
  mod.recordRecentlyPlayedId("recent-9");

  let resolveSuggestions;
  const enabledHarness = createHarness({
    smartQueueEnabled: true,
    repeatMode: "off",
    currentTrackIndex: 1, // len 3, 3 - 1 <= 3
  });

  const sharedFetch = (seedId, excludeIds) => {
    fetchCalls += 1;
    capturedExclude = { seedId, excludeIds };
    return new Promise((resolve) => {
      resolveSuggestions = resolve;
    });
  };

  const p1 = mod.fetchSuggestedNextIfNeeded({
    ...enabledHarness,
    fetchSuggestedNext: sharedFetch,
  });
  const p2 = mod.fetchSuggestedNextIfNeeded({
    ...enabledHarness,
    fetchSuggestedNext: sharedFetch,
  });
  assert.equal(fetchCalls, 1);

  resolveSuggestions([
    { _id: "recent-9", title: "Recently Played Dup", url: "https://r9" },
    { _id: "b", title: "In Queue Dup", url: "https://b" },
    {
      _id: "sug-1",
      title: "Suggested 1",
      artist: "A.R. Rahman",
      url: "https://s1",
    },
    {
      _id: "sug-1",
      title: "Suggested 1 Batch Dup",
      url: "https://s1",
    },
  ]);

  assert.equal(await p1, true);
  assert.equal(await p2, true);
  assert.equal(capturedExclude.seedId, "c");
  assert.ok(capturedExclude.excludeIds.includes("recent-9"));
  assert.ok(capturedExclude.excludeIds.includes("a"));
  assert.ok(capturedExclude.excludeIds.includes("b"));
  assert.equal(capturedExclude.excludeIds.includes("c"), false);
  assert.deepEqual(
    Array.from(enabledHarness.getState().queue, (t) => t._id || t.id),
    ["a", "b", "c", "sug-1"],
  );
  assert.equal(appendedNative.length, 1);
  assert.deepEqual(Array.from(appendedNative[0].metadata.artists), ["A.R. Rahman"]);

  // 4. Boundary advanceNextTrack with smartQueueEnabled triggers fetch and plays appended track
  const boundaryHarness = createHarness({
    currentTrackIndex: 2,
    smartQueueEnabled: true,
    repeatMode: "off",
  });
  await mod.advanceNextTrack({
    ...boundaryHarness,
    fetchSuggestedNext: async () => [
      { _id: "sug-2", title: "Boundary Suggested", url: "https://s2" },
    ],
  });
  assert.deepEqual(boundaryHarness.playedIndices, [3]);
  assert.equal(boundaryHarness.getState().currentTrackId, "sug-2");
});

test("player store exposes playNextQueue, addToPlayNext, smartQueueEnabled, toggleSmartQueue, and peekNext", () => {
  const playerStoreSource = fs.readFileSync(playerStorePath, "utf8");
  assert.ok(playerStoreSource.includes("playNextQueue: []"));
  assert.ok(playerStoreSource.includes("isPlayingFromPlayNext: false"));
  assert.ok(
    playerStoreSource.includes("smartQueueEnabled: getSmartQueueEnabled()"),
  );
  assert.ok(playerStoreSource.includes("addToPlayNext: (track) =>"));
  assert.ok(playerStoreSource.includes("removeFromPlayNext: (trackId) =>"));
  assert.ok(playerStoreSource.includes("clearPlayNextQueue: () =>"));
  assert.ok(playerStoreSource.includes("toggleSmartQueue: () =>"));
  assert.ok(playerStoreSource.includes("peekNext: () => peekNextTrack(get())"));
});

test("removeFromPlayNext and clearPlayNextQueue update playNextQueue and sync loop mode cleanly", async () => {
  const { mod } = await loadQueueManager();
  const harness = createHarness({
    playNextQueue: [
      { id: "pn1", title: "PN1", url: "https://pn1" },
      { _id: "pn2", title: "PN2", url: "https://pn2" },
    ],
  });

  const removedMissing = mod.removeFromPlayNext({ trackId: "nope", ...harness });
  assert.equal(removedMissing, false);
  assert.equal(harness.getLoopSyncCount(), 0);

  const removedOne = mod.removeFromPlayNext({ trackId: "pn1", ...harness });
  assert.equal(removedOne, true);
  assert.deepEqual(
    Array.from(harness.getState().playNextQueue, (t) => t._id || t.id),
    ["pn2"],
  );
  assert.equal(harness.getLoopSyncCount(), 1);

  const cleared = mod.clearPlayNextQueue(harness);
  assert.equal(cleared, true);
  assert.deepEqual(Array.from(harness.getState().playNextQueue), []);
  assert.equal(harness.getLoopSyncCount(), 2);

  assert.equal(mod.clearPlayNextQueue(harness), false);
});
