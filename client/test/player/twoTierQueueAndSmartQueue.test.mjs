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

const actionNames = (harness) =>
  harness.commands.map((command) => command.action);

const commandNames = (harness, suffix) =>
  harness.commands
    .map((command) => command.action)
    .filter((action) => action.endsWith(`.${suffix}`));

const idsOf = (items) =>
  Array.from(items || [], (item) => String(item._id ?? item.id ?? item));

const stateIds = (harness, key) =>
  idsOf(harness.getState()[key]);

test("hydrates native snapshots, preserves rich metadata and lyrics, and dedupes revisions", async () => {
  const harness = await createPlayerStoreHarness({
    getLyricsForTrack: async () => ({ lyrics: "line one", synced: true }),
  });
  const richTrack = {
    ...track("a"),
    title: "Rich Title",
    artist: "Rich Artist",
    duration: 180,
  };

  const started = await harness.getState().changePlaylistAndPlay({
    playlistId: "playlist-1",
    trackId: "a",
    tracksOverride: [richTrack],
  });
  assert.equal(started, true);
  await harness.waitFor(
    () => harness.getState().currentTrack?.lyrics === "line one",
  );

  const state = harness.getState();
  assert.equal(state.playWhenReady, true);
  assert.equal(state.playbackRate, 1);
  assert.equal(state.currentTrack.artist, "Rich Artist");
  assert.equal(state.currentTrack.metadata.artists[0], "Rich Artist");
  assert.equal(state.currentTrack.lyrics, "line one");

  const snapshot = harness.backend.snapshot();
  const widgetCalls = harness.services.widgetCalls.length;
  harness.backend.emitRawSnapshot({ ...snapshot, error: "duplicate" });
  await harness.flush();
  assert.equal(harness.getState().error, null);
  assert.equal(harness.services.widgetCalls.length, widgetCalls);

  harness.backend.emitRawSnapshot({
    ...snapshot,
    error: "newer timestamp",
    updatedAtMs: snapshot.updatedAtMs + 1,
  });
  await harness.flush();
  assert.equal(harness.getState().error, "newer timestamp");

  harness.backend.emitSnapshot({ positionMs: 42000 });
  await harness.flush();
  const hydrated = harness.getState();
  assert.equal(hydrated.currentTrack.artist, "Rich Artist");
  assert.equal(hydrated.currentTrack.album, "Album a");
  assert.equal(hydrated.currentTrack.artwork, "https://cover/a");
  assert.equal(hydrated.currentTrack.lyrics, "line one");
  assert.equal(harness.backend.snapshot().playWhenReady, true);
});

test("changePlaylistAndPlay creates the native queue with identity metadata and repeat policy", async () => {
  const harness = await createPlayerStoreHarness();
  harness.clearCommands();

  const tracks = [track("a"), track("b"), track("c")];
  const started = await harness.getState().changePlaylistAndPlay({
    playlistId: "cloud-playlist",
    trackId: "b",
    tracksOverride: tracks,
    isRandomPlaylist: true,
    randomSeed: 42,
  });

  assert.equal(started, true);
  assert.deepEqual(actionNames(harness), ["expo.modules.music.SET_QUEUE"]);
  const payload = harness.commands[0].payload;
  assert.equal(payload.startIndex, 1);
  assert.equal(payload.playWhenReady, true);
  assert.equal(payload.repeatMode, "queue");
  assert.equal(payload.queueRepeatAllowed, true);
  assert.equal(payload.smartQueueEnabled, false);
  assert.deepEqual(
    {
      playlistId: payload.meta.playlistId,
      isRandomPlaylist: payload.meta.isRandomPlaylist,
      randomSeed: payload.meta.randomSeed,
      isLocalPlaylist: payload.meta.isLocalPlaylist,
    },
    {
      playlistId: "cloud-playlist",
      isRandomPlaylist: true,
      randomSeed: 42,
      isLocalPlaylist: false,
    },
  );
  assert.deepEqual(
    payload.items.map((item) => item.id),
    ["a", "b", "c"],
  );
  assert.equal(payload.items[1].uri, "https://b");
  assert.equal(payload.items[1].durationMs, 100000);
  assert.equal(payload.items[1].title, "B");
  assert.equal(payload.items[1].artist, "Artist b");

  const state = harness.getState();
  assert.equal(state.queue.length, 3);
  assert.equal(state.currentTrackId, "b");
  assert.equal(state.currentTrackIndex, 1);
  assert.equal(state.isPlaying, true);
  assert.equal(state.isStopped, false);
  assert.equal(state.isRandomPlaylist, true);
  assert.equal(state.randomSeed, 42);
  assert.ok(state.player);
  assert.equal(state.getEffectiveLoopMode(), "all");
});

