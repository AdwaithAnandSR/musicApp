import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { loadPlayerModule } from "./helpers/loadPlayerModule.mjs";

const controllerPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../src/controllers/playlists/handleToggleFavourite.js",
);

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

const loadController = async () => {
  let state = {
    currentPlaylistId: "playlist",
    currentTrack: { id: "a", isFav: false },
    queue: [
      { id: "a", isFav: false },
      { id: "b", isFav: false },
    ],
  };
  const requests = [];
  let notifySecondRequest;
  const secondRequestStarted = new Promise((resolve) => {
    notifySecondRequest = resolve;
  });

  const usePlayer = {
    getState: () => state,
    setState: (update) => {
      const patch = typeof update === "function" ? update(state) : update;
      if (patch === state) return;
      state = { ...state, ...patch };
    },
  };
  const post = (_url, body) => {
    const pending = deferred();
    requests.push({ songId: body.songId, pending });
    if (requests.length === 2) notifySecondRequest();
    return pending.promise;
  };

  const module = await loadPlayerModule(controllerPath, {
    "@services/axios": { default: { post } },
    "@services/Toast.js": { default: { show: () => {} } },
    "@services/queryClient": {
      default: {
        invalidateQueries: () => {},
        setQueriesData: () => {},
      },
    },
    "@store/player": { usePlayer },
  });

  return {
    toggleFavourite: module.default,
    requests,
    secondRequestStarted,
    getState: () => state,
  };
};

test("rapid toggles for one song are serialized and preserve the latest result", async () => {
  const {
    toggleFavourite,
    requests,
    secondRequestStarted,
    getState,
  } = await loadController();

  const first = toggleFavourite("a");
  const second = toggleFavourite("a");
  assert.equal(requests.length, 1);

  requests[0].pending.resolve({ status: 200, data: { isFav: true } });
  await secondRequestStarted;
  assert.equal(requests.length, 2);
  assert.equal(requests[1].songId, "a");

  requests[1].pending.resolve({ status: 200, data: { isFav: false } });
  assert.deepEqual(await Promise.all([first, second]), [true, false]);
  assert.equal(getState().currentTrack.isFav, false);
});

test("toggles for different songs remain independent", async () => {
  const { toggleFavourite, requests, secondRequestStarted, getState } =
    await loadController();

  const first = toggleFavourite("a");
  const second = toggleFavourite("b");
  await secondRequestStarted;

  assert.deepEqual(
    requests.map((request) => request.songId),
    ["a", "b"],
  );
  requests[1].pending.resolve({ status: 200, data: { isFav: true } });
  requests[0].pending.resolve({ status: 200, data: { isFav: true } });
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(getState().queue[0].isFav, true);
  assert.equal(getState().queue[1].isFav, true);
});

test("a failed toggle does not block the next toggle for that song", async () => {
  const {
    toggleFavourite,
    requests,
    secondRequestStarted,
    getState,
  } = await loadController();
  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const first = toggleFavourite("a");
    const second = toggleFavourite("a");
    assert.equal(requests.length, 1);

    requests[0].pending.reject(new Error("offline"));
    await secondRequestStarted;
    requests[1].pending.resolve({ status: 200, data: { isFav: true } });

    assert.deepEqual(await Promise.all([first, second]), [null, true]);
    assert.equal(getState().currentTrack.isFav, true);
  } finally {
    console.error = originalConsoleError;
  }
});
