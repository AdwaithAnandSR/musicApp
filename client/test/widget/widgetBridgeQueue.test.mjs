import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_QUEUE_ITEMS,
  buildWidgetQueue,
  buildWidgetState,
  toWidgetItem,
} from "../../src/services/widgetBridgeState.js";

test("toWidgetItem maps id, first artist, cover and duration", () => {
  assert.deepEqual(
    toWidgetItem({ _id: "a1", title: "Song", artist: "X, Y", cover: "https://c/1.jpg", duration: 200.4 }),
    { id: "a1", title: "Song", artist: "X", artwork: "https://c/1.jpg", durationMs: 200400 },
  );
});

test("toWidgetItem tolerates missing and odd fields", () => {
  assert.deepEqual(toWidgetItem({}), { id: "", title: "", artist: "", artwork: "", durationMs: 0 });
  assert.deepEqual(toWidgetItem(null), { id: "", title: "", artist: "", artwork: "", durationMs: 0 });
  assert.equal(toWidgetItem({ id: 5, artwork: "file:///a.png" }).id, "5");
  assert.equal(toWidgetItem({ id: 5, artwork: "file:///a.png" }).artwork, "file:///a.png");
});

test("buildWidgetQueue keeps only playable tracks, in order", () => {
  const queue = [
    { _id: "1", title: "A", url: "https://x/1.mp3" },
    { _id: "2", title: "No url" },
    { _id: "3", title: "Empty url", url: "" },
    { _id: "4", title: "B", url: "file:///b.mp3" },
  ];
  assert.deepEqual(
    buildWidgetQueue(queue).map((i) => i.id),
    ["1", "4"],
  );
});

test("buildWidgetQueue handles non-arrays and oversize queues", () => {
  assert.deepEqual(buildWidgetQueue(undefined), []);
  assert.deepEqual(buildWidgetQueue("nope"), []);
  const huge = Array.from({ length: MAX_QUEUE_ITEMS + 1 }, (_, i) => ({ _id: String(i), url: "u" }));
  assert.deepEqual(buildWidgetQueue(huge), []);
});

test("the current track and its queue entry carry identical display fields", () => {
  const track = { _id: "z", title: "T", artist: "Foo, Bar", cover: "https://c/z.jpg", duration: 180, url: "u" };
  const state = buildWidgetState({ currentTrack: track, isPlaying: true }, { duration: 180, position: 5 });
  const item = buildWidgetQueue([track])[0];
  assert.equal(state.trackId, item.id);
  assert.equal(state.title, item.title);
  assert.equal(state.artist, item.artist);
  assert.equal(state.artwork, item.artwork);
});
