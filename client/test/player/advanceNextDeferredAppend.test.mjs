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
  url,
  cloudUrl: url,
  duration: 100,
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

test("boundary Next waits for a deferred append requested by fetchNextPage", async () => {
  const harness = await createPlayerStoreHarness();
  const localInfo = deferred();
  harness.setLocalInfo((id) =>
    id === "b" ? localInfo.promise : Promise.resolve(null),
  );
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a")],
  });

  let hasNextPage = true;
  let fetchCalls = 0;
  const controller = {
    getHasNextPage: () => hasNextPage,
    getIsFetchingNextPage: () => false,
    fetchNextPage: async () => {
      fetchCalls += 1;
      hasNextPage = false;
      await harness.getState().appendToQueue("p", [track("b")]);
    },
  };
  harness.getState().setPlaylistController("p", controller);
  await harness.flush();
  harness.clearCommands();

  harness.backend.emitEnded();
  await harness.flush();
  assert.equal(fetchCalls, 1);
  assert.deepEqual(shortActions(harness), []);

  localInfo.resolve(null);
  const advanced = await harness.waitFor(() =>
    harness.commands.some((command) =>
      command.action.endsWith(".REPORT_QUEUE_CONTINUATION"),
    ),
  );
  assert.equal(advanced, true);
  await harness.flush();

  assert.deepEqual(shortActions(harness), [
    "APPEND_QUEUE",
    "REPORT_QUEUE_CONTINUATION",
    "SET_QUEUE_LOOP_ALLOWED",
  ]);
  assert.equal(
    harness.commands.filter((command) =>
      command.action.endsWith(".REPORT_QUEUE_CONTINUATION"),
    ).length,
    1,
  );
  assert.equal(harness.commands[1].payload.success, true);
  const state = harness.getState();
  assert.equal(state.currentTrackId, "b");
  assert.equal(state.currentTrackIndex, 1);
  assert.equal(state.isPlaying, true);
  assert.equal(state.hasEnded, false);
});

test("repeat policy stays off and Next does not wrap while a final-page append is pending", async () => {
  const harness = await createPlayerStoreHarness();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a")],
  });
  assert.equal(harness.getState()._nativeQueueRepeatAllowed, true);
  assert.equal(harness.getState().getEffectiveLoopMode(), "all");

  const localInfo = deferred();
  harness.setLocalInfo((id) =>
    id === "b" ? localInfo.promise : Promise.resolve(null),
  );
  harness.clearCommands();

  const pendingAppend = harness
    .getState()
    .appendToQueue("p", [track("b")]);
  assert.equal(harness.getState().getEffectiveLoopMode(), "none");

  await harness.getState().syncLoopMode("p");
  await harness.flush();
  assert.equal(harness.getState()._nativeQueueRepeatAllowed, false);
  assert.deepEqual(shortActions(harness), ["SET_QUEUE_LOOP_ALLOWED"]);
  assert.equal(
    harness.commands[0].payload.allowed,
    false,
  );

  harness.clearCommands();
  const pendingNext = harness.getState().next();
  await harness.flush();
  assert.deepEqual(shortActions(harness), []);
  assert.equal(harness.getState().currentTrackId, "a");

  localInfo.resolve(null);
  assert.equal(await pendingAppend, true);
  assert.equal(await pendingNext, true);
  await harness.flush();

  assert.deepEqual(shortActions(harness), [
    "APPEND_QUEUE",
    "SET_QUEUE_LOOP_ALLOWED",
    "NEXT",
  ]);
  assert.equal(harness.commands[1].payload.allowed, true);
  assert.equal(harness.getState().currentTrackId, "b");
  assert.equal(harness.getState().currentTrackIndex, 1);
  assert.equal(harness.getState().isPlaying, true);
  assert.equal(harness.getState()._nativeQueueRepeatAllowed, true);
});