test("changePlaylistAndPlay reuses the native queue for future URL swaps, extension, and tail replacement", async () => {
  const harness = await createPlayerStoreHarness();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a"), track("b"), track("c")],
  });

  harness.clearCommands();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [
      track("a"),
      track("b", "https://b-new"),
      track("c"),
    ],
  });
  assert.deepEqual(actionNames(harness), [
    "expo.modules.music.REPLACE_ITEM",
  ]);
  assert.equal(harness.commands[0].payload.id, "b");
  assert.equal(harness.commands[0].payload.item.uri, "https://b-new");
  assert.equal(harness.getState().queue[1].url, "https://b-new");

  harness.clearCommands();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [
      track("a"),
      track("b", "https://b-new"),
      track("c"),
      track("d"),
    ],
  });
  assert.deepEqual(actionNames(harness), [
    "expo.modules.music.APPEND_QUEUE",
  ]);
  assert.deepEqual(
    harness.commands[0].payload.items.map((item) => item.id),
    ["d"],
  );
  assert.deepEqual(
    idsOf(harness.getState().queue),
    ["a", "b", "c", "d"],
  );

  harness.clearCommands();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [
      track("a"),
      track("b", "https://b-new"),
      track("d"),
      track("e"),
    ],
  });
  assert.deepEqual(
    actionNames(harness).map((action) => action.split(".").pop()),
    ["REMOVE_QUEUE", "APPEND_QUEUE"],
  );
  assert.deepEqual(
    harness.commands[0].payload.ids,
    ["b", "c", "d"],
  );
  assert.deepEqual(
    harness.commands[1].payload.items.map((item) => item.id),
    ["b", "d", "e"],
  );
  assert.deepEqual(
    idsOf(harness.getState().queue),
    ["a", "b", "d", "e"],
  );
});

test("switching tracks reuses the timeline with PLAY_INDEX and respects paused current playback", async () => {
  const harness = await createPlayerStoreHarness();
  const tracks = [track("a"), track("b"), track("c")];
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: tracks,
  });

  harness.clearCommands();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "b",
    tracksOverride: tracks,
  });
  assert.deepEqual(actionNames(harness), [
    "expo.modules.music.PLAY_INDEX",
  ]);
  assert.equal(harness.commands[0].payload.index, 1);
  assert.equal(harness.getState().currentTrackId, "b");
  assert.equal(harness.getState().isPlaying, true);

  harness.clearCommands();
  assert.equal(await harness.getState().playPause(), true);
  harness.clearCommands();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "b",
    tracksOverride: tracks,
  });
  assert.deepEqual(actionNames(harness), ["expo.modules.music.PLAY"]);
  assert.equal(harness.getState().currentTrackId, "b");
  assert.equal(harness.getState().isPlaying, true);

  harness.clearCommands();
  assert.equal(await harness.getState().playByIndex(1), true);
  assert.deepEqual(
    actionNames(harness).map((action) => action.split(".").pop()),
    ["SEEK_TO", "PLAY"],
  );
  assert.deepEqual(harness.commands[0].payload, { positionMs: 0 });
});

