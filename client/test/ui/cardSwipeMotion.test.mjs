import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { loadPlayerModule } from "../player/helpers/loadPlayerModule.mjs";

const motionPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../src/components/fullView/cardSwipeMotion.js",
);

const loadMotion = () => loadPlayerModule(motionPath, {});

test("underlay starts stacked and dimmed, then reaches full scale and brightness", async () => {
  const {
    getUnderlayMotion,
    UNDER_BASE_SCALE,
    UNDER_BASE_SCRIM,
    UNDER_DRAG_MAX_SCALE,
    UNDER_DRAG_MIN_SCRIM,
    MAX_DRAG_ANGLE,
    PARALLAX_TRANSLATE_RATIO,
  } = await loadMotion();
  const width = 400;
  const PARALLAX_TRANSLATE_MAX = width * PARALLAX_TRANSLATE_RATIO;

  const initial = getUnderlayMotion(0, 1, width);
  assert.equal(initial.scale, UNDER_BASE_SCALE);
  assert.equal(initial.scrim, UNDER_BASE_SCRIM);
  assert.equal(initial.translateX, PARALLAX_TRANSLATE_MAX);

  const dragging = getUnderlayMotion(-MAX_DRAG_ANGLE, 1, width);
  assert.equal(dragging.scale, UNDER_DRAG_MAX_SCALE);
  assert.ok(Math.abs(dragging.scrim - UNDER_DRAG_MIN_SCRIM) < 1e-10);
  assert.ok(
    Math.abs(dragging.translateX - PARALLAX_TRANSLATE_MAX * 0.25) < 1e-10,
  );

  const completed = getUnderlayMotion(-90, 1, width);
  assert.equal(completed.scale, 1);
  assert.equal(completed.scrim, 0);
  assert.ok(Math.abs(completed.translateX) < 1e-10);
});

test("front card translates by the real gesture distance with limited rotation", async () => {
  const { getFrontCardMotion } = await loadMotion();
  const height = 800;
  const angle = -22;
  const motion = getFrontCardMotion(angle, height);
  const expectedTranslate = (angle / 57.2958) * height * 0.52;

  assert.ok(Math.abs(motion.translateX - expectedTranslate) < 1e-10);
  assert.equal(motion.rotateZ, angle * 0.22);
  assert.equal(getFrontCardMotion(0, height).translateX, 0);

  const completed = getFrontCardMotion(-90, height);
  assert.ok(completed.translateX < -400);
  assert.equal(completed.rotateZ, -90 * 0.22);
});

test("previous-card parallax is mirrored and completed motion is clamped", async () => {
  const { getUnderlayMotion, PARALLAX_TRANSLATE_RATIO } = await loadMotion();
  const width = 400;

  assert.equal(
    getUnderlayMotion(0, -1, width).translateX,
    -width * PARALLAX_TRANSLATE_RATIO,
  );
  assert.ok(
    Math.abs(getUnderlayMotion(90, -1, width).translateX) < 1e-10,
  );

  const completed = getUnderlayMotion(120, -1, width);
  assert.equal(completed.scale, 1);
  assert.equal(completed.scrim, 0);
  assert.ok(Math.abs(completed.translateX) < 1e-10);
});