test("boundary Next shares an in-flight page prefetch without skipping a track", async () => {
  const harness = await createPlayerStoreHarness();
  let hasNextPage = true;
  let fetching = false;
  let fetchCalls = 0;
  const fetchOptions = [];
  let resolveFetch;

  const controller = {
    getHasNextPage: () => hasNextPage,
    getIsFetchingNextPage: () => fetching,
    fetchNextPage: (options) => {
      fetchCalls += 1;
      fetching = true;
      fetchOptions.push(options);
      return new Promise((resolve) => {
        resolveFetch = async () => {
          await harness.getState().appendToQueue("p", [track("b")]);
          hasNextPage = false;
          fetching = false;
          resolve();
        };
      });
    },
  };

  harness.getState().setPlaylistController("p", controller);
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a")],
  });
  assert.equal(
    await harness.waitFor(() => fetchCalls === 1),
    true,
  );
  harness.clearCommands();

  const pendingNext = harness.getState().next();
  await harness.flush();
  assert.equal(fetchCalls, 1);
  assert.deepEqual(shortActions(harness), ["NEXT"]);

  await resolveFetch();
  assert.equal(await pendingNext, true);
  await harness.waitFor(() =>
    harness.commands.some((command) =>
      command.action.endsWith(".REPORT_QUEUE_CONTINUATION"),
    ),
  );
  await harness.flush();

  assert.equal(fetchCalls, 1);
  assert.equal(fetchOptions.length, 1);
  assert.equal(fetchOptions[0].cancelRefetch, false);
  assert.deepEqual(shortActions(harness), [
    "NEXT",
    "APPEND_QUEUE",
    "REPORT_QUEUE_CONTINUATION",
    "SET_QUEUE_LOOP_ALLOWED",
  ]);
  assert.equal(harness.getState().currentTrackId, "b");
  assert.equal(harness.getState().currentTrackIndex, 1);
  assert.equal(harness.getState().isPlaying, true);
});

