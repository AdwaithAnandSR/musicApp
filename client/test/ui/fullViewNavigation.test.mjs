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
