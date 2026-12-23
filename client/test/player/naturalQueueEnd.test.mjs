import assert from "node:assert/strict";
import test from "node:test";

import {
  createPlayerStoreHarness,
} from "./helpers/loadPlayerModule.mjs";

const track = (id, url = `https://${id}`) => ({
  _id: id,
  id,
  title: id.toUpperCase(),
  artist: `Artist ${id}`,
  album: `Album ${id}`,
  artwork: `https://cover/${id}`,
  url,
  cloudUrl: url,
  duration: 100,
});

const localTrack = (id) => ({
  _id: id,
  id,
  title: `Local ${id}`,
  artist: `Local Artist ${id}`,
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

test("repeat off stops naturally at the end without restarting or wrapping", async () => {
  const harness = await createPlayerStoreHarness();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "b",
    tracksOverride: [track("a"), track("b")],
  });
  await harness.getState().updateRepeatMode("off");
  harness.clearCommands();

  harness.backend.emitEnded();
  await harness.flush();

  assert.deepEqual(shortActions(harness), []);
  const state = harness.getState();
  assert.equal(state.currentTrackId, "b");
  assert.equal(state.hasEnded, true);
  assert.equal(state.isPlaying, false);
  assert.equal(state.playWhenReady, true);
  assert.equal(state.peekNext(), null);
  assert.equal(await state.next(), false);
  assert.deepEqual(shortActions(harness), []);
});

test("repeat-queue fallback wraps through native PLAY_INDEX when native queue repeat is unavailable", async () => {
  const harness = await createPlayerStoreHarness();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "b",
    tracksOverride: [track("a"), track("b")],
  });
  harness.backend.emitSnapshot({ queueRepeatAllowed: false });
  await harness.flush();
  assert.equal(harness.getState()._nativeQueueRepeatAllowed, false);
  harness.clearCommands();

  harness.backend.emitEnded();
  const wrapped = await harness.waitFor(() =>
    harness.commands.some((command) => command.action.endsWith(".PLAY_INDEX")),
  );
  assert.equal(wrapped, true);
  await harness.flush();

  assert.deepEqual(shortActions(harness), ["PLAY_INDEX"]);
  assert.equal(harness.commands[0].payload.index, 0);
  const state = harness.getState();
  assert.equal(state.currentTrackId, "a");
  assert.equal(state.currentTrackIndex, 0);
  assert.equal(state.isPlaying, true);
  assert.equal(state.hasEnded, false);
});

test("local playlist boundary waits for an unfinished download and appends completed songs in order", async () => {
  const downloading = { pl: ["l2"] };
  let downloaded = [localTrack("l1")];
  const harness = await createPlayerStoreHarness({
    downloadingPlaylists: downloading,
  });
  harness.setLocalInfo(async (id) => ({
    localUrl: `file://${id}`,
    localVideoUrl: null,
  }));
  harness.setDownloadedSongs(async () => downloaded);

  await harness.getState().changePlaylistAndPlay({
    playlistId: "local-pl",
    trackId: "l1",
    tracksOverride: [localTrack("l1")],
    isLocal: true,
  });
  assert.equal(harness.getState()._nativeQueueRepeatAllowed, false);
  harness.clearCommands();

  harness.backend.emitEnded();
  const waiting = await harness.waitFor(
    () => harness.getState().isWaitingForDownload === true,
  );
  assert.equal(waiting, true);
  assert.deepEqual(shortActions(harness), []);
  assert.equal(harness.getState().currentTrackId, "l1");
  assert.equal(harness.getState().hasEnded, true);

  downloaded = [localTrack("l1"), localTrack("l2")];
  delete downloading.pl;
  const resumed = await harness.getState().onLocalSongDownloaded();
  await harness.flush();
  assert.equal(resumed, undefined);
  assert.deepEqual(shortActions(harness), [
    "APPEND_QUEUE",
    "SET_QUEUE_LOOP_ALLOWED",
    "PLAY_INDEX",
  ]);
  assert.equal(harness.commands[0].payload.items.length, 1);
  assert.equal(harness.commands[0].payload.items[0].id, "l2");
  assert.equal(harness.commands[0].payload.items[0].uri, "file://l2");
  assert.equal(harness.commands[0].payload.items[0].artist, "Local Artist l2");
  assert.equal(harness.commands[2].payload.index, 1);

  let state = harness.getState();
  assert.equal(state.isWaitingForDownload, false);
  assert.equal(state.currentTrackId, "l2");
  assert.equal(state.currentTrackIndex, 1);
  assert.equal(state.isPlaying, true);
  assert.equal(state.isLocalPlaylist, true);
  assert.deepEqual(idsOf(state.queue), ["l1", "l2"]);

  harness.clearCommands();
  downloaded = [localTrack("l1"), localTrack("l2"), localTrack("l3")];
  harness.backend.emitEnded();
  const advanced = await harness.waitFor(() =>
    harness.commands.some((command) => command.action.endsWith(".NEXT")),
  );
  assert.equal(advanced, true);
  await harness.flush();

  assert.deepEqual(shortActions(harness), ["APPEND_QUEUE", "NEXT"]);
  assert.equal(harness.commands[0].payload.items[0].id, "l3");
  state = harness.getState();
  assert.deepEqual(idsOf(state.queue), ["l1", "l2", "l3"]);
  assert.equal(state.currentTrackId, "l3");
  assert.equal(state.currentTrackIndex, 2);
  assert.equal(state.isPlaying, true);
  assert.equal(state.hasEnded, false);
});

