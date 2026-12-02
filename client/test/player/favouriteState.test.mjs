import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { loadPlayerModule } from "./helpers/loadPlayerModule.mjs";

const favouriteStatePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../src/player/favouriteState.js",
);

const createHarness = (currentTrack) => {
  let state = { currentTrack };
  return {
    getState: () => state,
    setState: (update) => {
      const patch = typeof update === "function" ? update(state) : update;
      if (patch === state) return;
      state = { ...state, ...patch };
    },
    replaceCurrentTrack: (track) => {
      state = { ...state, currentTrack: track };
    },
  };
};

test("a delayed favourite rollback cannot overwrite a newly selected track", async () => {
  const harness = createHarness({ id: "a", title: "A", isFav: false });
  const { updateCurrentTrackFavourite } = await loadPlayerModule(
    favouriteStatePath,
    {},
  );

  updateCurrentTrackFavourite(harness.setState, "a", true);
  assert.equal(harness.getState().currentTrack.isFav, true);

  const trackB = { id: "b", title: "B", isFav: false };
  harness.replaceCurrentTrack(trackB);
  updateCurrentTrackFavourite(harness.setState, "a", false);

  assert.equal(harness.getState().currentTrack, trackB);
  assert.equal(harness.getState().currentTrack.isFav, false);
});

test("favourite updates preserve metadata and support _id identifiers", async () => {
  const harness = createHarness({
    _id: "a",
    title: "A",
    lyrics: [{ text: "line" }],
    isFav: false,
  });
  const { updateCurrentTrackFavourite } = await loadPlayerModule(
    favouriteStatePath,
    {},
  );

  updateCurrentTrackFavourite(harness.setState, "a", true);
  assert.equal(harness.getState().currentTrack.isFav, true);
  assert.equal(harness.getState().currentTrack.title, "A");
  assert.deepEqual(harness.getState().currentTrack.lyrics, [{ text: "line" }]);

  const current = harness.getState().currentTrack;
  updateCurrentTrackFavourite(harness.setState, "missing", false);
  updateCurrentTrackFavourite(harness.setState, "a", true);
  assert.equal(harness.getState().currentTrack, current);
});
