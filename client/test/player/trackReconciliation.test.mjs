import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  createPlayerStoreHarness,
  loadPlayerModule,
} from "./helpers/loadPlayerModule.mjs";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const trackNormalizerPath = path.resolve(
  testDir,
  "../../src/player/trackNormalizer.js",
);

const richTrack = (id) => ({
  _id: id,
  id,
  title: `Title ${id}`,
  artist: `Artist ${id}`,
  album: `Album ${id}`,
  artwork: `cover-${id}`,
  url: `https://${id}`,
  cloudUrl: `https://${id}`,
  duration: 150,
  isFav: true,
  metadata: {
    artists: [`Artist ${id}`],
    album_or_movie: `Album ${id}`,
    custom: "keep",
  },
});

const localTrack = (id) => ({
  _id: id,
  id,
  title: `Local ${id}`,
  artist: `Artist ${id}`,
  localUrl: `file://${id}`,
  duration: 120,
});

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const shortActions = (harness) =>
  harness.commands.map((command) => command.action.split(".").pop());

const idsOf = (items) =>
  Array.from(items || [], (item) => String(item._id ?? item.id ?? item));

test("track normalization keeps lightweight metadata and resolves local and cloud sources", async () => {
  const localInfoById = {};
  const normalizer = await loadPlayerModule(trackNormalizerPath, {
    "@services/downloads/downloadService": {
      getDownloadedSongs: async () => [],
      getLocalSongInfo: async (id) => localInfoById[id] || null,
    },
    "@services/lyricsService.js": {
      getLyricsForTrack: async () => null,
    },
  });

  const raw = {
    _id: "m1",
    title: "Fallback Title",
    artist: "Fallback Artist",
    album: "Fallback Album",
    url: "https://cloud/m1",
    cloudUrl: "https://cloud/m1",
    cloudVideoUrl: "https://video/m1",
    duration: 185,
    metadata: {
      title: "Meta Title",
      artists: ["One", "Two"],
      album_or_movie: "Movie Y",
      language: "en",
      extra: "keep",
      similar_tracks: ["drop"],
      similar_artists: ["drop"],
      semantic_summary: "drop",
    },
  };
  const cloud = await normalizer.normalizeTrack(raw);
  assert.equal(cloud.url, "https://cloud/m1");
  assert.equal(cloud.cloudUrl, "https://cloud/m1");
  assert.equal(cloud.isLocal, false);
  assert.equal(cloud.duration, 185);
  assert.equal(cloud.metadata.title, "Meta Title");
  assert.deepEqual(Array.from(cloud.metadata.artists), ["One", "Two"]);
  assert.equal(cloud.metadata.album_or_movie, "Movie Y");
  assert.equal(cloud.metadata.language, "en");
  assert.equal(cloud.metadata.extra, "keep");
  assert.equal(cloud.metadata.similar_tracks, undefined);
  assert.equal(cloud.metadata.similar_artists, undefined);
  assert.equal(cloud.metadata.semantic_summary, undefined);

  localInfoById.m1 = {
    localUrl: "file://m1",
    localVideoUrl: "file://m1-video",
  };
  const local = await normalizer.normalizeTrack(raw);
  assert.equal(local.url, "file://m1");
  assert.equal(local.cloudUrl, "https://cloud/m1");
  assert.equal(local.videoUrl, "file://m1-video");
  assert.equal(local.cloudVideoUrl, "https://video/m1");
  assert.equal(local.isLocal, true);
  assert.equal(local.metadata.extra, "keep");

  const reverted = await normalizer.normalizeTrack({
    _id: "m2",
    title: "Local Only",
    isLocal: true,
    url: "file://m2",
    cloudUrl: "https://cloud/m2",
    duration: 90,
    metadata: { artists: ["Solo"], custom: true },
  });
  assert.equal(reverted.isLocal, false);
  assert.equal(reverted.url, "https://cloud/m2");
  assert.equal(reverted.cloudUrl, "https://cloud/m2");
  assert.deepEqual(Array.from(reverted.metadata.artists), ["Solo"]);
  assert.equal(reverted.metadata.custom, true);
});

