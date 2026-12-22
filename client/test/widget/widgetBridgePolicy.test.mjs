import assert from "node:assert/strict";
import test from "node:test";

import { shouldPush } from "../../src/services/widgetBridgeState.js";

const empty = { hasTrack: false };
const track = { hasTrack: true };

test("an empty snapshot is not sent before any track was seen", () => {
  assert.equal(shouldPush({ state: empty, key: "a", lastKey: "", hadTrack: false, force: false }), false);
});

test("an empty snapshot is sent after a track was shown (player cleared)", () => {
  assert.equal(shouldPush({ state: empty, key: "a", lastKey: "b", hadTrack: true, force: false }), true);
});

test("a track snapshot is sent when it changed, not when identical", () => {
  assert.equal(shouldPush({ state: track, key: "a", lastKey: "b", hadTrack: false, force: false }), true);
  assert.equal(shouldPush({ state: track, key: "a", lastKey: "a", hadTrack: true, force: false }), false);
});

test("force always sends", () => {
  assert.equal(shouldPush({ state: track, key: "a", lastKey: "a", hadTrack: true, force: true }), true);
});
