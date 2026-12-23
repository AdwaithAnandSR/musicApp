import assert from "node:assert/strict";
import test from "node:test";

import { MAX_LYRIC_LINES, buildLyricsPayload } from "../../src/services/widgetBridgeState.js";

const synced = (extra = {}) => ({
  _id: "t1",
  synced: true,
  lyrics: [
    { line: " Second ", start: 5, end: 9 },
    { line: "First", start: 1.5, end: 4 },
    { line: "", start: 10 },
  ],
  lyricsAsText: ["First", "Second"],
  ...extra,
});

test("lyrics not loaded yet are reported as loading", () => {
  const payload = buildLyricsPayload({ _id: "t1" });
  assert.equal(payload.status, "loading");
  assert.equal(payload.trackId, "t1");
});

test("synced lyrics: sorted, trimmed, times in milliseconds", () => {
  const payload = buildLyricsPayload(synced());
  assert.equal(payload.status, "ready");
  assert.equal(payload.synced, true);
  assert.deepEqual(payload.lines, [
    { s: 1500, e: 4000, t: "First" },
    { s: 5000, e: 9000, t: "Second" },
    { s: 10000, e: 0, t: "" },
  ]);
  assert.deepEqual(payload.text, []);
});

test("lines without a usable start time are dropped", () => {
  const payload = buildLyricsPayload(
    synced({ lyrics: [{ line: "a", start: -1 }, { line: "b" }, { line: "c", start: "x" }, { line: "d", start: 2 }] }),
  );
  assert.deepEqual(payload.lines.map((l) => l.t), ["d"]);
});

test("unsynced lyrics use the plain text lines", () => {
  const payload = buildLyricsPayload({ _id: "t2", synced: false, lyrics: [], lyricsAsText: [" a ", "", "b", 5] });
  assert.equal(payload.status, "ready");
  assert.equal(payload.synced, false);
  assert.deepEqual(payload.lines, []);
  assert.deepEqual(payload.text, ["a", "b"]);
});

test("lines flagged unsynced fall back to their text", () => {
  const payload = buildLyricsPayload({ _id: "t3", synced: false, lyrics: [{ line: "x", start: 1 }, { line: "y", start: 2 }] });
  assert.equal(payload.synced, false);
  assert.deepEqual(payload.text, ["x", "y"]);
});

test("no lyrics at all is reported as none", () => {
  assert.equal(buildLyricsPayload({ _id: "t4", lyrics: [], lyricsAsText: [] }).status, "none");
  assert.equal(buildLyricsPayload(null).status, "none");
});

test("very long lyrics are capped", () => {
  const lyrics = Array.from({ length: MAX_LYRIC_LINES + 50 }, (_, i) => ({ line: "l" + i, start: i }));
  assert.equal(buildLyricsPayload({ _id: "t5", synced: true, lyrics }).lines.length, MAX_LYRIC_LINES);
});