test("descriptor continuation paginates across queue ends, retries failures, and reapplies repeat policy", async () => {
  const harness = await createPlayerStoreHarness();
  const descriptor = {
    source: "playlist",
    playlistId: "p",
    artistName: null,
    random: false,
    seed: null,
    limit: 1,
    nextPageParam: "cursor-1",
  };
  const requests = [];
  let pageCalls = 0;
  harness.setAxiosGet(async (url, config) => {
    requests.push({ url, params: config.params });
    pageCalls += 1;
    if (pageCalls === 1) {
      return { data: { musics: [track("b")], nextCursor: "cursor-2" } };
    }
    if (pageCalls === 2) {
      throw new Error("network down");
    }
    return { data: { musics: [track("c")], nextCursor: null } };
  });
  const controller = {
    pagination: descriptor,
    getHasNextPage: () => true,
    getIsFetchingNextPage: () => false,
    fetchNextPage: async () => {},
  };
  harness.getState().setPlaylistController("p", controller);
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a")],
  });
  assert.equal(harness.getState().queueHasMore, true);
  harness.clearCommands();

  harness.backend.emitEnded();
  assert.equal(
    await harness.waitFor(() => harness.getState().currentTrackId === "b"),
    true,
  );
  await harness.flush();
  assert.equal(requests[0].url, "/playlist/getSongs");
  assert.equal(requests[0].params.playlistId, "p");
  assert.equal(requests[0].params.limit, 1);
  assert.equal(requests[0].params.cursor, "cursor-1");
  assert.equal(harness.getState().currentTrackIndex, 1);
  assert.equal(harness.getState().isPlaying, true);
  assert.equal(
    harness.getState().queue.map((t) => t._id).join(","),
    "a,b",
  );
  assert.equal(
    harness.getState().queuePaginationByPlaylist.p.descriptor.nextPageParam,
    "cursor-2",
  );
  assert.equal(harness.getState().queuePaginationByPlaylist.p.hasMore, true);
  assert.deepEqual(shortActions(harness), [
    "APPEND_QUEUE",
    "REPORT_QUEUE_CONTINUATION",
  ]);

  harness.clearCommands();
  harness.backend.emitEnded();
  await harness.waitFor(
    () =>
      harness.commands.filter((command) =>
        command.action.endsWith(".REPORT_QUEUE_CONTINUATION"),
      ).length === 1,
  );
  await harness.flush();
  assert.equal(requests[1].url, "/playlist/getSongs");
  assert.equal(requests[1].params.playlistId, "p");
  assert.equal(requests[1].params.limit, 1);
  assert.equal(requests[1].params.cursor, "cursor-2");
  const failedReport = harness.commands.find((command) =>
    command.action.endsWith(".REPORT_QUEUE_CONTINUATION"),
  );
  assert.equal(failedReport.payload.success, false);
  assert.equal(failedReport.payload.error, "network down");
  assert.equal(harness.backend.getState().queueBoundaryState, "retrying");
  assert.equal(harness.backend.getState().queueBoundaryAttempt, 1);
  assert.equal(harness.getState().currentTrackId, "b");

  harness.backend.triggerContinuationRetry();
  assert.equal(
    await harness.waitFor(
      () =>
        harness.getState().currentTrackId === "c" &&
        harness.getState().getEffectiveLoopMode() === "all",
    ),
    true,
  );
  await harness.flush();
  assert.equal(requests[2].url, "/playlist/getSongs");
  assert.equal(requests[2].params.playlistId, "p");
  assert.equal(requests[2].params.limit, 1);
  assert.equal(requests[2].params.cursor, "cursor-2");
  const reports = harness.commands.filter((command) =>
    command.action.endsWith(".REPORT_QUEUE_CONTINUATION"),
  );
  assert.equal(reports.length, 2);
  assert.ok(reports[1].payload.requestId > reports[0].payload.requestId);
  assert.equal(reports[1].payload.success, true);
  assert.equal(reports[1].payload.queueHasMore, false);
  assert.equal(reports[1].payload.queuePagination.nextPageParam, null);
  assert.equal(
    harness.commands.some(
      (command) =>
        command.action.endsWith(".SET_QUEUE_LOOP_ALLOWED") &&
        command.payload.allowed === true,
    ),
    true,
  );
  assert.equal(
    harness.getState().queue.map((t) => t._id).join(","),
    "a,b,c",
  );
  const finalEntry = harness.getState().queuePaginationByPlaylist.p;
  assert.equal(finalEntry.hasMore, false);
  assert.equal(finalEntry.descriptor.source, "playlist");
  assert.equal(finalEntry.descriptor.playlistId, "p");
  assert.equal(finalEntry.descriptor.nextPageParam, null);
  assert.equal(harness.getState().queueHasMore, false);
  assert.equal(harness.getState().isPlaying, true);
});

test("descriptor continuation stops retrying at the native maximum attempt count", async () => {
  const harness = await createPlayerStoreHarness();
  const descriptor = {
    source: "playlist",
    playlistId: "p",
    limit: 1,
    random: false,
    nextPageParam: "cursor-1",
  };
  let requests = 0;
  harness.setAxiosGet(async () => {
    requests += 1;
    throw new Error("offline");
  });
  const controller = {
    pagination: descriptor,
    getHasNextPage: () => true,
    getIsFetchingNextPage: () => false,
    fetchNextPage: async () => {},
  };
  harness.getState().setPlaylistController("p", controller);
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a")],
  });
  harness.clearCommands();
  harness.backend.emitEnded();
  await harness.waitFor(
    () =>
      harness.commands.filter((command) =>
        command.action.endsWith(".REPORT_QUEUE_CONTINUATION"),
      ).length === 1,
  );
  await harness.flush();

  for (let attempt = 2; attempt <= 5; attempt += 1) {
    assert.notEqual(harness.backend.triggerContinuationRetry(), null);
    assert.equal(
      await harness.waitFor(
        () =>
          harness.commands.filter((command) =>
            command.action.endsWith(".REPORT_QUEUE_CONTINUATION"),
          ).length === attempt,
      ),
      true,
    );
    await harness.flush();
  }

  const reports = harness.commands.filter((command) =>
    command.action.endsWith(".REPORT_QUEUE_CONTINUATION"),
  );
  assert.equal(requests, 5);
  assert.equal(reports.length, 5);
  assert.equal(reports.every((command) => command.payload.success === false), true);
  assert.equal(new Set(reports.map((command) => command.payload.requestId)).size, 5);
  assert.equal(harness.backend.triggerContinuationRetry(), null);
  const state = harness.getState();
  assert.equal(state._nativeQueueBoundaryState, "failed");
  assert.equal(state._nativeQueueBoundaryAttempt, 5);
  assert.equal(state._nativeQueueBoundaryMaxAttempts, 5);
  assert.equal(state._nativeQueueBoundaryError, "offline");
  assert.equal(state.currentTrackId, "a");
  assert.equal(state.hasEnded, true);
  assert.equal(state.isPlaying, false);
});

