import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { loadPlayerModule } from "./helpers/loadPlayerModule.mjs";

const trackNormalizerPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../src/player/trackNormalizer.js",
);

const deferred = () => {
  let resolve;
  const promise = new Promise((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
};

const createHarness = (stateOverrides = {}) => {
  let state = {
    currentPlaylistId: "cloud",
    isLocalPlaylist: false,
    queue: [
      { id: "a", url: "https://a", isLocal: false },
      { id: "b", url: "https://b", isLocal: false },
    ],
    currentTrack: { id: "a", url: "https://a", isLocal: false },
    currentTrackIndex: 0,
    player: { id: "player" },
    playlistControllers: {},
    isWaitingForDownload: false,
    ...stateOverrides,
  };
  const playedIndices = [];

  return {
    getState: () => state,
    setState: (update) => {
      const patch = typeof update === "function" ? update(state) : update;
      if (patch === state) return;
      state = { ...state, ...patch };
    },
    playByIndex: (index) => {
      playedIndices.push(index);
    },
    playedIndices,
  };
};

const loadTrackNormalizer = async (overrides = {}) => {
  const swaps = [];
  const appends = [];
  const loopChanges = [];
  const module = await loadPlayerModule(trackNormalizerPath, {
    "@services/downloads/downloadService": {
      getDownloadedSongs: overrides.getDownloadedSongs || (async () => []),
      getLocalSongInfo: overrides.getLocalSongInfo || (async () => null),
    },
    "@services/lyricsService.js": { getLyricsForTrack: async () => null },
    "./audioEngine.js": {
      appendSources: (_player, tracks) => appends.push(tracks),
      setLoopMode: (_player, mode) => loopChanges.push(mode),
      swapSourceAt: (_player, index, uri) => swaps.push({ index, uri }),
    },
  });

  return { module, swaps, appends, loopChanges };
};

const trackIds = (harness) =>
  Array.from(harness.getState().queue, (track) => track.id);

test("download sync preserves tracks appended during a storage lookup", async () => {
  const pendingLookup = deferred();
  let notifyLookupStarted;
  const lookupStarted = new Promise((resolve) => {
    notifyLookupStarted = resolve;
  });
  const harness = createHarness();
  const { module } = await loadTrackNormalizer({
    getLocalSongInfo: (songId) => {
      if (songId !== "b") return Promise.resolve(null);
      notifyLookupStarted();
      return pendingLookup.promise;
    },
  });

  const syncing = module.syncDownloadedTracks({
    ...harness,
    getEffectiveLoopMode: () => "all",
  });
  await lookupStarted;
  harness.setState((state) => ({
    queue: [...state.queue, { id: "c", url: "https://c", isLocal: false }],
  }));
  pendingLookup.resolve({ localUrl: "file://b" });
  await syncing;

  assert.deepEqual(trackIds(harness), ["a", "b", "c"]);
  assert.equal(harness.getState().queue[1].url, "file://b");
});

test("active-track source updates preserve newer metadata and lyrics", async () => {
  const pendingLookup = deferred();
  let notifyLookupStarted;
  const lookupStarted = new Promise((resolve) => {
    notifyLookupStarted = resolve;
  });
  const lyrics = [{ text: "line" }];
  const harness = createHarness({
    queue: [{ id: "b", url: "https://b", isLocal: false, isFav: false }],
    currentTrack: {
      id: "b",
      url: "https://b",
      isLocal: false,
      isFav: false,
      lyrics,
    },
    currentTrackIndex: 0,
  });
  const { module, swaps } = await loadTrackNormalizer({
    getLocalSongInfo: () => {
      notifyLookupStarted();
      return pendingLookup.promise;
    },
  });

  const syncing = module.syncDownloadedTracks({
    ...harness,
    getEffectiveLoopMode: () => "all",
  });
  await lookupStarted;
  harness.setState((state) => ({
    queue: [{ ...state.queue[0], isFav: true }],
    currentTrack: { ...state.currentTrack, isFav: true },
  }));
  pendingLookup.resolve({ localUrl: "file://b" });
  await syncing;

  const { queue, currentTrack } = harness.getState();
  assert.equal(queue[0].isFav, true);
  assert.equal(queue[0].url, "file://b");
  assert.equal(currentTrack.isFav, true);
  assert.equal(currentTrack.url, "file://b");
  assert.equal(currentTrack.lyrics, lyrics);
  assert.deepEqual(swaps, []);
});

test("download sync swaps the track's current native index after a reorder", async () => {
  const pendingLookup = deferred();
  let notifyLookupStarted;
  const lookupStarted = new Promise((resolve) => {
    notifyLookupStarted = resolve;
  });
  const harness = createHarness({
    queue: [
      { id: "a", url: "https://a", isLocal: false },
      { id: "b", url: "https://b", isLocal: false },
      { id: "c", url: "https://c", isLocal: false },
    ],
  });
  const { module, swaps } = await loadTrackNormalizer({
    getLocalSongInfo: (songId) => {
      if (songId !== "b") return Promise.resolve(null);
      notifyLookupStarted();
      return pendingLookup.promise;
    },
  });

  const syncing = module.syncDownloadedTracks({
    ...harness,
    getEffectiveLoopMode: () => "all",
  });
  await lookupStarted;
  harness.setState((state) => ({
    queue: [state.queue[0], state.queue[2], state.queue[1]],
  }));
  pendingLookup.resolve({ localUrl: "file://b" });
  await syncing;

  assert.deepEqual(trackIds(harness), ["a", "c", "b"]);
  assert.deepEqual(swaps, [{ index: 2, uri: "file://b" }]);
});

test("download reversion preserves tracks appended during a storage lookup", async () => {
  const pendingLookup = deferred();
  let notifyLookupStarted;
  const lookupStarted = new Promise((resolve) => {
    notifyLookupStarted = resolve;
  });
  const harness = createHarness({
    queue: [
      { id: "a", url: "https://a", isLocal: false },
      {
        id: "b",
        url: "file://b",
        cloudUrl: "https://b",
        isLocal: true,
      },
    ],
  });
  const { module } = await loadTrackNormalizer({
    getLocalSongInfo: () => {
      notifyLookupStarted();
      return pendingLookup.promise;
    },
  });

  const reverting = module.revertDeletedTracks({
    deletedSongId: "b",
    ...harness,
  });
  await lookupStarted;
  harness.setState((state) => ({
    queue: [...state.queue, { id: "c", url: "https://c", isLocal: false }],
  }));
  pendingLookup.resolve(null);
  await reverting;

  assert.deepEqual(trackIds(harness), ["a", "b", "c"]);
  assert.equal(harness.getState().queue[1].url, "https://b");
  assert.equal(harness.getState().queue[1].isLocal, false);
});

test("download reversion swaps the current native index after a reorder", async () => {
  const pendingLookup = deferred();
  let notifyLookupStarted;
  const lookupStarted = new Promise((resolve) => {
    notifyLookupStarted = resolve;
  });
  const harness = createHarness({
    queue: [
      { id: "a", url: "https://a", isLocal: false },
      {
        id: "b",
        url: "file://b",
        cloudUrl: "https://b",
        isLocal: true,
      },
      { id: "c", url: "https://c", isLocal: false },
    ],
  });
  const { module, swaps } = await loadTrackNormalizer({
    getLocalSongInfo: () => {
      notifyLookupStarted();
      return pendingLookup.promise;
    },
  });

  const reverting = module.revertDeletedTracks({
    deletedSongId: "b",
    ...harness,
  });
  await lookupStarted;
  harness.setState((state) => ({
    queue: [state.queue[0], state.queue[2], state.queue[1]],
  }));
  pendingLookup.resolve(null);
  await reverting;

  assert.deepEqual(trackIds(harness), ["a", "c", "b"]);
  assert.deepEqual(swaps, [{ index: 2, uri: "https://b" }]);
});

test("a stale local-library read cannot replace another playlist", async () => {
  const pendingSongs = deferred();
  let notifyReadStarted;
  const readStarted = new Promise((resolve) => {
    notifyReadStarted = resolve;
  });
  const originalPlayer = { id: "local-player" };
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
    queue: [{ id: "a", url: "file://a", isLocal: true }],
    player: originalPlayer,
  });
  const { module, appends, loopChanges } = await loadTrackNormalizer({
    getDownloadedSongs: () => {
      notifyReadStarted();
      return pendingSongs.promise;
    },
  });

  const syncing = module.syncDownloadedTracks({
    ...harness,
    getEffectiveLoopMode: () => "all",
  });
  await readStarted;
  harness.setState({
    currentPlaylistId: "other",
    isLocalPlaylist: false,
    queue: [{ id: "x", url: "https://x", isLocal: false }],
    currentTrack: { id: "x", url: "https://x", isLocal: false },
    player: { id: "other-player" },
  });
  pendingSongs.resolve([
    { id: "a", localUrl: "file://a" },
    { id: "b", localUrl: "file://b" },
  ]);
  await syncing;

  assert.deepEqual(trackIds(harness), ["x"]);
  assert.equal(appends.length, 0);
  assert.equal(loopChanges.length, 0);
  assert.deepEqual(harness.playedIndices, []);
});

