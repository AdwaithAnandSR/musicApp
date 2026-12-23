import { Platform } from "react-native";

import { usePlayer } from "@store/player";

import { setWidgetLyrics } from "../../modules/music-widget";
import { buildLyricsPayload } from "./widgetBridgeState";

let lastLyricsTrack = null;
let lastLyricsRef;
let lastLyricsTextRef;
let lastLyricsSynced;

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
 * Pushes current-track lyrics to the native widget. Playback state and queue updates
 * come directly from the expo-music foreground service, so they keep working with no
 * JS runtime. Returns a stop function.
 */
export const startWidgetBridge = () => {
  if (Platform.OS !== "android") return () => {};

  pushLyrics(usePlayer.getState().currentTrack);
  const stopPlayer = usePlayer.subscribe((state) => {
    pushLyrics(state.currentTrack);
  });

  return () => {
    stopPlayer();
    lastLyricsTrack = null;
    lastLyricsRef = undefined;
    lastLyricsTextRef = undefined;
    lastLyricsSynced = undefined;
  };
};