test("appendToQueue rejects stale identity and keeps repeat policy off while a final-page append is pending", async () => {
  const harness = await createPlayerStoreHarness();
  let hasNextPage = true;
  const controller = {
    getHasNextPage: () => hasNextPage,
    getIsFetchingNextPage: () => false,
    fetchNextPage: async () => {},
  };
  harness.getState().setPlaylistController("p", controller);
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a"), track("b")],
  });
  assert.equal(harness.getState()._nativeQueueRepeatAllowed, false);
  assert.equal(harness.getState().getEffectiveLoopMode(), "none");

  harness.clearCommands();
  assert.equal(
    await harness.getState().appendToQueue("other", [track("x")]),
    false,
  );
  assert.equal(
    await harness.getState().appendToQueue("p", [track("x")], true, null),
    false,
  );
  assert.equal(harness.commands.length, 0);

  let resolveLocalInfo;
  const pendingLocalInfo = new Promise((resolve) => {
    resolveLocalInfo = resolve;
  });
  harness.setLocalInfo((id) =>
    id === "c" ? pendingLocalInfo : Promise.resolve(null),
  );

  const pendingAppend = harness.getState().appendToQueue("p", [track("c")]);
  harness.getState().unregisterPlaylistController("p");
  await harness.flush();
  assert.deepEqual(
    actionNames(harness).map((action) => action.split(".").pop()),
    ["SET_QUEUE_PAGINATION"],
  );

  resolveLocalInfo(null);
  assert.equal(await pendingAppend, true);
  await harness.flush();

  assert.deepEqual(
    actionNames(harness).map((action) => action.split(".").pop()),
    ["SET_QUEUE_PAGINATION", "APPEND_QUEUE", "SET_QUEUE_LOOP_ALLOWED"],
  );
  assert.equal(harness.commands[2].payload.allowed, true);
  assert.deepEqual(
    idsOf(harness.getState().queue),
    ["a", "b", "c"],
  );
  assert.equal(harness.getState()._nativeQueueRepeatAllowed, true);
});

test("play-next actions mutate the native timeline, dedupe, and preserve the main queue anchor", async () => {
  const harness = await createPlayerStoreHarness();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a"), track("b")],
  });

  harness.clearCommands();
  const added = await harness.getState().addToPlayNext(track("t1"));
  assert.equal(added.added, true);
  assert.equal(added.startedPlayback, false);
  assert.deepEqual(actionNames(harness), [
    "expo.modules.music.ADD_PLAY_NEXT",
  ]);
  assert.equal(harness.commands[0].payload.track.id, "t1");
  assert.deepEqual(
    idsOf(harness.getState().playNextQueue),
    ["t1"],
  );
  assert.deepEqual(
    idsOf(harness.getState().queue),
    ["a", "b"],
  );
  assert.equal(harness.getState().isPlayingFromPlayNext, false);

  const duplicate = await harness.getState().addToPlayNext(track("t1"));
  assert.equal(duplicate.added, false);
  assert.equal(harness.commands.length, 1);

  const removed = harness.getState().removeFromPlayNext("t1");
  assert.equal(removed, true);
  assert.equal(harness.getState().playNextQueue.length, 0);
  await harness.flush();
  assert.equal(
    harness.commands[1].action,
    "expo.modules.music.REMOVE_PLAY_NEXT",
  );
  assert.deepEqual(harness.commands[1].payload, { id: "t1" });

  harness.clearCommands();
  await harness.getState().addToPlayNext(track("t2"));
  harness.clearCommands();
  assert.equal(harness.getState().clearPlayNextQueue(), true);
  assert.equal(harness.getState().playNextQueue.length, 0);
  await harness.flush();
  assert.deepEqual(actionNames(harness), [
    "expo.modules.music.CLEAR_PLAY_NEXT",
  ]);

  harness.clearCommands();
  await harness.getState().addToPlayNext(track("t3"));
  await harness.getState().addToPlayNext(track("t4"));
  await harness.getState().next();
  assert.equal(harness.getState().currentTrackId, "t3");
  assert.equal(harness.getState().currentOverrideKind, "playNext");
  assert.equal(harness.getState().isPlayingFromPlayNext, true);
  assert.equal(harness.getState().currentTrackIndex, 0);
  assert.deepEqual(
    idsOf(harness.getState().playNextQueue),
    ["t4"],
  );

  await harness.getState().next();
  assert.equal(harness.getState().currentTrackId, "t4");
  assert.equal(harness.getState().currentOverrideKind, "playNext");

  await harness.getState().next();
  assert.equal(harness.getState().currentTrackId, "b");
  assert.equal(harness.getState().currentOverrideKind, null);
  assert.equal(harness.getState().currentTrackIndex, 1);

  const idleHarness = await createPlayerStoreHarness();
  idleHarness.clearCommands();
  const idleAdd = await idleHarness.getState().addToPlayNext(track("cold"));
  assert.equal(idleAdd.added, true);
  assert.equal(idleAdd.startedPlayback, true);
  assert.deepEqual(actionNames(idleHarness), [
    "expo.modules.music.ADD_PLAY_NEXT",
  ]);
  assert.equal(idleHarness.getState().currentTrackId, "cold");
  assert.equal(idleHarness.getState().currentOverrideKind, "playNext");
  assert.equal(idleHarness.getState().currentTrackIndex, -1);
  assert.equal(idleHarness.getState().isPlaying, true);
});