test("a stale local-library lookup cannot advance a newly selected track", async () => {
  const harness = await createPlayerStoreHarness();
  harness.setLocalInfo(async (id) => ({
    localUrl: `file://${id}`,
    localVideoUrl: null,
  }));
  await harness.getState().changePlaylistAndPlay({
    playlistId: "local-pl",
    trackId: "l2",
    tracksOverride: [localTrack("l1"), localTrack("l2")],
    isLocal: true,
  });

  const lookup = deferred();
  let lookupCalls = 0;
  harness.setDownloadedSongs(() => {
    lookupCalls += 1;
    return lookup.promise;
  });
  harness.clearCommands();
  harness.backend.emitEnded();
  assert.equal(
    await harness.waitFor(() => lookupCalls === 1),
    true,
  );

  await harness.getState().playByIndex(0);
  assert.equal(harness.getState().currentTrackId, "l1");
  assert.equal(harness.getState().currentTrackIndex, 0);
  harness.clearCommands();

  lookup.resolve([localTrack("l1"), localTrack("l2"), localTrack("l3")]);
  await harness.flush();

  assert.deepEqual(shortActions(harness), []);
  const state = harness.getState();
  assert.deepEqual(idsOf(state.queue), ["l1", "l2"]);
  assert.equal(state.currentTrackId, "l1");
  assert.equal(state.currentTrackIndex, 0);
  assert.equal(state.isPlaying, true);
});

test("a stale page fetch cannot advance a newly selected playlist", async () => {
  const harness = await createPlayerStoreHarness();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a")],
  });

  const pendingFetch = deferred();
  let fetchCalls = 0;
  harness.getState().setPlaylistController("p", {
    getHasNextPage: () => true,
    getIsFetchingNextPage: () => false,
    fetchNextPage: () => {
      fetchCalls += 1;
      return pendingFetch.promise;
    },
  });
  await harness.flush();
  harness.clearCommands();
  harness.backend.emitEnded();
  assert.equal(
    await harness.waitFor(() => fetchCalls === 1),
    true,
  );

  await harness.getState().changePlaylistAndPlay({
    playlistId: "q",
    trackId: "z",
    tracksOverride: [track("z")],
  });
  assert.equal(harness.getState().currentPlaylistId, "q");
  assert.equal(harness.getState().currentTrackId, "z");
  harness.clearCommands();

  pendingFetch.resolve();
  await harness.flush();

  assert.deepEqual(shortActions(harness), []);
  const state = harness.getState();
  assert.equal(state.currentPlaylistId, "q");
  assert.equal(state.currentTrackId, "z");
  assert.deepEqual(idsOf(state.queue), ["z"]);
  assert.equal(state.isPlaying, true);
});

