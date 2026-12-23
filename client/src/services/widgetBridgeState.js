// Pure lyrics helpers for the widget bridge (no imports, so they are unit-testable).

/** More lines than this are not sent to the widget. */
export const MAX_LYRIC_LINES = 600;

const cleanText = (value) => (typeof value === "string" ? value.trim() : "");

/**
 * The lyrics of a track in the compact form the native widget uses.
 * status: "loading" until the app has answered, "none" when there are no lyrics,
 * "ready" otherwise (synced lines with timestamps, or plain text lines).
 */
export const buildLyricsPayload = (track) => {
  const trackId = String(track?._id || track?.id || "");
  const empty = { trackId, status: "none", synced: false, lines: [], text: [] };
  if (!track) return empty;

  const rawLines = track.lyrics;
  const rawText = track.lyricsAsText;
  if (rawLines === undefined && rawText === undefined) {
    return { ...empty, status: "loading" };
  }

  const lines = [];
  if (Array.isArray(rawLines)) {
    for (const item of rawLines) {
      const start = Number(item?.start);
      if (!Number.isFinite(start) || start < 0) continue;
      const end = Number(item?.end);
      lines.push({
        s: Math.round(start * 1000),
        e: Number.isFinite(end) && end > start ? Math.round(end * 1000) : 0,
        t: cleanText(item?.line),
      });
    }
  }
  lines.sort((a, b) => a.s - b.s);

  const synced = track.synced === true && lines.length > 0;
  if (synced) {
    return { trackId, status: "ready", synced: true, lines: lines.slice(0, MAX_LYRIC_LINES), text: [] };
  }

  let text = Array.isArray(rawText) ? rawText.map(cleanText).filter(Boolean) : [];
  if (text.length === 0) text = lines.map((line) => line.t).filter(Boolean);
  if (text.length === 0) return empty;
  return { trackId, status: "ready", synced: false, lines: [], text: text.slice(0, MAX_LYRIC_LINES) };
};