test("a current local-library read appends new downloads and resumes waiting playback", async () => {
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
    queue: [{ id: "a", url: "file://a", isLocal: true }],
    isWaitingForDownload: true,
  });
  const { module, appends, loopChanges } = await loadTrackNormalizer({
    getDownloadedSongs: async () => [
      { id: "a", localUrl: "file://a" },
      { id: "b", localUrl: "file://b" },
    ],
  });

  await module.syncDownloadedTracks({
    ...harness,
    getEffectiveLoopMode: () => "all",
  });

  assert.deepEqual(trackIds(harness), ["a", "b"]);
  assert.equal(appends.length, 1);
  assert.deepEqual(loopChanges, ["all"]);
  assert.deepEqual(harness.playedIndices, [1]);
  assert.equal(harness.getState().isWaitingForDownload, false);
});

test("a completed local page fetch resumes the waiting track", async () => {
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
    queue: [
      { id: "a", url: "file://a", isLocal: true },
      { id: "b", url: "file://b", isLocal: true },
    ],
    currentTrack: { id: "b", url: "file://b", isLocal: true },
    currentTrackIndex: 1,
    isWaitingForDownload: true,
  });
  harness.setState({
    playlistControllers: {
      "local-1": {
        getHasNextPage: () => true,
        fetchNextPage: async () => {
          harness.setState((state) => ({
            queue: [
              ...state.queue,
              { id: "c", url: "file://c", isLocal: true },
            ],
          }));
        },
      },
    },
  });
  const { module } = await loadTrackNormalizer();

  await module.syncDownloadedTracks({
    ...harness,
    getEffectiveLoopMode: () => "all",
  });

  assert.deepEqual(harness.playedIndices, [2]);
  assert.equal(harness.getState().isWaitingForDownload, false);
});

