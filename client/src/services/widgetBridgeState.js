// Pure helpers for the widget bridge (no imports, so they are unit-testable).

const firstArtist = (artist) => {
  if (typeof artist !== "string") return "";
  const first = artist.split(",")[0].trim();
  return first || artist.trim();
};

const toMs = (seconds) => {
  const n = Number(seconds);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : 0;
};

/** The widget-relevant fields of one track. Used for the current track and the queue. */
export const toWidgetItem = (track) => ({
  id: String(track?._id || track?.id || ""),
  title: typeof track?.title === "string" ? track.title : "",
  artist: firstArtist(track?.artist),
  artwork: String(track?.cover || track?.artwork || ""),
  durationMs: toMs(track?.duration),
});

/** More tracks than this are not mirrored natively (the widget then follows JS only). */
export const MAX_QUEUE_ITEMS = 2000;

/**
 * Mirrors the queue the way the native playlist is built: only tracks with a playable
 * url, in order. The native side checks the length against the real playlist.
 */
export const buildWidgetQueue = (queue) => {
  if (!Array.isArray(queue)) return [];
  const items = [];
  for (const track of queue) {
    if (typeof track?.url === "string" && track.url.length > 0) {
      items.push(toWidgetItem(track));
    }
  }
  return items.length > MAX_QUEUE_ITEMS ? [] : items;
};

/** Builds the JSON-safe state object the native widget expects. */
export const buildWidgetState = (player, progress) => {
  const track = player?.currentTrack;
  if (!track) {
    return {
      hasTrack: false,
      trackId: "",
      title: "",
      artist: "",
      artwork: "",
      isPlaying: false,
      durationMs: 0,
      positionMs: 0,
    };
  }
  const item = toWidgetItem(track);
  const durationSeconds = progress?.duration || track.duration || 0;
  return {
    hasTrack: true,
    trackId: item.id,
    title: item.title,
    artist: item.artist,
    artwork: item.artwork,
    isPlaying: Boolean(player.isPlaying),
    durationMs: toMs(durationSeconds),
    positionMs: toMs(progress?.position),
  };
};

/** Fields whose change should trigger a native update (position is excluded). */
export const widgetStateKey = (state) =>
  [
    state.hasTrack ? 1 : 0,
    state.trackId,
    state.title,
    state.artist,
    state.artwork,
    state.isPlaying ? 1 : 0,
    state.durationMs,
  ].join("|");

/** Where the native widget thinks playback is, extrapolated to `nowMs`. */
export const expectedPositionMs = (anchor, nowMs) => {
  if (!anchor) return 0;
  if (!anchor.isPlaying) return anchor.positionMs;
  const delta = nowMs - anchor.at;
  return anchor.positionMs + (delta > 0 ? delta : 0);
};

/** True when real playback has drifted from the widget's extrapolation (seek, stall). */
export const hasPositionDrifted = (anchor, positionMs, nowMs, thresholdMs = 2000) => {
  if (!anchor) return false;
  return Math.abs(positionMs - expectedPositionMs(anchor, nowMs)) > thresholdMs;
};

/** Seconds (as stored by the progress store) to whole milliseconds. */
export const secondsToMs = (seconds) => {
  const n = Number(seconds);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : 0;
};

/**
 * Decides whether a snapshot should be sent to the native widget.
 * An empty snapshot is never sent before a track has been seen in this session, so
 * app start-up cannot wipe the last real content the widget is showing.
 */
export const shouldPush = ({ state, key, lastKey, hadTrack, force }) => {
  if (force) return true;
  if (key === lastKey) return false;
  if (!state.hasTrack && !hadTrack) return false;
  return true;
};