test("refreshSmartSuggestions updates UI suggestions while disabled without sending a native smart override", async () => {
  const fetchCalls = [];
  const harness = await createPlayerStoreHarness();
  harness.setSuggestedNext(async (seed, excludeIds) => {
    fetchCalls.push({ seed, excludeIds });
    return [track("a"), track("t"), track("s1")];
  });
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a"), track("b")],
  });
  await harness.getState().addToPlayNext(track("t"));
  harness.clearCommands();

  const result = await harness.getState().refreshSmartSuggestions({
    force: true,
  });
  assert.equal(result.failed, false);
  assert.deepEqual(
    idsOf(harness.getState().smartSuggestions),
    ["t", "s1"],
  );
  assert.equal(harness.getState().smartNextTrack._id, "s1");
  assert.equal(fetchCalls.length, 1);
  assert.ok(fetchCalls[0].excludeIds.includes("t"));
  assert.equal(commandNames(harness, "SET_SMART_NEXT").length, 0);
});

test("toggling Smart Queue sends validated native overrides and drops stale async suggestions", async () => {
  let resolveForB;
  const fetchCalls = [];
  const harness = await createPlayerStoreHarness({
    fetchSuggestedNext: async (seed, excludeIds) => {
      fetchCalls.push({ seed, excludeIds: [...excludeIds] });
      if (seed === "b") {
        return new Promise((resolve) => {
          resolveForB = resolve;
        });
      }
      if (seed === "a") {
        return [track("a"), track("t"), track("sA")];
      }
      return [];
    },
  });
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a"), track("b")],
  });
  await harness.getState().addToPlayNext(track("t"));
  harness.clearCommands();

  assert.equal(harness.getState().toggleSmartQueue(), true);
  await harness.waitFor(
    () => harness.getState()._nativeSmartNextId === "sA",
  );
  assert.equal(harness.services.smartPreference, true);
  const enabledPayload = harness.commands.find((command) =>
    command.action.endsWith("SET_SMART_QUEUE_ENABLED"),
  ).payload;
  assert.deepEqual(enabledPayload, { enabled: true });
  const firstOverride = harness.commands.find((command) =>
    command.action.endsWith("SET_SMART_NEXT"),
  ).payload;
  assert.equal(firstOverride.forTrackId, "a");
  assert.equal(firstOverride.track.id, "sA");
  assert.equal(harness.getState().smartNextTrack._id, "sA");
  const aCall = fetchCalls.find((call) => call.seed === "a");
  assert.ok(aCall.excludeIds.includes("t"));

  harness.clearCommands();
  await harness.getState().playByIndex(1);
  await harness.waitFor(() =>
    fetchCalls.some((call) => call.seed === "b"),
  );
  await harness.getState().playByIndex(0);
  resolveForB([track("sB")]);
  await harness.waitFor(
    () => harness.getState()._nativeSmartNextId === "sA",
  );
  await harness.flush();

  const staleOverrides = harness.commands.filter(
    (command) =>
      command.action.endsWith("SET_SMART_NEXT") &&
      (command.payload.forTrackId === "b" ||
        command.payload.track?.id === "sB"),
  );
  assert.equal(staleOverrides.length, 0);
  assert.equal(harness.getState().currentTrackId, "a");
  assert.equal(harness.getState().smartNextTrack._id, "sA");

  const disabled = harness.getState().toggleSmartQueue();
  assert.equal(disabled, false);
  await harness.flush();
  assert.equal(harness.services.smartPreference, false);
  assert.equal(harness.getState().smartQueueEnabled, false);
  assert.equal(harness.getState().smartHistory.length, 0);
  assert.equal(harness.getState()._nativeSmartNextId, null);
});

