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
  const durationSeconds = progress?.duration || track.duration || 0;
  return {
    hasTrack: true,
    trackId: String(track._id || track.id || ""),
    title: typeof track.title === "string" ? track.title : "",
    artist: firstArtist(track.artist),
    artwork: String(track.cover || track.artwork || ""),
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