test("cloud download swaps future tracks through REPLACE_ITEM while preserving metadata and lyrics", async () => {
  const harness = await createPlayerStoreHarness({
    getLyricsForTrack: async () => ({
      lyrics: "line one",
      lyricsAsText: "line one",
      synced: true,
    }),
  });
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [richTrack("a"), richTrack("b"), richTrack("c")],
  });
  await harness.waitFor(
    () => harness.getState().currentTrack?.lyrics === "line one",
  );
  harness.setLocalInfo(async (id) =>
    id === "b"
      ? { localUrl: "file://b", localVideoUrl: "file://b-video" }
      : null,
  );
  harness.clearCommands();

  await harness.getState().onLocalSongDownloaded();
  await harness.flush();

  assert.deepEqual(shortActions(harness), ["REPLACE_ITEM"]);
  const payload = harness.commands[0].payload;
  assert.equal(payload.id, "b");
  assert.equal(payload.item.uri, "file://b");
  assert.equal(payload.item.isLocal, true);
  assert.equal(payload.item.title, "Title b");
  assert.equal(payload.item.artist, "Artist b");
  assert.equal(payload.item.album, "Album b");
  assert.equal(payload.item.artwork, "cover-b");
  assert.equal(payload.item.durationMs, 150000);

  let state = harness.getState();
  assert.deepEqual(idsOf(state.queue), ["a", "b", "c"]);
  const downloaded = state.queue[1];
  assert.equal(downloaded.url, "file://b");
  assert.equal(downloaded.cloudUrl, "https://b");
  assert.equal(downloaded.isLocal, true);
  assert.equal(downloaded.videoUrl, "file://b-video");
  assert.equal(downloaded.artist, "Artist b");
  assert.equal(downloaded.album, "Album b");
  assert.equal(downloaded.artwork, "cover-b");
  assert.equal(downloaded.isFav, true);
  assert.equal(downloaded.metadata.custom, "keep");
  assert.equal(state.currentTrackId, "a");
  assert.equal(state.currentTrack.lyrics, "line one");
  assert.equal(state.currentTrack.isFav, true);
  assert.equal(state.currentTrack.metadata.custom, "keep");
  assert.deepEqual(
    Array.from(harness.backend.snapshot().queue, (item) => [
      item.id,
      item.uri,
      item.isLocal,
    ]),
    [
      ["a", "https://a", false],
      ["b", "file://b", true],
      ["c", "https://c", false],
    ],
  );

  harness.backend.emitSnapshot({ positionMs: 4000 });
  await harness.flush();
  state = harness.getState();
  assert.equal(state.queue[1].url, "file://b");
  assert.equal(state.queue[1].isLocal, true);
  assert.equal(state.queue[1].metadata.custom, "keep");
  assert.equal(state.currentTrack.lyrics, "line one");
});

