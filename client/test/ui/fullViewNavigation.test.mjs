import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { loadPlayerModule } from "../player/helpers/loadPlayerModule.mjs";

const controllerPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../src/controllers/handleMinViewSwipes.js",
);

const loadController = async () => {
  const pushedRoutes = [];
  const playerCalls = [];
  let isFullViewOpen = false;
  const module = await loadPlayerModule(controllerPath, {
    "expo-router": {
      router: {
        push: (route) => pushedRoutes.push(route),
      },
    },
    "@store/player": {
      usePlayer: {
        getState: () => ({
          next: () => playerCalls.push("next"),
          prev: () => playerCalls.push("prev"),
          clearPlayer: () => playerCalls.push("clear"),
        }),
      },
    },
    "@store/appState.store.js": {
      useStatus: {
        getState: () => ({
          isFullViewOpen,
          setFullViewOpen: (value) => {
            isFullViewOpen = value;
          },
        }),
      },
    },
  });

  return {
    handleSwipe: module.default,
    pushedRoutes,
    playerCalls,
    isFullViewOpen: () => isFullViewOpen,
  };
};

const tap = { nativeEvent: { pageX: 20, pageY: 20 } };
const start = { x: 20, y: 20 };

test("miniplayer opens only one full-view route", async () => {
  const { handleSwipe, pushedRoutes, isFullViewOpen } = await loadController();

  await handleSwipe(tap, start);
  assert.equal(isFullViewOpen(), true);
  assert.deepEqual(pushedRoutes, ["secure/TrackControllerFullView"]);

  await handleSwipe(tap, start);
  assert.deepEqual(pushedRoutes, ["secure/TrackControllerFullView"]);
});

test("track swipes change content without opening a route", async () => {
  const { handleSwipe, pushedRoutes, playerCalls } = await loadController();

  await handleSwipe({ nativeEvent: { pageX: 180, pageY: 20 } }, start);
  await handleSwipe({ nativeEvent: { pageX: -140, pageY: 20 } }, start);

  assert.deepEqual(playerCalls, ["next", "prev"]);
  assert.deepEqual(pushedRoutes, []);
});

test("swipe down invokes clearPlayer for legacy touch events and PanResponder gestures without opening full view", async () => {
  const { handleSwipe, pushedRoutes, playerCalls, isFullViewOpen } =
    await loadController();

  // Legacy (e, swipeStartPos) signature: pageY delta > 45
  await handleSwipe({ nativeEvent: { pageX: 20, pageY: 80 } }, start);
  // PanResponder { dx, dy } signature: dy > 45
  await handleSwipe({ dx: 0, dy: 55 });
  // Horizontal track swipes with PanResponder { dx, dy }
  await handleSwipe({ dx: 120, dy: 5 });
  await handleSwipe({ dx: -120, dy: 5 });

  assert.deepEqual(playerCalls, ["clear", "clear", "next", "prev"]);
  assert.deepEqual(pushedRoutes, []);
  assert.equal(isFullViewOpen(), false);
});

test("TrackControllerMinView uses PanResponder for reliable miniplayer swipe-down stop", async () => {
  const fs = await import("node:fs");
  const minViewPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../src/components/TrackControllerMinView.jsx",
  );
  const src = fs.readFileSync(minViewPath, "utf8");

  assert.match(src, /\bPanResponder\b/);
  assert.match(src, /PanResponder\.create/);
  assert.match(src, /onPanResponderRelease/);
  assert.match(src, /onPanResponderTerminate/);
  assert.match(src, /panResponder\.panHandlers/);
});
