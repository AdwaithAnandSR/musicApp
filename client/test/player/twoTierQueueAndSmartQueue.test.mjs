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