test("active-track source updates preserve richer metadata, lyrics, and favorites without replacing native playback", async () => {
  const harness = await createPlayerStoreHarness({
    getLyricsForTrack: async () => ({
      lyrics: "line one",
      lyricsAsText: "line one",
      synced: true,
    }),
  });
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "b",
    tracksOverride: [richTrack("b")],
  });
  await harness.waitFor(
    () => harness.getState().currentTrack?.lyrics === "line one",
  );

  const lookup = deferred();
  const started = deferred();
  harness.setLocalInfo((id) => {
    if (id !== "b") return Promise.resolve(null);
    started.resolve();
    return lookup.promise;
  });
  harness.clearCommands();

  const syncing = harness.getState().onLocalSongDownloaded();
  await started.promise;
  harness.backend.emitSnapshot({ positionMs: 5000 });
  await harness.flush();
  lookup.resolve({
    localUrl: "file://b",
    localVideoUrl: "file://b-video",
  });
  await syncing;
  await harness.flush();

  assert.deepEqual(shortActions(harness), []);
  const state = harness.getState();
  assert.equal(state.currentTrack.url, "file://b");
  assert.equal(state.currentTrack.isLocal, true);
  assert.equal(state.currentTrack.videoUrl, "file://b-video");
  assert.equal(state.currentTrack.lyrics, "line one");
  assert.equal(state.currentTrack.isFav, true);
  assert.equal(state.currentTrack.artist, "Artist b");
  assert.equal(state.currentTrack.album, "Album b");
  assert.equal(state.currentTrack.artwork, "cover-b");
  assert.equal(state.currentTrack.metadata.custom, "keep");
  assert.equal(state.queue[0].url, "file://b");
  assert.equal(state.queue[0].isFav, true);
  assert.equal(harness.backend.snapshot().currentTrack.uri, "https://b");
  assert.equal(harness.backend.snapshot().currentTrack.isLocal, false);

  harness.backend.emitSnapshot({ positionMs: 6000 });
  await harness.flush();
  const afterSnapshot = harness.getState();
  assert.equal(afterSnapshot.currentTrack.url, "file://b");
  assert.equal(afterSnapshot.currentTrack.isLocal, true);
  assert.equal(afterSnapshot.currentTrack.videoUrl, "file://b-video");
  assert.equal(afterSnapshot.currentTrack.lyrics, "line one");
  assert.equal(afterSnapshot.queue[0].url, "file://b");
  assert.equal(afterSnapshot.queue[0].isFav, true);
});

test("download reversion restores cloud URLs through REPLACE_ITEM and preserves tracks appended during lookup", async () => {
  const harness = await createPlayerStoreHarness({
    getLocalSongInfo: async (id) =>
      id === "b" ? { localUrl: "file://b" } : null,
  });
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [richTrack("a"), richTrack("b")],
  });
  assert.equal(harness.getState().queue[1].url, "file://b");
  assert.equal(harness.getState().queue[1].isLocal, true);

  const lookup = deferred();
  const started = deferred();
  harness.setLocalInfo((id) => {
    if (id !== "b") return Promise.resolve(null);
    started.resolve();
    return lookup.promise;
  });
  harness.clearCommands();

  const reverting = harness.getState().onLocalSongDeleted("b");
  await started.promise;
  await harness.getState().appendToQueue("p", [richTrack("c")]);
  await harness.flush();
  assert.deepEqual(idsOf(harness.getState().queue), ["a", "b", "c"]);

  lookup.resolve(null);
  await reverting;
  await harness.flush();

  assert.deepEqual(shortActions(harness), ["APPEND_QUEUE", "REPLACE_ITEM"]);
  const replace = harness.commands[1];
  assert.equal(replace.payload.id, "b");
  assert.equal(replace.payload.item.uri, "https://b");
  assert.equal(replace.payload.item.isLocal, false);
  assert.equal(replace.payload.item.title, "Title b");
  assert.equal(replace.payload.item.artist, "Artist b");

  const state = harness.getState();
  assert.deepEqual(idsOf(state.queue), ["a", "b", "c"]);
  const reverted = state.queue[1];
  assert.equal(reverted.url, "https://b");
  assert.equal(reverted.cloudUrl, "https://b");
  assert.equal(reverted.isLocal, false);
  assert.equal(reverted.artist, "Artist b");
  assert.equal(reverted.album, "Album b");
  assert.equal(reverted.artwork, "cover-b");
  assert.equal(reverted.isFav, true);
  assert.equal(reverted.metadata.custom, "keep");
  const appended = state.queue[2];
  assert.equal(appended._id, "c");
  assert.equal(appended.url, "https://c");
  assert.equal(appended.isFav, true);
  assert.equal(appended.metadata.custom, "keep");
  assert.equal(state.currentTrackId, "a");
  assert.equal(state.currentTrackIndex, 0);
  assert.deepEqual(
    Array.from(harness.backend.snapshot().queue, (item) => [
      item.id,
      item.uri,
    ]),
    [
      ["a", "https://a"],
      ["b", "https://b"],
      ["c", "https://c"],
    ],
  );
});