test("a stale local page fetch cannot advance a newly selected track", async () => {
  const pendingFetch = deferred();
  let notifyFetchStarted;
  const fetchStarted = new Promise((resolve) => {
    notifyFetchStarted = resolve;
  });
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
    queue: [
      { id: "a", url: "file://a", isLocal: true },
      { id: "b", url: "file://b", isLocal: true },
    ],
    currentTrack: { id: "b", url: "file://b", isLocal: true },
    currentTrackIndex: 1,
    isWaitingForDownload: true,
  });
  harness.setState({
    playlistControllers: {
      "local-1": {
        getHasNextPage: () => true,
        fetchNextPage: () => {
          notifyFetchStarted();
          return pendingFetch.promise;
        },
      },
    },
  });
  const { module } = await loadTrackNormalizer();

  const syncing = module.syncDownloadedTracks({
    ...harness,
    getEffectiveLoopMode: () => "all",
  });
  await fetchStarted;
  harness.setState((state) => ({
    currentTrack: state.queue[0],
    currentTrackIndex: 0,
    isWaitingForDownload: false,
    queue: [
      ...state.queue,
      { id: "c", url: "file://c", isLocal: true },
    ],
  }));
  pendingFetch.resolve();
  await syncing;

  assert.deepEqual(harness.playedIndices, []);
});

test("a stale local page fetch cannot advance a replaced playlist", async () => {
  const pendingFetch = deferred();
  let notifyFetchStarted;
  const fetchStarted = new Promise((resolve) => {
    notifyFetchStarted = resolve;
  });
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
    queue: [
      { id: "a", url: "file://a", isLocal: true },
      { id: "b", url: "file://b", isLocal: true },
    ],
    currentTrack: { id: "b", url: "file://b", isLocal: true },
    currentTrackIndex: 1,
    isWaitingForDownload: true,
  });
  harness.setState({
    playlistControllers: {
      "local-1": {
        getHasNextPage: () => true,
        fetchNextPage: () => {
          notifyFetchStarted();
          return pendingFetch.promise;
        },
      },
    },
  });
  const { module } = await loadTrackNormalizer();

  const syncing = module.syncDownloadedTracks({
    ...harness,
    getEffectiveLoopMode: () => "all",
  });
  await fetchStarted;
  harness.setState({
    currentPlaylistId: "other",
    isLocalPlaylist: false,
    queue: [{ id: "x", url: "https://x", isLocal: false }],
    currentTrack: { id: "x", url: "https://x", isLocal: false },
    currentTrackIndex: 0,
    isWaitingForDownload: false,
    player: { id: "other-player" },
  });
  pendingFetch.resolve();
  await syncing;

  assert.deepEqual(harness.playedIndices, []);
});

