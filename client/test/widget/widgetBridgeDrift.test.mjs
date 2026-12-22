import assert from "node:assert/strict";
import test from "node:test";

import {
  expectedPositionMs,
  hasPositionDrifted,
  secondsToMs,
} from "../../src/services/widgetBridgeState.js";

test("expected position advances while playing and holds while paused", () => {
  const playing = { positionMs: 10000, isPlaying: true, at: 1000 };
  const paused = { positionMs: 10000, isPlaying: false, at: 1000 };
  assert.equal(expectedPositionMs(playing, 4000), 13000);
  assert.equal(expectedPositionMs(paused, 4000), 10000);
  assert.equal(expectedPositionMs(playing, 500), 10000);
  assert.equal(expectedPositionMs(null, 500), 0);
});

test("normal playback is not drift", () => {
  const anchor = { positionMs: 10000, isPlaying: true, at: 1000 };
  assert.equal(hasPositionDrifted(anchor, 12100, 3000), false);
  assert.equal(hasPositionDrifted(anchor, 13400, 3000), false);
});

test("a seek forward or back is drift", () => {
  const anchor = { positionMs: 10000, isPlaying: true, at: 1000 };
  assert.equal(hasPositionDrifted(anchor, 90000, 3000), true);
  assert.equal(hasPositionDrifted(anchor, 1000, 3000), true);
});

test("a seek while paused is drift, no anchor is never drift", () => {
  const paused = { positionMs: 10000, isPlaying: false, at: 1000 };
  assert.equal(hasPositionDrifted(paused, 10500, 9000), false);
  assert.equal(hasPositionDrifted(paused, 60000, 9000), true);
  assert.equal(hasPositionDrifted(null, 60000, 9000), false);
});

test("a stalled player (position frozen while 'playing') becomes drift", () => {
  const anchor = { positionMs: 10000, isPlaying: true, at: 1000 };
  assert.equal(hasPositionDrifted(anchor, 10000, 2500), false);
  assert.equal(hasPositionDrifted(anchor, 10000, 6000), true);
});

test("secondsToMs handles bad input", () => {
  assert.equal(secondsToMs(1.2345), 1235);
  assert.equal(secondsToMs(-3), 0);
  assert.equal(secondsToMs(NaN), 0);
  assert.equal(secondsToMs(undefined), 0);
});