test("repeat mode commands sync native loop policy and next/previous respect repeat semantics", async () => {
  const harness = await createPlayerStoreHarness();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a"), track("b"), track("c")],
  });

  harness.clearCommands();
  assert.equal(await harness.getState().updateRepeatMode("off"), true);
  assert.deepEqual(
    actionNames(harness).map((action) => action.split(".").pop()),
    ["SET_REPEAT_MODE", "SET_QUEUE_LOOP_ALLOWED"],
  );
  assert.equal(harness.commands[0].payload.mode, "off");
  assert.equal(harness.commands[1].payload.allowed, false);
  assert.equal(harness.getState().repeatMode, "off");
  assert.equal(harness.getState().getEffectiveLoopMode(), "none");

  harness.clearCommands();
  assert.equal(await harness.getState().updateRepeatMode("one"), true);
  assert.deepEqual(actionNames(harness), [
    "expo.modules.music.SET_REPEAT_MODE",
  ]);
  assert.equal(harness.getState().getEffectiveLoopMode(), "single");
  harness.clearCommands();
  await harness.getState().next();
  await harness.getState().prev();
  assert.deepEqual(
    actionNames(harness).map((action) => action.split(".").pop()),
    ["NEXT", "PREVIOUS"],
  );
  assert.equal(harness.getState().currentTrackId, "a");
  assert.equal(harness.getState().isPlaying, true);

  harness.clearCommands();
  assert.equal(await harness.getState().updateRepeatMode("queue"), true);
  assert.deepEqual(
    actionNames(harness).map((action) => action.split(".").pop()),
    ["SET_REPEAT_MODE", "SET_QUEUE_LOOP_ALLOWED"],
  );
  assert.equal(harness.commands[1].payload.allowed, true);
  assert.equal(harness.getState().getEffectiveLoopMode(), "all");

  harness.clearCommands();
  assert.equal(await harness.getState().prev(), true);
  assert.deepEqual(actionNames(harness), [
    "expo.modules.music.PLAY_INDEX",
  ]);
  assert.equal(harness.commands[0].payload.index, 2);
  assert.equal(harness.getState().currentTrackId, "c");

  harness.clearCommands();
  assert.equal(await harness.getState().next(), true);
  assert.deepEqual(actionNames(harness), ["expo.modules.music.NEXT"]);
  assert.equal(harness.getState().currentTrackId, "a");

  harness.clearCommands();
  assert.equal(await harness.getState().updateRepeatMode("invalid"), false);
  assert.equal(harness.commands.length, 0);
});

