import { Platform } from "react-native";

import { usePlayer, useProgress } from "@store/player";

import { setWidgetState } from "../../modules/music-widget";
import {
  buildWidgetState,
  hasPositionDrifted,
  secondsToMs,
  widgetStateKey,
} from "./widgetBridgeState";

let lastKey = "";
let anchor = null;

const push = (force = false) => {
  const state = buildWidgetState(usePlayer.getState(), useProgress.getState());
  const key = widgetStateKey(state);
  if (!force && key === lastKey) return;
  lastKey = key;
  anchor = {
    positionMs: state.positionMs,
    isPlaying: state.isPlaying,
    at: Date.now(),
  };
  setWidgetState(state);
};

/**
 * Pushes now-playing changes to the native widget. Returns a stop function.
 * Position ticks are not pushed one by one: the native side extrapolates from an
 * anchor. A new anchor is pushed on duration changes and when playback drifts
 * from the extrapolation (seek, stall).
 */
export const startWidgetBridge = () => {
  if (Platform.OS !== "android") return () => {};

  push();
  const stopPlayer = usePlayer.subscribe(() => push());
  const stopProgress = useProgress.subscribe((state, prev) => {
    if (state.duration !== prev.duration) {
      push();
      return;
    }
    if (hasPositionDrifted(anchor, secondsToMs(state.position), Date.now())) {
      push(true);
    }
  });

  return () => {
    stopPlayer();
    stopProgress();
    lastKey = "";
    anchor = null;
  };
};
