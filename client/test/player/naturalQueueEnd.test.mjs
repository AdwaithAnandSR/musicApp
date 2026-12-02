import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { loadPlayerModule } from "./helpers/loadPlayerModule.mjs";

const queueManagerPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../src/player/queueManager.js",
);

const noop = () => {};

const loadQueueManager = async (overrides = {}) => {
  const audioEngine = {
    appendSources: noop,
    destroyPlaylistPlayer: noop,
    isSameMetadataTrackKey: () => false,
    next: noop,
    play: noop,
    previous: noop,
    reconcileNativeTail: noop,
    removeSourcesAtIndices: noop,
    seekTo: noop,
    setLoopMode: noop,
    updateLockScreenMetadataIfChanged: () => ({ activated: false }),
    ...overrides.audioEngine,
  };

  return loadPlayerModule(queueManagerPath, {
    "@services/downloads/downloadService": {
      getDownloadedSongs: overrides.getDownloadedSongs || (async () => []),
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
    "./trackNormalizer.js": {
      fetchAppendedLocalTracks: async () => null,
      getTrackId: (track) => track?._id || track?.id,
      normalizeTracks: async (tracks) => tracks,
      ...overrides.trackNormalizer,
    },
  });
};

const createHarness = (stateOverrides = {}) => {
  let state = {
    currentTrackIndex: 1,
    queue: [{ id: "a" }, { id: "b" }],
    repeatMode: "queue",
    playlistControllers: {},
    currentPlaylistId: "playlist",
    player: { id: "native-player" },
    isLocalPlaylist: false,
    hasEnded: false,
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

const endedStatus = { didJustFinish: true, loop: "none" };

test("natural end at a loaded boundary requests the next page", async () => {
  let resolveFetch;
  const fetchNextPage = () =>
    new Promise((resolve) => {
      resolveFetch = resolve;
    });
  const harness = createHarness({
    playlistControllers: {
      playlist: {
        getHasNextPage: () => true,
        fetchNextPage,
      },
    },
  });
  const { handleNaturalQueueEnd } = await loadQueueManager();

  const handling = handleNaturalQueueEnd({
    status: endedStatus,
    state: harness.getState(),
    getState: harness.getState,
    setState: harness.setState,
    playByIndex: harness.playByIndex,
  });

  assert.equal(harness.playedIndices.length, 0);
  harness.replaceState({ queue: [...harness.getState().queue, { id: "c" }] });
  resolveFetch();
  assert.equal(await handling, true);
  assert.deepEqual(harness.playedIndices, [2]);
});

test("repeat off stops naturally without restarting or wrapping", async () => {
  const harness = createHarness({ repeatMode: "off" });
  const { handleNaturalQueueEnd } = await loadQueueManager();

  assert.equal(
    await handleNaturalQueueEnd({
      status: endedStatus,
      state: harness.getState(),
      getState: harness.getState,
      setState: harness.setState,
      playByIndex: harness.playByIndex,
    }),
    true,
  );
  assert.deepEqual(harness.playedIndices, []);
});

test("repeat queue wraps only when no more pages are available", async () => {
  const harness = createHarness();
  const { handleNaturalQueueEnd } = await loadQueueManager();

  await handleNaturalQueueEnd({
    status: { didJustFinish: true, loop: "all" },
    state: harness.getState(),
    getState: harness.getState,
    setState: harness.setState,
    playByIndex: harness.playByIndex,
  });
  assert.deepEqual(harness.playedIndices, []);

  const { advanceNextTrack } = await loadQueueManager();
  await advanceNextTrack(harness);
  assert.deepEqual(harness.playedIndices, [0]);
});

test("repeat one and non-terminal tracks do not enter queue-end handling", async () => {
  const { handleNaturalQueueEnd } = await loadQueueManager();
  const repeatOne = createHarness({
    currentTrackIndex: 0,
    queue: [{ id: "a" }],
    repeatMode: "one",
  });
  const middleTrack = createHarness({ currentTrackIndex: 0 });

  for (const harness of [repeatOne, middleTrack]) {
    assert.equal(
      await handleNaturalQueueEnd({
        status: endedStatus,
        state: harness.getState(),
        getState: harness.getState,
        setState: harness.setState,
        playByIndex: harness.playByIndex,
      }),
      false,
    );
    assert.deepEqual(harness.playedIndices, []);
  }
});

test("duplicate terminal delivery is ignored", async () => {
  const harness = createHarness({ hasEnded: true });
  const { handleNaturalQueueEnd } = await loadQueueManager();

  assert.equal(
    await handleNaturalQueueEnd({
      status: endedStatus,
      state: harness.getState(),
      getState: harness.getState,
      setState: harness.setState,
      playByIndex: harness.playByIndex,
    }),
    false,
  );
  assert.deepEqual(harness.playedIndices, []);
});

test("natural end keeps waiting for an unfinished local download", async () => {
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
  });
  const { handleNaturalQueueEnd } = await loadQueueManager({
    downloadingPlaylists: { 1: [{ id: "c" }] },
  });

  assert.equal(
    await handleNaturalQueueEnd({
      status: endedStatus,
      state: harness.getState(),
      getState: harness.getState,
      setState: harness.setState,
      playByIndex: harness.playByIndex,
    }),
    true,
  );
  assert.equal(harness.getState().isWaitingForDownload, true);
  assert.deepEqual(harness.playedIndices, []);
});

test("a completed local download is appended and played at the boundary", async () => {
  const appendedTracks = [];
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
    isWaitingForDownload: true,
  });
  const tracks = [...harness.getState().queue, { id: "c" }];
  const { handleNaturalQueueEnd } = await loadQueueManager({
    audioEngine: {
      appendSources: (_player, tracksToAppend) => {
        appendedTracks.push(...tracksToAppend);
      },
    },
    trackNormalizer: {
      fetchAppendedLocalTracks: async () => tracks,
    },
  });

  await handleNaturalQueueEnd({
    status: endedStatus,
    state: harness.getState(),
    getState: harness.getState,
    setState: harness.setState,
    playByIndex: harness.playByIndex,
  });

  assert.deepEqual(appendedTracks, [{ id: "c" }]);
  assert.equal(harness.getState().queue.length, 3);
  assert.equal(harness.getState().isWaitingForDownload, false);
  assert.deepEqual(harness.playedIndices, [2]);
});

