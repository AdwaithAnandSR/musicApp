import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

import { loadPlayerModule } from "./helpers/loadPlayerModule.mjs";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const queueManagerPath = path.resolve(
  testDir,
  "../../src/player/queueManager.js",
);
const smartSearchUtilsPath = path.resolve(
  testDir,
  "../../src/utils/smartSearchUtils.js",
);

const noop = () => {};

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const createFakeTimers = () => {
  let nextId = 1;
  const tasks = new Map();
  return {
    setTimeout: (fn, delay = 0) => {
      const id = nextId++;
      tasks.set(id, { id, fn, delay });
      return id;
    },
    clearTimeout: (id) => {
      tasks.delete(id);
    },
    runAll: () => {
      const pending = Array.from(tasks.values());
      tasks.clear();
      for (const task of pending) {
        task.fn();
      }
    },
    pendingCount: () => tasks.size,
  };
};

const loadQueueManager = async (overrides = {}) => {
  const timers = overrides.timers || createFakeTimers();
  const loopModes = [];
  const nextCalls = [];
  const lockScreenCalls = [];
  const persistCalls = [];

  const stubs = {
    "@services/downloads/downloadService": {
      getDownloadedSongs: async () => [],
    },
    "@services/queryClient": { default: {} },
    "@services/storage.js": {
      saveLastPlaybackSession: (session) => persistCalls.push(session),
    },
    "@store/appState.store.js": {
      useDownloadStatus: {
        getState: () => ({ downloadingPlaylists: {} }),
      },
    },
    "./audioEngine.js": {
      appendSources: noop,
      detachPlaylistPlayer: noop,
      isSameMetadataTrackKey: () => false,
      next: (player) => nextCalls.push(player),
      play: noop,
      previous: noop,
      reconcileNativeTail: noop,
      removeSourcesAtIndices: noop,
      seekTo: noop,
      setLoopMode: (_player, mode) => loopModes.push(mode),
      updateLockScreenMetadataIfChanged: (_player, index, track) => {
        lockScreenCalls.push({ index, id: track?.id });
        return { activated: false };
      },
      ...overrides.audioEngine,
    },
    "./trackNormalizer.js": {
      fetchAppendedLocalTracks: async () => null,
      getTrackId: (track) => track?._id || track?.id,
      normalizeTracks: async (tracks) => tracks,
      ...overrides.trackNormalizer,
    },
  };

  const context = vm.createContext({
    console,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
  });
  const source = await readFile(queueManagerPath, "utf8");
  const mod = new vm.SourceTextModule(source, {
    context,
    identifier: pathToFileURL(queueManagerPath).href,
  });
  await mod.link(async (specifier) => {
    const exports = stubs[specifier];
    if (!exports) throw new Error(`Missing stub for ${specifier}`);
    return new vm.SyntheticModule(
      Object.keys(exports),
      function initialize() {
        for (const [name, value] of Object.entries(exports)) {
          this.setExport(name, value);
        }
      },
      { context, identifier: `stub:${specifier}` },
    );
  });
  await mod.evaluate();

  return {
    mod: mod.namespace,
    timers,
    loopModes,
    nextCalls,
    lockScreenCalls,
    persistCalls,
  };
};

const createHarness = (stateOverrides = {}) => {
  let state = {
    currentTrackIndex: 1,
    queue: [
      { id: "a", url: "https://a" },
      { id: "b", url: "https://b" },
    ],
    repeatMode: "queue",
    playlistControllers: {},
    currentPlaylistId: "playlist",
    isRandomPlaylist: false,
    randomSeed: null,
    player: { id: "native-player" },
    currentTrack: { id: "b", url: "https://b" },
    currentTrackId: "b",
    isPlaying: true,
    isStopped: false,
    isLocalPlaylist: false,
    hasEnded: false,
    _playSeqId: 1,
    ...stateOverrides,
  };
  const playedIndices = [];

  return {
    getState: () => state,
    setState: (update) => {
      const patch = typeof update === "function" ? update(state) : update;
      state = { ...state, ...patch };
    },
    replaceState: (update) => {
      state = { ...state, ...update };
    },
    playByIndex: async (index) => {
      playedIndices.push(index);
    },
    playedIndices,
  };
};