test("dedicated local playlist appends only missing downloaded IDs and preserves order and metadata", async () => {
  const localInfo = {};
  for (const id of ["l1", "l2", "l3"]) {
    localInfo[id] = { localUrl: `file://${id}` };
  }
  const l1 = { ...localTrack("l1"), isFav: true };
  const l2 = {
    ...localTrack("l2"),
    metadata: {
      artists: ["Artist l2", "Second l2"],
      album_or_movie: "Album l2",
      custom: "keep",
    },
  };
  const l3 = { ...localTrack("l3"), isFav: true };
  const downloaded = [l1, l2, l3];
  const harness = await createPlayerStoreHarness({
    getLocalSongInfo: async (id) => localInfo[id] || null,
  });
  harness.setDownloadedSongs(async () => downloaded);

  await harness.getState().changePlaylistAndPlay({
    playlistId: "local-pl",
    trackId: "l3",
    tracksOverride: [l3, l1],
    isLocal: true,
  });
  harness.clearCommands();

  await harness.getState().onLocalSongDownloaded();
  await harness.flush();

  assert.deepEqual(shortActions(harness), ["APPEND_QUEUE"]);
  const payload = harness.commands[0].payload;
  assert.equal(payload.items.length, 1);
  assert.equal(payload.items[0].id, "l2");
  assert.equal(payload.items[0].uri, "file://l2");
  assert.equal(payload.items[0].title, "Local l2");
  assert.equal(payload.items[0].artist, "Artist l2");
  assert.equal(payload.items[0].album, "Album l2");
  assert.equal(payload.items[0].durationMs, 120000);

  const state = harness.getState();
  assert.deepEqual(idsOf(state.queue), ["l3", "l1", "l2"]);
  assert.equal(state.queue[0].isFav, true);
  assert.equal(state.queue[1].isFav, true);
  const appended = state.queue[2];
  assert.equal(appended.url, "file://l2");
  assert.equal(appended.isLocal, true);
  assert.equal(appended.metadata.custom, "keep");
  assert.deepEqual(Array.from(appended.metadata.artists), [
    "Artist l2",
    "Second l2",
  ]);
  assert.equal(state.currentTrackId, "l3");
  assert.equal(state.currentTrackIndex, 0);
  assert.equal(state.isPlaying, true);
  assert.deepEqual(
    Array.from(harness.backend.snapshot().queue, (item) => item.id),
    ["l3", "l1", "l2"],
  );
});

test("a stale local-library read cannot replace another playlist", async () => {
  const harness = await createPlayerStoreHarness();
  harness.setLocalInfo(async (id) => ({ localUrl: `file://${id}` }));
  await harness.getState().changePlaylistAndPlay({
    playlistId: "local-pl",
    trackId: "l1",
    tracksOverride: [localTrack("l1")],
    isLocal: true,
  });

  const lookup = deferred();
  let lookupCalls = 0;
  harness.setDownloadedSongs(() => {
    lookupCalls += 1;
    return lookup.promise;
  });
  const syncing = harness.getState().onLocalSongDownloaded();
  assert.equal(
    await harness.waitFor(() => lookupCalls === 1),
    true,
  );

  await harness.getState().changePlaylistAndPlay({
    playlistId: "q",
    trackId: "z",
    tracksOverride: [richTrack("z")],
  });
  assert.equal(harness.getState().currentPlaylistId, "q");
  assert.equal(harness.getState().currentTrackId, "z");
  harness.clearCommands();

  lookup.resolve([localTrack("l1"), localTrack("l2")]);
  await syncing;
  await harness.flush();

  assert.deepEqual(shortActions(harness), []);
  const state = harness.getState();
  assert.equal(state.currentPlaylistId, "q");
  assert.deepEqual(idsOf(state.queue), ["z"]);
  assert.deepEqual(
    Array.from(harness.backend.snapshot().queue, (item) => item.id),
    ["z"],
  );
});

