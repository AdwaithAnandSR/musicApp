import { Platform } from "react-native";

import { usePlayer, useProgress } from "@store/player";

import { setWidgetState } from "../../modules/music-widget";
import { buildWidgetState, widgetStateKey } from "./widgetBridgeState";

let lastKey = "";

const push = () => {
  const state = buildWidgetState(usePlayer.getState(), useProgress.getState());
  const key = widgetStateKey(state);
  if (key === lastKey) return;
  lastKey = key;
  setWidgetState(state);
};

/**
 * Pushes now-playing changes to the native widget. Returns a stop function.
 * Position ticks are intentionally ignored; only duration changes are pushed.
 */
export const startWidgetBridge = () => {
  if (Platform.OS !== "android") return () => {};

  push();
  const stopPlayer = usePlayer.subscribe(push);
  const stopProgress = useProgress.subscribe((state, prev) => {
    if (state.duration !== prev.duration) push();
  });

  return () => {
    stopPlayer();
    stopProgress();
    lastKey = "";
  };
};
