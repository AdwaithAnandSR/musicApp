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
    detachPlaylistPlayer: noop,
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

test("smartQueueEnabled plays best smart suggest next irrespective of queue, continues chaining, and supports prev history", async () => {
  const { mod, nextCalls } = await loadQueueManager();
  const { getAdjacentTracks } = await loadPlayerModule(playlistUtilsPath, {});
  mod.clearSmartQueueTracking();

  // 1. Disabled by default -> advanceNextTrack plays queue[1], does not call fetchSuggestedNext
  let fetchCalls = 0;
  const disabledHarness = createHarness({
    smartQueueEnabled: false,
    repeatMode: "off",
    currentTrackIndex: 0,
  });
  await mod.advanceNextTrack({
    ...disabledHarness,
    fetchSuggestedNext: async () => {
      fetchCalls += 1;
      return [{ _id: "sug-0", title: "Should Ignore", url: "https://s0" }];
    },
  });
  assert.equal(fetchCalls, 0);
  assert.equal(nextCalls.length, 1);

  // 2. Smart Queue ON with remaining playlist tracks AND repeatMode="queue" -> ignores playlist/loop, picks best suggest!
  mod.clearSmartQueueTracking();
  mod.recordRecentlyPlayedId("recent-9");

  const capturedCalls = [];
  let resolveShared;
  const enabledHarness = createHarness({
    smartQueueEnabled: true,
    repeatMode: "queue", // Even though repeatMode is "queue" (app default) & B/C remain in queue
    currentTrackIndex: 0,
    playlistControllers: { HOME: { getHasNextPage: () => true } },
  });

  // Loop mode stays "none" when Smart Queue is active (unless repeat one)
  assert.equal(mod.getEffectiveLoopMode(enabledHarness.getState()), "none");
  assert.equal(
    mod.getEffectiveLoopMode({ ...enabledHarness.getState(), repeatMode: "one" }),
    "single",
  );

  // Concurrent resolveSmartSuggestionsForTrack shares one fetch and skips only recent/playNext, NOT main queue "b"
  const sharedFetch = (seedId, excludeIds) => {
    capturedCalls.push({ seedId, excludeIds });
    return new Promise((resolve) => {
      resolveShared = resolve;
    });
  };
  const p1 = mod.resolveSmartSuggestionsForTrack({
    trackId: "a",
    ...enabledHarness,
    fetchSuggestedNext: sharedFetch,
  });
  const p2 = mod.resolveSmartSuggestionsForTrack({
    trackId: "a",
    ...enabledHarness,
    fetchSuggestedNext: sharedFetch,
  });
  assert.equal(capturedCalls.length, 1);
  assert.ok(capturedCalls[0].excludeIds.includes("recent-9"));
  // Main queue "b" is NOT excluded because Smart Queue is independent of playlist/queue
  assert.equal(capturedCalls[0].excludeIds.includes("b"), false);

  resolveShared([
    { _id: "recent-9", title: "Already Heard", url: "https://r9" },
    { _id: "s1", title: "Best Match S1", artist: "A.R. Rahman", url: "https://s1" },
    { _id: "s1-alt", title: "Second Best S1 Alt", url: "https://s1alt" },
  ]);

  const res1 = await p1;
  await p2;
  assert.equal(res1.nextTrack._id, "s1");
  assert.equal(enabledHarness.getState().smartNextTrack._id, "s1");
  assert.equal(enabledHarness.getState().smartSuggestionsSeedId, "a");
  assert.equal(mod.peekNext(enabledHarness.getState())._id, "s1");
  assert.equal(getAdjacentTracks(enabledHarness.getState()).nextTrack._id, "s1");

  // 3. Advancing next from A plays S1 immediately via playPlayNextTrack without touching queue/currentTrackIndex
  await mod.advanceNextTrack({
    ...enabledHarness,
    fetchSuggestedNext: sharedFetch,
  });
  assert.equal(enabledHarness.getState().currentTrackId, "s1");
  assert.equal(enabledHarness.getState().isPlayingFromPlayNext, true);
  assert.equal(enabledHarness.getState().currentTrackIndex, 0);
  assert.deepEqual(
    Array.from(enabledHarness.getState().queue, (t) => t.id),
    ["a", "b", "c"],
  );

  // 4. Chain continues: from S1, natural finish picks best match S2 seeded by S1
  const handledEnd = await mod.handleNaturalQueueEnd({
    status: { didJustFinish: true, loop: "none" },
    state: enabledHarness.getState(),
    ...enabledHarness,
    fetchSuggestedNext: async (seedId, excludeIds) => {
      assert.equal(seedId, "s1");
      assert.ok(excludeIds.includes("a"));
      return [{ _id: "s2", title: "Chained Best S2", url: "https://s2" }];
    },
  });
  assert.equal(handledEnd, true);
  assert.equal(enabledHarness.getState().currentTrackId, "s2");
  assert.equal(enabledHarness.getState().smartHistory.length, 1);
  assert.equal(enabledHarness.getState().smartHistory[0]._id, "s1");
  assert.equal(getAdjacentTracks(enabledHarness.getState()).prevTrack._id, "s1");

  // 5. Prev walks backward S2 -> S1 -> queue[0] (A)
  await mod.advancePrevTrack(enabledHarness);
  assert.equal(enabledHarness.getState().currentTrackId, "s1");
  assert.equal(enabledHarness.getState().smartHistory.length, 0);
  await mod.advancePrevTrack(enabledHarness);
  assert.equal(enabledHarness.getState().currentTrackId, "a");
  assert.equal(enabledHarness.getState().isPlayingFromPlayNext, false);

  // 6. Revisiting "a" auto-picks next unplayed cached match ("s1-alt") without re-fetching,
  // and fresh seed ("b") diverts native transition to Smart Queue while explicit jump honors _explicitSkipToIndex
  enabledHarness.setState({ smartQueueEnabled: true, currentTrackIndex: 0 });
  mod.executeTrackTransition({
    currentIndex: 1, // natural native advance from A
    ...enabledHarness,
    setProgress: noop,
    resetShowLyrics: noop,
    updateWidget: noop,
    loadTrackLyrics: noop,
    fetchSuggestedNext: async () => [
      { _id: "s3", title: "Intercepted Smart S3", url: "https://s3" },
    ],
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(enabledHarness.getState().currentTrackId, "s1-alt");
  assert.equal(enabledHarness.getState().isPlayingFromPlayNext, true);

  enabledHarness.setState({
    isPlayingFromPlayNext: false,
    smartHistory: [],
    currentTrackIndex: 1,
    currentTrack: { id: "b", url: "https://b" },
    currentTrackId: "b",
  });
  mod.executeTrackTransition({
    currentIndex: 2, // natural native advance from B -> intercepts for B's smart pick s3
    ...enabledHarness,
    setProgress: noop,
    resetShowLyrics: noop,
    updateWidget: noop,
    loadTrackLyrics: noop,
    fetchSuggestedNext: async () => [
      { _id: "s3", title: "Intercepted Smart S3", url: "https://s3" },
    ],
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(enabledHarness.getState().currentTrackId, "s3");
  assert.equal(enabledHarness.getState().isPlayingFromPlayNext, true);

  // Explicit user tap on track index 2 plays queue[2] directly instead of diverting
  enabledHarness.setState({
    isPlayingFromPlayNext: false,
    currentTrackIndex: 0,
    currentTrack: { id: "a", url: "https://a" },
    currentTrackId: "a",
    _explicitSkipToIndex: 2,
  });
  mod.executeTrackTransition({
    currentIndex: 2,
    ...enabledHarness,
    setProgress: noop,
    resetShowLyrics: noop,
    updateWidget: noop,
    loadTrackLyrics: noop,
    fetchSuggestedNext: async () => [],
  });
  assert.equal(enabledHarness.getState().currentTrackIndex, 2);
  assert.equal(enabledHarness.getState().currentTrackId, "c");
  assert.equal(enabledHarness.getState()._explicitSkipToIndex, null);
});

test("player store exposes playNextQueue, addToPlayNext, smartQueueEnabled, toggleSmartQueue, refreshSmartSuggestions, and peekNext", () => {
  const playerStoreSource = fs.readFileSync(playerStorePath, "utf8");
  assert.ok(playerStoreSource.includes("playNextQueue: []"));
  assert.ok(playerStoreSource.includes("smartNextTrack: null"));
  assert.ok(playerStoreSource.includes("smartSuggestions: []"));
  assert.ok(playerStoreSource.includes("smartSuggestionsSeedId: null"));
  assert.ok(playerStoreSource.includes("smartHistory: []"));
  assert.ok(playerStoreSource.includes("isPlayingFromPlayNext: false"));
  assert.ok(
    playerStoreSource.includes("smartQueueEnabled: getSmartQueueEnabled()"),
  );
  assert.ok(playerStoreSource.includes("addToPlayNext: (track) =>"));
  assert.ok(playerStoreSource.includes("removeFromPlayNext: (trackId) =>"));
  assert.ok(playerStoreSource.includes("clearPlayNextQueue: () =>"));
  assert.ok(playerStoreSource.includes("refreshSmartSuggestions: ("));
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

const createMockExpoAudio = ({
  setAudioModeAsyncImpl,
  replaceImpl,
  exposePrototypeReplace = false,
} = {}) => {
  const createdPlaylists = [];
  const createAudioPlaylist = ({ sources, loop, updateInterval }) => {
    const listeners = { playlistStatusUpdate: [], trackChanged: [] };
    const calls = {
      play: 0,
      pause: 0,
      clear: 0,
      add: [],
      replace: [],
      skipTo: [],
      destroy: 0,
      clearLockScreenControls: 0,
      setActiveForLockScreen: [],
      addedListeners: [],
      removedListeners: [],
    };
    const instance = {
      initialSources: [...sources],
      sources: [...sources],
      loop,
      updateInterval,
      calls,
      addListener: (event, cb) => {
        calls.addedListeners.push(event);
        if (!listeners[event]) listeners[event] = [];
        listeners[event].push(cb);
        return {
          remove: () => {
            calls.removedListeners.push(event);
          },
        };
      },
      emit: (event, payload) => {
        for (const cb of listeners[event] || []) {
          cb(payload);
        }
      },
      play: () => {
        calls.play += 1;
      },
      pause: () => {
        calls.pause += 1;
      },
      clear: () => {
        calls.clear += 1;
        instance.sources = [];
      },
      add: (source) => {
        calls.add.push(source);
        instance.sources.push(source);
      },
      skipTo: (idx) => {
        calls.skipTo.push(idx);
      },
      destroy: () => {
        calls.destroy += 1;
      },
      clearLockScreenControls: () => {
        calls.clearLockScreenControls += 1;
      },
      setActiveForLockScreen: (...args) => {
        calls.setActiveForLockScreen.push(args);
      },
      updateLockScreenMetadata: noop,
    };
    if (replaceImpl) {
      instance.replace = (nextSources, startIndex = 0) => {
        calls.replace.push({ count: nextSources.length, startIndex });
        const result = replaceImpl(nextSources, startIndex, instance);
        const kept =
          typeof result?.trackCount === "number"
            ? nextSources.slice(0, result.trackCount)
            : nextSources;
        instance.sources = [...kept];
        return result;
      };
    }
    createdPlaylists.push(instance);
    return instance;
  };

  const expoAudio = {
    createAudioPlaylist,
    setAudioModeAsync: setAudioModeAsyncImpl || (async () => {}),
  };
  if (exposePrototypeReplace) {
    expoAudio.AudioModule = {
      AudioPlaylist: { prototype: { replace: noop } },
    };
  }

  return {
    createdPlaylists,
    expoAudio,
  };
};

test("startPlaylistPlayback normalizes pre-seek index 0 status and ignores premature trackChanged until initialIndex settles", async () => {
  const { createdPlaylists, expoAudio } = createMockExpoAudio();
  const audioEngine = await loadPlayerModule(audioEnginePath, {
    "expo-audio": expoAudio,
  });

  const statusUpdates = [];
  const trackChanges = [];
  const tracks = [
    { id: "a", title: "A", url: "https://a" },
    { id: "b", title: "B", url: "https://b" },
    { id: "c", title: "C", url: "https://c" },
    { id: "d", title: "D", url: "https://d" },
  ];

  const result = await audioEngine.startPlaylistPlayback({
    tracks,
    initialIndex: 2,
    track: tracks[2],
    loopMode: "none",
    onStatusUpdate: (status) => statusUpdates.push(status),
    onTrackChanged: (event) => trackChanges.push(event),
  });

  assert.equal(result.started, true);
  assert.equal(result.cancelled, false);
  assert.equal(createdPlaylists.length, 1);
  const native = createdPlaylists[0];
  assert.deepEqual(Array.from(native.calls.skipTo), [2]);
  assert.equal(native.calls.play, 1);

  // Native emits initial index 0 before skipTo(2) settles -> must NOT fire transition to 0
  native.emit("trackChanged", { currentIndex: 0 });
  assert.equal(trackChanges.length, 0);

  // Pre-seek statusUpdate with index 0 & didJustFinish: true is normalized to initialIndex 2
  native.emit("playlistStatusUpdate", {
    currentIndex: 0,
    playing: true,
    didJustFinish: true,
  });
  assert.equal(statusUpdates.length, 1);
  assert.equal(statusUpdates[0].currentIndex, 2);
  assert.equal(statusUpdates[0].didJustFinish, false);

  // Once native emits trackChanged(2), initialIndex is settled without spuriously notifying store
  native.emit("trackChanged", { currentIndex: 2 });
  assert.equal(trackChanges.length, 0);

  // Subsequent natural advance to index 3 flows through normally
  native.emit("trackChanged", { currentIndex: 3 });
  assert.equal(trackChanges.length, 1);
  assert.equal(trackChanges[0].currentIndex, 3);

  audioEngine.destroyAllPlaylistPlayers({ cancelPending: true });
});

test("executeTrackTransition ignores pre-seek index 0 when _explicitSkipToIndex is pending and does not divert to Smart Queue on non-next index", async () => {
  let suggestedCalls = 0;
  const { mod } = await loadQueueManager();

  // Case 1: 3-track queue with _explicitSkipToIndex = 2 (tapped last track) receiving stale index 0
  const pendingHarness = createHarness({
    currentTrackIndex: 2,
    currentTrackId: "c",
    currentTrack: { id: "c", title: "Track C", url: "https://c" },
    _explicitSkipToIndex: 2,
    smartQueueEnabled: true,
    queue: [
      { id: "a", title: "Track A", url: "https://a" },
      { id: "b", title: "Track B", url: "https://b" },
      { id: "c", title: "Track C", url: "https://c" },
    ],
  });

  mod.executeTrackTransition({
    currentIndex: 0,
    ...pendingHarness,
    setProgress: noop,
    resetShowLyrics: noop,
    updateWidget: noop,
    loadTrackLyrics: noop,
    fetchSuggestedNext: async () => {
      suggestedCalls += 1;
      return { songs: [{ id: "smart1", title: "Smart", url: "https://s1" }] };
    },
  });

  assert.equal(pendingHarness.getState().currentTrackIndex, 2);
  assert.equal(pendingHarness.getState().currentTrackId, "c");
  assert.equal(suggestedCalls, 0);

  // Case 2: 5-track queue at index 2 (not last track) with smartQueueEnabled: true receiving index 0
  // does NOT divert to Smart Queue playback (advanceNextTrack is not triggered)
  const midHarness = createHarness({
    currentTrackIndex: 2,
    currentTrackId: "c",
    currentTrack: { id: "c", title: "Track C", url: "https://c" },
    _explicitSkipToIndex: null,
    smartQueueEnabled: true,
    queue: [
      { id: "a", title: "Track A", url: "https://a" },
      { id: "b", title: "Track B", url: "https://b" },
      { id: "c", title: "Track C", url: "https://c" },
      { id: "d", title: "Track D", url: "https://d" },
      { id: "e", title: "Track E", url: "https://e" },
    ],
  });

  mod.executeTrackTransition({
    currentIndex: 0,
    ...midHarness,
    setProgress: noop,
    resetShowLyrics: noop,
    updateWidget: noop,
    loadTrackLyrics: noop,
    fetchSuggestedNext: async () => {
      suggestedCalls += 1;
      return { songs: [{ id: "smart2", title: "Smart2", url: "https://s2" }] };
    },
  });

  assert.equal(midHarness.playedPlayNextTracks.length, 0);
  assert.equal(midHarness.getState().currentTrackId, "a");
});

test("rapid startPlaylistPlayback, aborted startups, and destroyAllPlaylistPlayers never leak native instances", async () => {
  let resolveMode;
  const firstModeGate = new Promise((resolve) => {
    resolveMode = resolve;
  });
  let modeCallCount = 0;
  const { createdPlaylists, expoAudio } = createMockExpoAudio({
    setAudioModeAsyncImpl: () => {
      modeCallCount += 1;
      if (modeCallCount === 1) return firstModeGate;
      return Promise.resolve();
    },
  });
  const audioEngine = await loadPlayerModule(audioEnginePath, {
    "expo-audio": expoAudio,
  });

  const trackA = { id: "a", title: "A", url: "https://a" };
  const trackB = { id: "b", title: "B", url: "https://b" };
  const trackC = { id: "c", title: "C", url: "https://c" };

  // Start playback 1 while ensureBackgroundAudioMode is still pending
  const staleStart = audioEngine.startPlaylistPlayback({
    tracks: [trackA],
    initialIndex: 0,
    track: trackA,
    loopMode: "none",
  });

  // Immediately supersede with playback 2
  const activeStart = await audioEngine.startPlaylistPlayback({
    tracks: [trackB],
    initialIndex: 0,
    track: trackB,
    loopMode: "none",
  });

  resolveMode();
  const staleResult = await staleStart;

  assert.equal(staleResult.started, false);
  assert.equal(staleResult.cancelled, true);
  assert.equal(activeStart.started, true);
  assert.equal(activeStart.cancelled, false);
  assert.equal(createdPlaylists.length, 1);

  // Start playback 3 that aborts right after native playlist creation (inside onCreated)
  let abortThird = false;
  const abortedAfterCreate = await audioEngine.startPlaylistPlayback({
    tracks: [trackC],
    initialIndex: 0,
    track: trackC,
    loopMode: "none",
    shouldAbort: () => abortThird,
    onCreated: () => {
      abortThird = true;
    },
  });

  assert.equal(abortedAfterCreate.started, false);
  assert.equal(abortedAfterCreate.cancelled, true);

  // Destroy all remaining tracked players cleanly and verify stale events are ignored
  let postDestroyStatusCount = 0;
  await audioEngine.startPlaylistPlayback({
    tracks: [trackA],
    initialIndex: 0,
    track: trackA,
    loopMode: "none",
    onStatusUpdate: () => {
      postDestroyStatusCount += 1;
    },
  });

  audioEngine.destroyAllPlaylistPlayers({ cancelPending: true });

  for (const native of createdPlaylists) {
    assert.ok(native.calls.pause >= 1);
    assert.ok(native.calls.clearLockScreenControls >= 1);
    assert.ok(native.calls.destroy >= 1);
    assert.deepEqual(
      Array.from(native.calls.removedListeners).sort(),
      Array.from(native.calls.addedListeners).sort(),
    );
    assert.deepEqual(
      Array.from(new Set(native.calls.removedListeners)).sort(),
      ["playlistStatusUpdate", "trackChanged"],
    );
  }

  createdPlaylists.at(-1).emit("playlistStatusUpdate", { currentIndex: 0, playing: true });
  assert.equal(postDestroyStatusCount, 0);
});

test("store clearPlayer cancels pending audio sessions, destroys all native players, and bumps _playSeqId", async () => {
  const destroyAllCalls = [];
  const destroySingleCalls = [];

  const audioEngineStub = {
    activateLockScreenOnce: () => false,
    computeStatusDeltas: () => ({ updates: {}, progUpdates: {}, playingChanged: false, ended: false }),
    detachPlaylistPlayer: noop,
    destroyAllPlaylistPlayers: (opts) => destroyAllCalls.push(opts),
    destroyPlaylistPlayer: (opts) => destroySingleCalls.push(opts),
    ensureBackgroundAudioMode: async () => {},
    getLastNativeSourceCount: () => 0,
    pause: noop,
    play: noop,
    resetLockScreenTracking: noop,
    seekTo: noop,
    setLoopMode: noop,
    setPlaybackRate: noop,
    skipTo: noop,
    startPlaylistPlayback: async () => ({ started: false, cancelled: true }),
    // Imports also used by sibling ./queueManager.js & ./trackNormalizer.js
    appendSources: noop,
    isSameMetadataTrackKey: () => false,
    next: noop,
    previous: noop,
    reconcileNativeTail: noop,
    removeSourcesAtIndices: noop,
    swapSourceAt: noop,
    updateLockScreenMetadataIfChanged: () => ({ activated: false }),
  };

  const { usePlayer } = await loadPlayerModule(playerStorePath, {
    zustand: {
      create: (initializer) => {
        let state;
        const set = (update) => {
          const patch = typeof update === "function" ? update(state) : update;
          if (!patch || patch === state) return;
          state = { ...state, ...patch };
        };
        const get = () => state;
        state = initializer(set, get);
        return { getState: get, setState: set };
      },
    },
    "@services/storage.js": {
      getSmartQueueEnabled: () => false,
      saveLastPlaybackSession: noop,
      setSmartQueueEnabled: noop,
      storage: { set: noop, delete: noop },
    },
    "@store/appState.store.js": {
      useStatus: { getState: () => ({}) },
      useDownloadStatus: { getState: () => ({ downloadingPlaylists: {} }) },
    },
    "@services/downloads/downloadService": {
      getDownloadedSongs: async () => [],
      getLocalSongInfo: async () => null,
    },
    "@services/queryClient": { default: {} },
    "@services/lyricsService.js": { getLyricsForTrack: async () => null },
    "../player/audioEngine.js": audioEngineStub,
    "./audioEngine.js": audioEngineStub,
  });

  const mockPlayer = { id: "native" };
  const mockPlaybackListener = { remove: noop };
  const mockTrackListener = { remove: noop };

  usePlayer.setState({
    _playSeqId: 4,
    player: mockPlayer,
    playbackListener: mockPlaybackListener,
    trackChangedListener: mockTrackListener,
    isPlaying: true,
    isStopped: false,
    currentTrackIndex: 2,
    currentTrackId: "track-2",
    currentTrack: { id: "track-2", title: "Track 2" },
  });

  usePlayer.getState().clearPlayer();

  const after = usePlayer.getState();
  assert.equal(after._playSeqId, 5);
  assert.equal(after.player, null);
  assert.equal(after.isPlaying, false);
  assert.equal(after.isStopped, true);
  assert.equal(after.currentTrack, null);
  assert.equal(destroySingleCalls.length, 1);
  assert.equal(destroySingleCalls[0].player, mockPlayer);
  assert.equal(destroyAllCalls.length, 1);
  assert.equal(destroyAllCalls[0].cancelPending, true);
});

test("cold-start startPlaylistPlayback with patched replace() loads empty then replaces at initialIndex without skipTo", async () => {
  const { createdPlaylists, expoAudio } = createMockExpoAudio({
    exposePrototypeReplace: true,
    replaceImpl: (sources, startIndex) => ({
      trackCount: sources.length,
      currentIndex: Math.min(Math.max(0, startIndex), sources.length - 1),
    }),
  });
  const audioEngine = await loadPlayerModule(audioEnginePath, {
    "expo-audio": expoAudio,
  });

  const tracks = [
    { id: "a", title: "A", url: "https://a" },
    { id: "b", title: "B", url: "https://b" },
    { id: "c", title: "C", url: "https://c" },
    { id: "d", title: "D", url: "https://d" },
  ];

  const result = await audioEngine.startPlaylistPlayback({
    tracks,
    initialIndex: 2,
    track: tracks[2],
    loopMode: "none",
  });

  assert.equal(result.started, true);
  assert.equal(result.cancelled, false);
  assert.equal(createdPlaylists.length, 1);
  const native = createdPlaylists[0];
  assert.equal(native.initialSources.length, 0);
  assert.deepEqual(native.calls.replace, [{ count: 4, startIndex: 2 }]);
  assert.deepEqual(Array.from(native.calls.skipTo), []);
  assert.equal(native.calls.play, 1);
  assert.equal(audioEngine.getLastNativeSourceCount(native), 4);
});

test("reuse replace() settles JS count and timeline expectations to native { trackCount, currentIndex } after dropped URI", async () => {
  const { createdPlaylists, expoAudio } = createMockExpoAudio({
    exposePrototypeReplace: true,
    replaceImpl: (sources, startIndex) => {
      // Simulate native dropping 1 invalid URI when 5 tracks are supplied
      const actualCount = sources.length === 5 ? 4 : sources.length;
      return {
        trackCount: actualCount,
        currentIndex: Math.min(Math.max(0, startIndex), actualCount - 1),
      };
    },
  });
  const audioEngine = await loadPlayerModule(audioEnginePath, {
    "expo-audio": expoAudio,
  });

  const initialTracks = [
    { id: "a", title: "A", url: "https://a" },
    { id: "b", title: "B", url: "https://b" },
  ];
  await audioEngine.startPlaylistPlayback({
    tracks: initialTracks,
    initialIndex: 0,
    track: initialTracks[0],
    loopMode: "none",
  });

  const statusUpdates = [];
  const nextTracks = [
    { id: "1", title: "1", url: "https://1" },
    { id: "2", title: "2", url: "https://2" },
    { id: "3", title: "3", url: "https://3" },
    { id: "4", title: "4", url: "https://4" },
    { id: "5", title: "5", url: "https://5" },
  ];
  const reuseResult = await audioEngine.startPlaylistPlayback({
    tracks: nextTracks,
    initialIndex: 4,
    track: nextTracks[4],
    loopMode: "none",
    onStatusUpdate: (status) => statusUpdates.push(status),
  });

  assert.equal(reuseResult.started, true);
  assert.equal(createdPlaylists.length, 1);
  const native = createdPlaylists[0];
  assert.equal(audioEngine.getLastNativeSourceCount(native), 4);

  native.emit("playlistStatusUpdate", {
    trackCount: 4,
    currentIndex: 3,
    playing: true,
    didJustFinish: false,
  });
  assert.equal(statusUpdates.length, 1);
  assert.equal(statusUpdates[0].trackCount, 4);
  assert.equal(statusUpdates[0].currentIndex, 3);
  assert.equal(statusUpdates[0].playing, true);
});