test("a stale local lookup cannot mark a new playback position as waiting", async () => {
  let resolveLookup;
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
  });
  const { advanceNextTrack } = await loadQueueManager({
    downloadingPlaylists: { 1: [{ id: "c" }] },
    trackNormalizer: {
      fetchAppendedLocalTracks: () =>
        new Promise((resolve) => {
          resolveLookup = resolve;
        }),
    },
  });

  const advancing = advanceNextTrack(harness);
  harness.replaceState({ currentTrackIndex: 0 });
  resolveLookup(null);
  await advancing;

  assert.notEqual(harness.getState().isWaitingForDownload, true);
  assert.deepEqual(harness.playedIndices, []);
});

test("a stale page fetch cannot advance a newly selected track", async () => {
  let resolveFetch;
  const harness = createHarness({
    playlistControllers: {
      playlist: {
        getHasNextPage: () => true,
        fetchNextPage: () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          }),
      },
    },
  });
  const { advanceNextTrack } = await loadQueueManager();

  const advancing = advanceNextTrack(harness);
  harness.replaceState({
    currentTrackIndex: 0,
    queue: [...harness.getState().queue, { id: "c" }],
  });
  resolveFetch();
  await advancing;

  assert.deepEqual(harness.playedIndices, []);
});

test("Next preserves shuffled local order when appending a download", async () => {
  const firstTrack = { id: "b", isFav: true };
  const appendedTracks = [];
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
    isWaitingForDownload: true,
    queue: [firstTrack, { id: "a" }],
  });
  const { advanceNextTrack } = await loadQueueManager({
    audioEngine: {
      appendSources: (_player, tracksToAppend) => {
        appendedTracks.push(...tracksToAppend);
      },
    },
    trackNormalizer: {
      fetchAppendedLocalTracks: async () => [
        { id: "a" },
        { id: "b", isFav: false },
        { id: "c" },
      ],
    },
  });

  await advanceNextTrack(harness);

  assert.deepEqual(
    Array.from(harness.getState().queue, (track) => track.id),
    ["b", "a", "c"],
  );
  assert.equal(harness.getState().queue[0], firstTrack);
  assert.equal(harness.getState().queue[0].isFav, true);
  assert.deepEqual(appendedTracks, [{ id: "c" }]);
  assert.deepEqual(harness.playedIndices, [2]);
});

test("Next appends only missing local IDs instead of slicing storage order", async () => {
  const appendedTracks = [];
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
    isWaitingForDownload: true,
    queue: [{ id: "b" }, { id: "c" }],
  });
  const { advanceNextTrack } = await loadQueueManager({
    audioEngine: {
      appendSources: (_player, tracksToAppend) => {
        appendedTracks.push(...tracksToAppend);
      },
    },
    trackNormalizer: {
      fetchAppendedLocalTracks: async () => [
        { id: "a" },
        { id: "b" },
        { id: "c" },
      ],
    },
  });

  await advanceNextTrack(harness);

  assert.deepEqual(
    Array.from(harness.getState().queue, (track) => track.id),
    ["b", "c", "a"],
  );
  assert.deepEqual(appendedTracks, [{ id: "a" }]);
  assert.deepEqual(harness.playedIndices, [2]);
});

test("boundary Next shares an in-flight page prefetch", async () => {
  let resolveFetch;
  let fetchCount = 0;
  let isFetching = false;
  const fetchOptions = [];
  const controller = {
    getHasNextPage: () => true,
    getIsFetchingNextPage: () => isFetching,
    fetchNextPage: (options) => {
      fetchCount += 1;
      isFetching = true;
      fetchOptions.push(options);
      return new Promise((resolve) => {
        resolveFetch = () => {
          isFetching = false;
          resolve();
        };
      });
    },
  };
  const harness = createHarness({
    playlistControllers: { playlist: controller },
  });
  const { advanceNextTrack, prefetchNextPageIfNeeded } =
    await loadQueueManager();

  prefetchNextPageIfNeeded(harness.getState(), 1);
  const advancing = advanceNextTrack(harness);
  assert.equal(fetchCount, 1);

  harness.replaceState({ queue: [...harness.getState().queue, { id: "c" }] });
  resolveFetch();
  await advancing;

  assert.deepEqual(harness.playedIndices, [2]);
  assert.equal(fetchCount, 1);
  assert.equal(fetchOptions.length, 1);
  assert.equal(fetchOptions[0].cancelRefetch, false);
});