test("boundary Next waits for deferred appendToQueue after fetchNextPage resolves", async () => {
  const pendingNormalize = deferred();
  const { mod } = await loadQueueManager({
    trackNormalizer: {
      normalizeTracks: () => pendingNormalize.promise,
    },
  });
  const harness = createHarness({
    playlistControllers: {
      playlist: {
        getHasNextPage: () => true,
        getIsFetchingNextPage: () => false,
        fetchNextPage: async () => {
          // Simulate remote getPlaylistSongs / smart playlist firing appendToQueue
          // whose async normalization resolves after fetchNextPage resolves.
          void mod.appendTracksToQueue({
            playlistId: "playlist",
            tracks: [{ id: "c", url: "https://c" }],
            isRandom: false,
            seed: null,
            getState: harness.getState,
            setState: harness.setState,
            getEffectiveLoopModeFn: () =>
              mod.getEffectiveLoopMode(harness.getState()),
          });
        },
      },
    },
  });

  const advancing = mod.advanceNextTrack(harness);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(harness.playedIndices.length, 0);

  pendingNormalize.resolve([{ id: "c", url: "https://c" }]);
  await advancing;
  assert.deepEqual(harness.playedIndices, [2]);
});

test("getEffectiveLoopMode stays none and Next does not wrap while final-page append is pending", async () => {
  const pendingNormalize = deferred();
  const { mod, loopModes } = await loadQueueManager({
    trackNormalizer: {
      normalizeTracks: () => pendingNormalize.promise,
    },
  });
  const harness = createHarness({
    playlistControllers: {
      playlist: {
        getHasNextPage: () => false,
        getIsFetchingNextPage: () => false,
        fetchNextPage: async () => {},
      },
    },
  });

  const appending = mod.appendTracksToQueue({
    playlistId: "playlist",
    tracks: [{ id: "c", url: "https://c" }],
    isRandom: false,
    seed: null,
    getState: harness.getState,
    setState: harness.setState,
    getEffectiveLoopModeFn: () => mod.getEffectiveLoopMode(harness.getState()),
  });

  assert.equal(mod.getEffectiveLoopMode(harness.getState()), "none");

  const advancing = mod.advanceNextTrack(harness);
  assert.deepEqual(harness.playedIndices, []);

  pendingNormalize.resolve([{ id: "c", url: "https://c" }]);
  await Promise.all([appending, advancing]);

  assert.deepEqual(harness.playedIndices, [2]);
  assert.equal(mod.getEffectiveLoopMode(harness.getState()), "all");
  assert.equal(loopModes.at(-1), "all");
});

test("Next after boundary append uses playByIndex instead of relative nativeNext", async () => {
  const { mod, nextCalls } = await loadQueueManager();
  const harness = createHarness({
    currentTrackIndex: 1,
    hasEnded: true,
    isPlaying: false,
  });

  await mod.appendTracksToQueue({
    playlistId: "playlist",
    tracks: [
      { id: "c", url: "https://c" },
      { id: "d", url: "https://d" },
    ],
    isRandom: false,
    seed: null,
    getState: harness.getState,
    setState: harness.setState,
    getEffectiveLoopModeFn: () => mod.getEffectiveLoopMode(harness.getState()),
  });

  await mod.advanceNextTrack({
    ...harness,
    getEffectiveLoopModeFn: () => mod.getEffectiveLoopMode(harness.getState()),
  });

  assert.equal(nextCalls.length, 0);
  assert.deepEqual(harness.playedIndices, [2]);
});

