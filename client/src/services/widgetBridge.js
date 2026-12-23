import { Platform } from "react-native";

import { usePlayer, useProgress } from "@store/player";

import { setWidgetLyrics, setWidgetQueue, setWidgetState } from "../../modules/music-widget";
import {
  buildLyricsPayload,
  buildWidgetQueue,
  buildWidgetState,
  hasPositionDrifted,
  secondsToMs,
  shouldPush,
  widgetStateKey,
} from "./widgetBridgeState";

let lastKey = "";
let anchor = null;
let hadTrack = false;
let lastQueueRef = null;
let lastQueueJson = "";
let lastLyricsTrack = null;
let lastLyricsRef;
let lastLyricsTextRef;
let lastLyricsSynced;

const push = (force = false) => {
  const state = buildWidgetState(usePlayer.getState(), useProgress.getState());
  const key = widgetStateKey(state);
  if (!shouldPush({ state, key, lastKey, hadTrack, force })) return;
  lastKey = key;
  hadTrack = state.hasTrack;
  anchor = {
    positionMs: state.positionMs,
    isPlaying: state.isPlaying,
    at: Date.now(),
  };
  setWidgetState(state);
};

// The native widget keeps its own copy of the queue so it can name the current track
// after the app is closed. Only sent when the queue actually changed.
const pushQueue = (queue) => {
  if (queue === lastQueueRef) return;
  lastQueueRef = queue;
  const items = buildWidgetQueue(queue);
  const json = JSON.stringify(items);
  if (json === lastQueueJson) return;
  lastQueueJson = json;
  setWidgetQueue(items);
};

// Lyrics of the current track, for the lyrics widget. Only rebuilt when the track or
// its lyrics data actually changed.
const pushLyrics = (track) => {
  if (!track) return;
  const id = track._id || track.id;
  if (
    lastLyricsTrack === id &&
    lastLyricsRef === track.lyrics &&
    lastLyricsTextRef === track.lyricsAsText &&
    lastLyricsSynced === track.synced
  ) {
    return;
  }
  lastLyricsTrack = id;
  lastLyricsRef = track.lyrics;
  lastLyricsTextRef = track.lyricsAsText;
  lastLyricsSynced = track.synced;
  setWidgetLyrics(buildLyricsPayload(track));
};

/**
 * Pushes now-playing changes to the native widget. Returns a stop function.
 * Position ticks are not pushed one by one: the native side extrapolates from an
 * anchor. A new anchor is pushed on duration changes and when playback drifts
 * from the extrapolation (seek, stall).
 */
export const startWidgetBridge = () => {
  if (Platform.OS !== "android") return () => {};

  pushQueue(usePlayer.getState().queue);
  pushLyrics(usePlayer.getState().currentTrack);
  push();
  const stopPlayer = usePlayer.subscribe((state) => {
    pushQueue(state.queue);
    pushLyrics(state.currentTrack);
    push();
  });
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
    hadTrack = false;
    lastQueueRef = null;
    lastQueueJson = "";
    lastLyricsTrack = null;
    lastLyricsRef = undefined;
    lastLyricsTextRef = undefined;
    lastLyricsSynced = undefined;
  };
};