test("large shuffled local playlists append the remaining page once without reordering loaded tracks", async () => {
  const localTracks = Array.from({ length: 25 }, (_, index) => ({
    ...localTrack(`t${index}`),
    metadata: { artists: [`Artist t${index}`] },
  }));
  const harness = await createPlayerStoreHarness();
  harness.setLocalInfo(async (id) => ({ localUrl: `file://${id}` }));

  await harness.getState().changePlaylistAndPlay({
    playlistId: "local-pl",
    trackId: "t0",
    tracksOverride: localTracks,
    isLocal: true,
    isRandomPlaylist: true,
    randomSeed: 7,
  });
  let state = harness.getState();
  assert.equal(state.queue.length, 20);
  assert.equal(state.queue[0]._id, "t0");
  assert.equal(state.currentTrackIndex, 0);
  assert.equal(state._nativeQueueRepeatAllowed, false);
  assert.equal(state.getEffectiveLoopMode(), "none");
  const initialOrder = idsOf(state.queue);
  const initialUrls = Array.from(state.queue, (item) => item.url);
  const expectedCurrent = initialOrder[17];
  assert.equal(
    state.playlistControllers["local-pl"].getHasNextPage(),
    true,
  );
  harness.clearCommands();

  assert.equal(await state.playByIndex(17), true);
  assert.equal(
    await harness.waitFor(() => harness.getState().queue.length === 25),
    true,
  );
  await harness.flush();

  assert.deepEqual(shortActions(harness), [
    "PLAY_INDEX",
    "APPEND_QUEUE",
    "SET_QUEUE_PAGINATION",
    "SET_QUEUE_LOOP_ALLOWED",
  ]);
  assert.equal(harness.commands[0].payload.index, 17);
  assert.equal(harness.commands[1].payload.items.length, 5);
  assert.equal(harness.commands[2].payload.hasMore, false);
  assert.equal(harness.commands[3].payload.allowed, true);

  state = harness.getState();
  const finalOrder = idsOf(state.queue);
  assert.equal(finalOrder.length, 25);
  assert.equal(new Set(finalOrder).size, 25);
  assert.deepEqual(finalOrder.slice(0, 20), initialOrder);
  assert.deepEqual(
    Array.from(state.queue.slice(0, 20), (item) => item.url),
    initialUrls,
  );
  const expectedAppended = Array.from({ length: 25 }, (_, index) => `t${index}`)
    .filter((id) => !initialOrder.includes(id))
    .sort();
  assert.deepEqual(
    finalOrder.slice(20).slice().sort(),
    expectedAppended,
  );
  assert.equal(state.currentTrackId, expectedCurrent);
  assert.equal(state.currentTrackIndex, 17);
  assert.equal(state.isPlaying, true);
  assert.equal(state._nativeQueueRepeatAllowed, true);
  assert.equal(state.getEffectiveLoopMode(), "all");
  assert.equal(
    state.playlistControllers["local-pl"].getHasNextPage(),
    false,
  );
  assert.deepEqual(
    Array.from(harness.backend.snapshot().queue, (item) => item.id),
    finalOrder,
  );
});