test("prefetchNextPageIfNeeded retries after failure with backoff and clears on success", async () => {
  const { mod, timers } = await loadQueueManager();
  let fetchCount = 0;
  let isFetching = false;
  const controller = {
    getHasNextPage: () => true,
    getIsFetchingNextPage: () => isFetching,
    fetchNextPage: async () => {
      fetchCount += 1;
      isFetching = true;
      try {
        if (fetchCount === 1) {
          throw new Error("network blip");
        }
      } finally {
        isFetching = false;
      }
    },
  };
  const harness = createHarness({
    currentTrackIndex: 1,
    queue: [
      { id: "a", url: "https://a" },
      { id: "b", url: "https://b" },
      { id: "c", url: "https://c" },
    ],
    playlistControllers: { playlist: controller },
  });

  mod.prefetchNextPageIfNeeded(harness.getState(), 1, {
    getState: harness.getState,
    setState: harness.setState,
  });

  const flushMicrotasks = async () => {
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
  };

  await flushMicrotasks();
  assert.equal(fetchCount, 1);
  assert.equal(timers.pendingCount(), 1);

  timers.runAll();
  await flushMicrotasks();
  assert.equal(fetchCount, 2);
  assert.equal(timers.pendingCount(), 0);
});

test("buildSmartVirtualSongs shuffles per page without permuting earlier pages", async () => {
  const smartUtils = await loadPlayerModule(smartSearchUtilsPath, {
    "./playlistUtils.js": {
      normalizeSongs: (list) => (Array.isArray(list) ? list : []),
    },
  });

  assert.equal(smartUtils.derivePageSeed(0.37, 0), 0.37);

  const page0 = {
    songs: [
      { id: "1" },
      { id: "2" },
      { id: "3" },
      { id: "4" },
      { id: "5" },
    ],
  };
  const page1 = {
    songs: [
      { id: "5" }, // duplicate from page 0
      { id: "6" },
      { id: "7" },
      { id: "8" },
      { id: "9" },
    ],
  };

  const singlePage = smartUtils.buildSmartVirtualSongs([page0], [], {
    isRandom: true,
    seed: 0.37,
  });
  const twoPages = smartUtils.buildSmartVirtualSongs([page0, page1], [], {
    isRandom: true,
    seed: 0.37,
  });

  assert.equal(twoPages.length, 9);
  assert.deepEqual(
    Array.from(twoPages.slice(0, 5), (s) => s.id),
    Array.from(singlePage, (s) => s.id),
  );
  assert.equal(new Set(twoPages.map((s) => s.id)).size, 9);
});

test("rapid commitTrackTransition coalesces lock-screen, widget, lyrics, and session persistence", async () => {
  const { mod, timers, lockScreenCalls, persistCalls } =
    await loadQueueManager();
  const widgetCalls = [];
  const lyricsCalls = [];
  const progressCalls = [];

  const harness = createHarness({
    currentTrackIndex: 0,
    currentTrackId: "a",
    currentTrack: { id: "a", url: "https://a" },
    queue: [
      { id: "a", url: "https://a" },
      { id: "b", url: "https://b" },
      { id: "c", url: "https://c" },
      { id: "d", url: "https://d" },
    ],
  });

  for (const idx of [1, 2, 3]) {
    mod.executeTrackTransition({
      currentIndex: idx,
      getState: harness.getState,
      setState: harness.setState,
      setProgress: (p) => progressCalls.push(p),
      resetShowLyrics: noop,
      updateWidget: (track) => widgetCalls.push(track?.id),
      loadTrackLyrics: (track) => lyricsCalls.push(track?.id),
      playByIndex: harness.playByIndex,
      getEffectiveLoopModeFn: () => "none",
    });
  }

  assert.equal(harness.getState().currentTrackIndex, 3);
  assert.equal(harness.getState().currentTrackId, "d");
  assert.equal(progressCalls.length, 3);
  assert.equal(lockScreenCalls.length, 0);
  assert.equal(widgetCalls.length, 0);
  assert.equal(lyricsCalls.length, 0);
  assert.equal(persistCalls.length, 0);
  assert.equal(timers.pendingCount(), 1);

  timers.runAll();

  assert.deepEqual(lockScreenCalls, [{ index: 3, id: "d" }]);
  assert.deepEqual(widgetCalls, ["d"]);
  assert.deepEqual(lyricsCalls, ["d"]);
  assert.equal(persistCalls.length, 1);
  assert.equal(persistCalls[0].songId, "d");
});