test("timer, transport, progress, and clearPlayer synchronize native and widget state", async () => {
  const harness = await createPlayerStoreHarness();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a"), track("b")],
  });

  harness.clearCommands();
  const endMs = Date.now() + 30 * 60 * 1000;
  assert.equal(await harness.getState().setTimer(endMs), endMs);
  assert.deepEqual(actionNames(harness), [
    "expo.modules.music.SET_SLEEP_TIMER",
  ]);
  assert.equal(harness.commands[0].payload.endMs, endMs);
  assert.equal(harness.getState().timer, endMs);
  assert.ok(harness.services.storageValues.get("widget_timer_label"));
  const timerWidgetCalls = harness.services.widgetCalls.length;
  harness.backend.emitSnapshot({ timerEndMs: null });
  await harness.flush();
  assert.equal(harness.getState().timer, null);
  assert.equal(
    harness.services.storageValues.get("widget_timer_index"),
    -1,
  );
  assert.equal(
    harness.services.widgetCalls.length >= timerWidgetCalls,
    true,
  );

  assert.equal(await harness.getState().setTimer(Date.now() - 1000), null);
  assert.equal(harness.getState().timer, null);
  assert.equal(
    harness.commands[harness.commands.length - 1].payload.endMs,
    null,
  );

  harness.clearCommands();
  await harness.getState().seekTo(25);
  assert.deepEqual(actionNames(harness), [
    "expo.modules.music.SEEK_TO",
  ]);
  assert.deepEqual(harness.commands[0].payload, { positionMs: 25000 });
  assert.equal(harness.useProgress.getState().position, 25);
  assert.equal(harness.useProgress.getState().duration, 100);

  harness.clearCommands();
  await harness.getState().setRate(1.5);
  assert.deepEqual(actionNames(harness), [
    "expo.modules.music.SET_PLAYBACK_RATE",
  ]);
  assert.equal(harness.commands[0].payload.rate, 1.5);
  assert.equal(harness.getState().playbackRate, 1.5);

  const widgetCalls = harness.services.widgetCalls.length;
  assert.equal(await harness.getState().playPause(), true);
  assert.equal(harness.commands[1].action, "expo.modules.music.PAUSE");
  assert.equal(harness.getState().isPlaying, false);
  assert.equal(harness.getState().playWhenReady, false);
  assert.equal(harness.services.widgetCalls.length > widgetCalls, true);
  assert.equal(await harness.getState().playPause(), true);
  assert.equal(harness.commands[2].action, "expo.modules.music.PLAY");
  assert.equal(harness.getState().isPlaying, true);

  harness.backend.emitProgress({
    positionMs: 40000,
    durationMs: 100000,
  });
  assert.deepEqual(
    {
      position: harness.useProgress.getState().position,
      duration: harness.useProgress.getState().duration,
      progress: harness.useProgress.getState().progress,
    },
    { position: 40, duration: 100, progress: 0.4 },
  );
  harness.clearCommands();
  assert.equal(await harness.getState().seekTo("invalid"), false);
  assert.equal(await harness.getState().setRate(0), false);
  assert.equal(harness.commands.length, 0);

  await harness.getState().addToPlayNext(track("t"));
  await harness.getState().setTimer(Date.now() + 60000);
  harness.clearCommands();
  harness.getState().clearPlayer();
  const cleared = harness.getState();
  assert.equal(cleared.queue.length, 0);
  assert.equal(cleared.playNextQueue.length, 0);
  assert.equal(cleared.currentTrack, null);
  assert.equal(cleared.currentPlaylistId, null);
  assert.equal(cleared.player, null);
  assert.equal(cleared.isStopped, true);
  assert.equal(cleared.isPlaying, false);
  assert.equal(cleared.isActiveForLockScreen, false);
  assert.equal(cleared.timer, null);
  assert.deepEqual(
    {
      position: harness.useProgress.getState().position,
      duration: harness.useProgress.getState().duration,
      progress: harness.useProgress.getState().progress,
    },
    { position: 0, duration: 0, progress: 0 },
  );
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        harness.services.widgetCalls[
          harness.services.widgetCalls.length - 1
        ],
      ),
    ),
    [null, false, { clearPersisted: true }],
  );
  await harness.flush();
  assert.deepEqual(actionNames(harness), [
    "expo.modules.music.CLEAR_PLAYBACK",
  ]);
  assert.equal(harness.backend.snapshot().queue.length, 0);
  assert.equal(harness.backend.snapshot().currentTrack, null);
  assert.equal(harness.backend.snapshot().isStopped, true);
  assert.equal(cleared._nativeSmartNextId, null);
  assert.equal(cleared._nativeQueueRepeatAllowed, false);
  assert.equal(await harness.ensureBackgroundAudioMode(), true);
});