test("large shuffled local playlists keep chunk continuation active with a persisted final-page descriptor", async () => {
  const localTracks = Array.from({ length: 25 }, (_, index) => ({
    ...localTrack(`t${index}`),
    metadata: { artists: [`Artist t${index}`] },
  }));
  const harness = await createPlayerStoreHarness();
  harness.setLocalInfo(async (id) => ({ localUrl: `file://${id}` }));

  await harness.getState().changePlaylistAndPlay({
    playlistId: "local-pl",
    trackId: "t0",
    tracksOverride: localTracks,
    isLocal: true,
    isRandomPlaylist: true,
    randomSeed: 7,
    queuePagination: {
      source: "local",
      playlistId: "pl",
      nextPageParam: null,
      random: true,
      seed: 7,
    },
    queueHasMore: false,
  });
  let state = harness.getState();
  assert.equal(state.queue.length, 20);
  assert.equal(state.queueHasMore, true);
  assert.equal(state.queuePaginationByPlaylist["local-pl"].hasMore, true);
  assert.equal(state._nativeQueueRepeatAllowed, false);
  const initialOrder = idsOf(state.queue);
  harness.clearCommands();

  assert.equal(await state.playByIndex(17), true);
  assert.equal(
    await harness.waitFor(() => harness.getState().queue.length === 25),
    true,
  );
  await harness.flush();

  assert.deepEqual(shortActions(harness), [
    "PLAY_INDEX",
    "APPEND_QUEUE",
    "SET_QUEUE_PAGINATION",
    "SET_QUEUE_LOOP_ALLOWED",
  ]);
  state = harness.getState();
  const finalOrder = idsOf(state.queue);
  assert.deepEqual(finalOrder.slice(0, 20), initialOrder);
  assert.equal(state.queueHasMore, false);
  assert.equal(state.queuePaginationByPlaylist["local-pl"].hasMore, false);
  assert.equal(state._nativeQueueRepeatAllowed, true);
});

test("in-flight timeline sync preserves optimistic source, queue, and playNext edits", async () => {
  const harness = await createPlayerStoreHarness();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [richTrack("a"), richTrack("b"), richTrack("c")],
  });
  await harness.getState().addToPlayNext(richTrack("p0"));
  await harness.waitFor(
    () => harness.getState().playNextQueue.length === 1,
  );
  await harness.flush();
  harness.clearCommands();
  harness.setLocalInfo(async (id) =>
    id === "c" ? { localUrl: "file://c" } : null,
  );

  let releaseTimeline;
  const timelineGate = new Promise((resolve) => {
    releaseTimeline = resolve;
  });
  let timelineStartedResolve;
  const timelineStarted = new Promise((resolve) => {
    timelineStartedResolve = resolve;
  });
  let gated = false;
  harness.backend.setTimelinePartHook(async (read) => {
    const part = read();
    if (!gated) {
      gated = true;
      timelineStartedResolve();
      await timelineGate;
    }
    return part;
  });

  harness.backend.emitSnapshot({
    queue: [richTrack("a"), richTrack("b"), richTrack("c"), richTrack("d")],
  });
  await timelineStarted;

  const downloading = harness.getState().onLocalSongDownloaded();
  await harness.flush();
  assert.equal(harness.getState().queue[2].url, "file://c");
  assert.equal(harness.getState().queue[2].isLocal, true);

  const removingFromQueue = harness.getState().removeFromQueue("b");
  harness.getState().removeFromPlayNext("p0");
  let staleItemReadded = false;
  const unsubscribe = harness.store.subscribe((state) => {
    if (
      state.queue.some((track) => String(track._id ?? track.id) === "b") ||
      state.playNextQueue.some(
        (track) => String(track._id ?? track.id) === "p0",
      )
    ) {
      staleItemReadded = true;
    }
  });

  releaseTimeline();
  await downloading;
  assert.equal(await removingFromQueue, true);
  await harness.waitFor(
    () => harness.backend.getState().playNext.length === 0,
  );
  await harness.flush();
  unsubscribe();

  assert.equal(staleItemReadded, false);
  const state = harness.getState();
  assert.deepEqual(idsOf(state.queue), ["a", "c", "d"]);
  assert.deepEqual(idsOf(state.playNextQueue), []);
  const downloaded = state.queue[1];
  assert.equal(downloaded.url, "file://c");
  assert.equal(downloaded.cloudUrl, "https://c");
  assert.equal(downloaded.isLocal, true);
  assert.equal(downloaded.metadata.custom, "keep");
  assert.equal(state.currentTrackId, "a");
});
