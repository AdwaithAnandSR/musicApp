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
      command.action.endsWith(".NEXT"),
    ),
  );
  assert.equal(advanced, true);
  await harness.flush();

  assert.deepEqual(shortActions(harness), [
    "APPEND_QUEUE",
    "SET_QUEUE_LOOP_ALLOWED",
    "NEXT",
  ]);
  assert.equal(
    harness.commands.filter((command) =>
      command.action.endsWith(".NEXT"),
    ).length,
    1,
  );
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
  assert.deepEqual(shortActions(harness), []);

  await resolveFetch();
  assert.equal(await pendingNext, true);
  await harness.flush();

  assert.equal(fetchCalls, 1);
  assert.equal(fetchOptions.length, 1);
  assert.equal(fetchOptions[0].cancelRefetch, false);
  assert.equal(
    harness.commands.filter((command) =>
      command.action.endsWith(".NEXT"),
    ).length,
    1,
  );
  assert.deepEqual(shortActions(harness), ["APPEND_QUEUE", "NEXT"]);
  assert.equal(harness.getState().currentTrackId, "b");
  assert.equal(harness.getState().currentTrackIndex, 1);
  assert.equal(harness.getState().isPlaying, true);
});