test("persistent descriptor survives controller unregister and a duplicate final page wraps repeat queue", async () => {
  const harness = await createPlayerStoreHarness();
  const descriptor = {
    source: "playlist",
    playlistId: "p",
    limit: 1,
    random: false,
    nextPageParam: "cursor-1",
  };
  let requests = 0;
  harness.setAxiosGet(async () => {
    requests += 1;
    return { data: { musics: [track("a")], nextCursor: null } };
  });
  const controller = {
    pagination: descriptor,
    getHasNextPage: () => true,
    getIsFetchingNextPage: () => false,
    fetchNextPage: async () => {},
  };
  harness.getState().setPlaylistController("p", controller);
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a")],
  });
  harness.getState().unregisterPlaylistController("p");
  assert.equal(harness.getState().playlistControllers.p, undefined);
  assert.equal(
    harness.getState().queuePaginationByPlaylist.p.descriptor.nextPageParam,
    "cursor-1",
  );
  assert.equal(harness.getState().queuePaginationByPlaylist.p.hasMore, true);
  harness.clearCommands();

  harness.backend.emitEnded();
  assert.equal(
    await harness.waitFor(
      () =>
        harness.getState().isPlaying === true &&
        harness.getState().hasEnded === false &&
        harness.getState().getEffectiveLoopMode() === "all",
    ),
    true,
  );
  await harness.flush();

  const reports = harness.commands.filter((command) =>
    command.action.endsWith(".REPORT_QUEUE_CONTINUATION"),
  );
  assert.equal(requests, 1);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].payload.success, true);
  assert.equal(reports[0].payload.queueHasMore, false);
  assert.equal(
    harness.commands.some(
      (command) =>
        command.action.endsWith(".SET_QUEUE_LOOP_ALLOWED") &&
        command.payload.allowed === true,
    ),
    true,
  );
  assert.equal(harness.getState().currentTrackId, "a");
  assert.equal(harness.getState().queue.length, 1);
  assert.equal(harness.getState().queueHasMore, false);
  assert.equal(harness.getState().queuePaginationByPlaylist.p.hasMore, false);
});

test("descriptor continuation ignores a late page after playback state is cleared", async () => {
  const harness = await createPlayerStoreHarness();
  const page = deferred();
  const started = deferred();
  harness.setAxiosGet(async () => {
    started.resolve();
    return page.promise;
  });
  const descriptor = {
    source: "playlist",
    playlistId: "p",
    limit: 1,
    random: false,
    nextPageParam: "cursor-1",
  };
  const controller = {
    pagination: descriptor,
    getHasNextPage: () => true,
    getIsFetchingNextPage: () => false,
    fetchNextPage: async () => {},
  };
  harness.getState().setPlaylistController("p", controller);
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a")],
  });
  harness.clearCommands();
  harness.backend.emitEnded();
  await started.promise;
  await harness.flush();
  assert.equal(harness.backend.getState().queueBoundaryState, "fetching");

  harness.getState().clearPlayer();
  await harness.waitFor(
    () => harness.backend.getState().queue.length === 0,
  );
  await harness.flush();
  harness.clearCommands();
  page.resolve({
    data: { musics: [track("b")], nextCursor: "cursor-2" },
  });
  await new Promise((resolve) => setImmediate(resolve));
  await harness.flush();

  assert.deepEqual(shortActions(harness), []);
  assert.equal(harness.getState().queue.length, 0);
  assert.equal(harness.getState().currentTrack, null);
});
