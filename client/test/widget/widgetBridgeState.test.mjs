import assert from "node:assert/strict";
import test from "node:test";

import {
  buildWidgetState,
  widgetStateKey,
} from "../../src/services/widgetBridgeState.js";

test("no current track yields an empty state", () => {
  const state = buildWidgetState({ currentTrack: null, isPlaying: true }, {});
  assert.equal(state.hasTrack, false);
  assert.equal(state.isPlaying, false);
  assert.equal(state.title, "");
});

test("maps track fields, first artist, cover and ms durations", () => {
  const state = buildWidgetState(
    {
      currentTrack: {
        _id: "abc",
        title: "Song",
        artist: "A, B",
        cover: "https://x/y.jpg",
        duration: 200,
      },
      isPlaying: true,
    },
    { duration: 215.4, position: 12.5 },
  );
  assert.deepEqual(state, {
    hasTrack: true,
    trackId: "abc",
    title: "Song",
    artist: "A",
    artwork: "https://x/y.jpg",
    isPlaying: true,
    durationMs: 215400,
    positionMs: 12500,
  });
});

test("falls back to artwork and track duration, tolerates bad numbers", () => {
  const state = buildWidgetState(
    {
      currentTrack: { id: 7, title: "T", artist: "Solo", artwork: "file:///a.png", duration: 90 },
      isPlaying: false,
    },
    { duration: 0, position: NaN },
  );
  assert.equal(state.trackId, "7");
  assert.equal(state.artwork, "file:///a.png");
  assert.equal(state.durationMs, 90000);
  assert.equal(state.positionMs, 0);
});

test("key ignores position but reacts to play state and track changes", () => {
  const player = { currentTrack: { _id: "1", title: "T", artist: "A" }, isPlaying: true };
  const a = widgetStateKey(buildWidgetState(player, { duration: 100, position: 1 }));
  const b = widgetStateKey(buildWidgetState(player, { duration: 100, position: 50 }));
  const c = widgetStateKey(buildWidgetState({ ...player, isPlaying: false }, { duration: 100, position: 50 }));
  assert.equal(a, b);
  assert.notEqual(b, c);
});