test("a local-library read appends without redirecting a newly selected track", async () => {
  const pendingSongs = deferred();
  let notifyReadStarted;
  const readStarted = new Promise((resolve) => {
    notifyReadStarted = resolve;
  });
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
    queue: [
      { id: "a", url: "file://a", isLocal: true },
      { id: "b", url: "file://b", isLocal: true },
    ],
    currentTrack: { id: "b", url: "file://b", isLocal: true },
    currentTrackIndex: 1,
    isWaitingForDownload: true,
  });
  const { module, appends } = await loadTrackNormalizer({
    getDownloadedSongs: () => {
      notifyReadStarted();
      return pendingSongs.promise;
    },
  });

  const syncing = module.syncDownloadedTracks({
    ...harness,
    getEffectiveLoopMode: () => "all",
  });
  await readStarted;
  harness.setState((state) => ({
    currentTrack: state.queue[0],
    currentTrackIndex: 0,
  }));
  pendingSongs.resolve([
    { id: "a", localUrl: "file://a" },
    { id: "b", localUrl: "file://b" },
    { id: "c", localUrl: "file://c" },
  ]);
  await syncing;

  assert.deepEqual(trackIds(harness), ["a", "b", "c"]);
  assert.equal(appends.length, 1);
  assert.equal(harness.getState().isWaitingForDownload, false);
  assert.deepEqual(harness.playedIndices, []);
});

test("local downloads preserve shuffled order and existing track metadata", async () => {
  const firstTrack = {
    id: "b",
    url: "file://b",
    isLocal: true,
    isFav: true,
  };
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
    queue: [
      firstTrack,
      { id: "a", url: "file://a", isLocal: true },
    ],
    currentTrack: { id: "a", url: "file://a", isLocal: true },
    currentTrackIndex: 1,
    isWaitingForDownload: true,
  });
  const { module, appends } = await loadTrackNormalizer({
    getDownloadedSongs: async () => [
      { id: "a", localUrl: "file://a" },
      { id: "b", localUrl: "file://b", isFav: false },
      { id: "c", localUrl: "file://c" },
    ],
  });

  await module.syncDownloadedTracks({
    ...harness,
    getEffectiveLoopMode: () => "all",
  });

  assert.deepEqual(trackIds(harness), ["b", "a", "c"]);
  assert.equal(harness.getState().queue[0], firstTrack);
  assert.equal(harness.getState().queue[0].isFav, true);
  assert.equal(appends.length, 1);
  assert.deepEqual(
    Array.from(appends[0], (track) => track.id),
    ["c"],
  );
  assert.deepEqual(harness.playedIndices, [2]);
});

test("local downloads append only missing IDs instead of a storage-order slice", async () => {
  const harness = createHarness({
    currentPlaylistId: "local-1",
    isLocalPlaylist: true,
    queue: [
      { id: "b", url: "file://b", isLocal: true },
      { id: "c", url: "file://c", isLocal: true },
    ],
    currentTrack: { id: "c", url: "file://c", isLocal: true },
    currentTrackIndex: 1,
    isWaitingForDownload: true,
  });
  const { module, appends } = await loadTrackNormalizer({
    getDownloadedSongs: async () => [
      { id: "a", localUrl: "file://a" },
      { id: "b", localUrl: "file://b" },
      { id: "c", localUrl: "file://c" },
    ],
  });

  await module.syncDownloadedTracks({
    ...harness,
    getEffectiveLoopMode: () => "all",
  });

  assert.deepEqual(trackIds(harness), ["b", "c", "a"]);
  assert.equal(appends.length, 1);
  assert.deepEqual(
    Array.from(appends[0], (track) => track.id),
    ["a"],
  );
  assert.deepEqual(harness.playedIndices, [2]);
});

test("local candidate reads include same-count replacements", async () => {
  const { module } = await loadTrackNormalizer({
    getDownloadedSongs: async () => [
      { id: "b", localUrl: "file://b" },
      { id: "c", localUrl: "file://c" },
    ],
  });

  const tracks = await module.fetchAppendedLocalTracks("local-1", 2);

  assert.deepEqual(
    Array.from(tracks, (track) => track.id),
    ["b", "c"],
  );
  assert.equal(tracks[0].url, "file://b");
  assert.equal(tracks[0].isLocal, true);
});