test("smart queue chains suggestions, records history, and coalesces duplicate ended events", async () => {
  const fetchCalls = [];
  const lists = {
    a: [track("s1")],
    s1: [track("s2")],
    s2: [track("s1"), track("s3")],
  };
  const harness = await createPlayerStoreHarness({
    smartPreference: true,
    fetchSuggestedNext: async (seed, excludeIds) => {
      fetchCalls.push({ seed, excludeIds: [...excludeIds] });
      return lists[seed] || [];
    },
  });
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a")],
  });
  assert.equal(
    await harness.waitFor(
      () => harness.getState()._nativeSmartNextId === "s1",
    ),
    true,
  );
  assert.equal(harness.getState().smartNextTrack._id, "s1");
  harness.clearCommands();

  harness.backend.emitEnded();
  harness.backend.emitEnded();
  assert.equal(
    await harness.waitFor(
      () => harness.getState()._nativeSmartNextId === "s2",
    ),
    true,
  );
  await harness.flush();

  assert.equal(
    harness.commands.filter((command) =>
      command.action.endsWith(".NEXT"),
    ).length,
    1,
  );
  let state = harness.getState();
  assert.equal(state.currentTrackId, "s1");
  assert.equal(state.currentOverrideKind, "smart");
  assert.equal(state.isPlaying, true);
  assert.equal(state.hasEnded, false);
  assert.deepEqual(idsOf(state.smartHistory), []);

  harness.clearCommands();
  harness.backend.emitEnded();
  assert.equal(
    await harness.waitFor(
      () =>
        harness.getState().currentTrackId === "s2" &&
        harness.getState()._nativeSmartNextId === "s3",
    ),
    true,
  );
  await harness.flush();

  assert.equal(
    harness.commands.filter((command) =>
      command.action.endsWith(".NEXT"),
    ).length,
    1,
  );
  const smartOverride = harness.commands.find((command) =>
    command.action.endsWith(".SET_SMART_NEXT"),
  );
  assert.ok(smartOverride);
  assert.equal(smartOverride.payload.forTrackId, "s2");
  assert.equal(smartOverride.payload.track.id, "s3");
  state = harness.getState();
  assert.equal(state.currentTrackId, "s2");
  assert.equal(state.currentOverrideKind, "smart");
  assert.deepEqual(idsOf(state.smartHistory), ["s1"]);
  assert.equal(state.smartNextTrack._id, "s3");
  const seedCall = fetchCalls.find((call) => call.seed === "s2");
  assert.ok(seedCall);
  assert.equal(seedCall.excludeIds.includes("s1"), true);
});

test("a transient smart suggestion failure preserves a restored native smart override", async () => {
  let fetchCalls = 0;
  const currentTrack = track("a");
  const nativeSmartNext = track("s1");
  const harness = await createPlayerStoreHarness({
    smartPreference: true,
    fetchSuggestedNext: async () => {
      fetchCalls += 1;
      throw new Error("offline");
    },
    native: {
      queue: [currentTrack],
      currentTrack,
      currentTrackIndex: 0,
      currentPlaylistId: "p",
      isPlaying: true,
      playWhenReady: true,
      isStopped: false,
      isLoaded: true,
      repeatMode: "queue",
      queueRepeatAllowed: false,
      smartQueueEnabled: true,
      smartNextTrack: nativeSmartNext,
    },
  });

  assert.equal(
    await harness.waitFor(() => fetchCalls >= 1),
    true,
  );
  await harness.flush(12);
  assert.equal(harness.getState()._nativeSmartNextId, "s1");
  assert.equal(harness.getState().smartNextTrack._id, "s1");
  harness.clearCommands();

  harness.backend.emitEnded();
  assert.equal(
    await harness.waitFor(() =>
      harness.commands.some((command) => command.action.endsWith(".NEXT")),
    ),
    true,
  );
  await harness.flush(12);

  assert.deepEqual(shortActions(harness), ["NEXT"]);
  assert.equal(
    harness.commands.some((command) =>
      command.action.endsWith(".SET_SMART_NEXT"),
    ),
    false,
  );
  const state = harness.getState();
  assert.equal(state.currentTrackId, "s1");
  assert.equal(state.currentOverrideKind, "smart");
  assert.equal(state.isPlaying, true);
  assert.equal(state.hasEnded, false);
  assert.equal(fetchCalls >= 2, true);
});
