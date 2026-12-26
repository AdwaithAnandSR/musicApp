import { requireOptionalNativeModule } from "expo-modules-core";

export type MusicWidgetState = {
  hasTrack: boolean;
  trackId: string;
  title: string;
  artist: string;
  artwork: string;
  isPlaying: boolean;
  durationMs: number;
  positionMs: number;
};

export type MusicWidgetQueueItem = {
  id: string;
  title: string;
  artist: string;
  artwork: string;
  durationMs: number;
};

export type MusicWidgetLyricsPayload = {
  trackId: string;
  status: "loading" | "none" | "ready";
  synced: boolean;
  /** Synced lines: start and end in milliseconds, plus the text. */
  lines: { s: number; e: number; t: string }[];
  /** Plain (unsynced) lines. */
  text: string[];
};

export type MusicWidgetConfig = {
  /** 0..100. Minimum is raised automatically on bright artwork for legibility. */
  scrimPercent: number;
};

export type MusicWidgetInstanceConfig = {
  /** Overrides the global scrim for one widget. Omit to use the global value. */
  scrimPercent?: number;
};

export type MusicWidgetPlayerState = {
  view: "controls" | "playlists" | "songs";
  isRandomOn: boolean;
  isTimerOn: boolean;
  timerLabel: string;
  timerEndMs?: number;
  playlists: { id: string; name: string }[];
  selectedPlaylistName: string;
  songs: { id: string; title: string }[];
  hasMoreSongs: boolean;
  isLoadingMore: boolean;
  isLoadingInitial: boolean;
};

export type MusicWidgetKind = "HERO" | "COMPACT" | "LYRICS" | "PLAYER";

export type MusicWidgetInfo = {
  id: number;
  kind: MusicWidgetKind;
  widthDp: number;
  heightDp: number;
};

type MusicWidgetNative = {
  ping(): string;
  setState(json: string): boolean;
  setQueue(json: string): boolean;
  setWidgetPlayer(json: string): boolean;
  setLyrics(json: string): boolean;
  clear(): boolean;
  setConfig(json: string): boolean;
  getWidgets(): string;
  setInstanceConfig(id: number, json: string): boolean;
};

const native = requireOptionalNativeModule<MusicWidgetNative>("MusicWidget");

export function ping(): string {
  return native ? native.ping() : "native-module-missing";
}

export function setWidgetState(state: MusicWidgetState): boolean {
  if (!native) return false;
  try {
    return native.setState(JSON.stringify(state));
  } catch (e) {
    return false;
  }
}

/** Mirrors the play queue natively so the widget works after the app is closed. */
export function setWidgetQueue(items: MusicWidgetQueueItem[]): boolean {
  if (!native) return false;
  try {
    return native.setQueue(JSON.stringify(items));
  } catch (e) {
    return false;
  }
}

/** Pushes quick-action and playlist/song browser state to the Music Player widget. */
export function setWidgetPlayer(payload: MusicWidgetPlayerState): boolean {
  if (!native) return false;
  try {
    return native.setWidgetPlayer(JSON.stringify(payload));
  } catch (e) {
    return false;
  }
}

/** Sends the current track's lyrics to the lyrics widget. */
export function setWidgetLyrics(payload: MusicWidgetLyricsPayload): boolean {
  if (!native) return false;
  try {
    return native.setLyrics(JSON.stringify(payload));
  } catch (e) {
    return false;
  }
}

export function clearWidgetState(): boolean {
  if (!native) return false;
  try {
    return native.clear();
  } catch (e) {
    return false;
  }
}

export function setWidgetConfig(config: MusicWidgetConfig): boolean {
  if (!native) return false;
  try {
    return native.setConfig(JSON.stringify(config));
  } catch (e) {
    return false;
  }
}

/** Lists the widgets currently placed on the home screen. */
export function getWidgets(): MusicWidgetInfo[] {
  if (!native) return [];
  try {
    const parsed = JSON.parse(native.getWidgets());
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

export function setWidgetInstanceConfig(
  id: number,
  config: MusicWidgetInstanceConfig,
): boolean {
  if (!native) return false;
  try {
    return native.setInstanceConfig(id, JSON.stringify(config));
  } catch (e) {
    return false;
  }
}

export default native;
