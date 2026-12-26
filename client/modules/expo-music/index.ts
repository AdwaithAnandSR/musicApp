import { requireOptionalNativeModule } from "expo-modules-core";

export type MusicItem = {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  artwork: string;
  durationMs: number;
  isLocal: boolean;
  mimeType?: string | null;
};

export type QueuePaginationDescriptor = Record<string, any>;

export type MusicSnapshot = {
  revision: number;
  updatedAtMs: number;
  connected: boolean;
  queueCount?: number;
  playNextCount?: number;
  smartHistoryCount?: number;
  timelineFingerprint?: string;
  queue?: MusicItem[];
  playNextQueue?: MusicItem[];
  smartHistory?: MusicItem[];
  smartNextTrack: MusicItem | null;
  currentTrack: MusicItem | null;
  currentTrackId: string | null;
  currentTrackIndex: number;
  currentOverrideKind: "playNext" | "smart" | null;
  isPlayingFromPlayNext: boolean;
  isPlaying: boolean;
  playWhenReady: boolean;
  isBuffering: boolean;
  isLoaded: boolean;
  isStopped: boolean;
  hasEnded: boolean;
  playbackState: "idle" | "buffering" | "ready" | "ended" | "unknown";
  timelineIndex: number;
  timelineCount: number;
  positionMs: number;
  durationMs: number;
  bufferedPositionMs: number;
  playbackRate: number;
  repeatMode: "off" | "queue" | "one";
  queueRepeatAllowed: boolean;
  loopMode: "none" | "all" | "single";
  smartQueueEnabled: boolean;
  timerEndMs: number | null;
  error: string | null;
  currentPlaylistId: string | null;
  isRandomPlaylist: boolean;
  randomSeed: string | number | null;
  isLocalPlaylist: boolean;
  queueHasMore?: boolean;
  queuePagination?: QueuePaginationDescriptor | null;
  queueBoundaryState?: "idle" | "fetching" | "retrying" | "failed";
  queueBoundaryRequestId?: number;
  queueBoundaryAttempt?: number;
  queueBoundaryMaxAttempts?: number;
  queueBoundaryError?: string | null;
};

export type MusicTimelinePart = {
  kind: string;
  offset: number;
  total: number;
  items: MusicItem[];
};

export type MusicProgress = {
  positionMs: number;
  bufferedPositionMs: number;
  durationMs: number | null;
  isPlaying: boolean;
  isBuffering: boolean;
  playbackState: number;
  currentIndex: number;
  updatedAtMs: number;
};

type ExpoMusicNative = {
  connect(): Promise<boolean>;
  sendCommand(action: string, payload: string): Promise<string>;
  getTimelinePart(kind: string, offset: number, limit: number): Promise<string>;
  addListener(
    eventName: "onPlaybackState",
    listener: (event: { snapshot: string }) => void,
  ): { remove(): void };
  addListener(
    eventName: "onPlaybackProgress",
    listener: (event: MusicProgress) => void,
  ): { remove(): void };
};

const native =
  requireOptionalNativeModule<ExpoMusicNative>("ExpoMusic");

export const isAvailable = Boolean(native);

const COMMANDS = {
  GET_STATE: "expo.modules.music.GET_STATE",
  GET_TIMELINE_PART: "expo.modules.music.GET_TIMELINE_PART",
  SET_QUEUE: "expo.modules.music.SET_QUEUE",
  SET_QUEUE_PAGINATION: "expo.modules.music.SET_QUEUE_PAGINATION",
  REPORT_QUEUE_CONTINUATION: "expo.modules.music.REPORT_QUEUE_CONTINUATION",
  APPEND_QUEUE: "expo.modules.music.APPEND_QUEUE",
  REMOVE_QUEUE: "expo.modules.music.REMOVE_QUEUE",
  REPLACE_ITEM: "expo.modules.music.REPLACE_ITEM",
  PLAY_INDEX: "expo.modules.music.PLAY_INDEX",
  ADD_PLAY_NEXT: "expo.modules.music.ADD_PLAY_NEXT",
  REMOVE_PLAY_NEXT: "expo.modules.music.REMOVE_PLAY_NEXT",
  CLEAR_PLAY_NEXT: "expo.modules.music.CLEAR_PLAY_NEXT",
  SET_SMART_NEXT: "expo.modules.music.SET_SMART_NEXT",
  SET_SMART_QUEUE_ENABLED:
    "expo.modules.music.SET_SMART_QUEUE_ENABLED",
  SET_REPEAT_MODE: "expo.modules.music.SET_REPEAT_MODE",
  SET_QUEUE_LOOP_ALLOWED:
    "expo.modules.music.SET_QUEUE_LOOP_ALLOWED",
  PLAY: "expo.modules.music.PLAY",
  PAUSE: "expo.modules.music.PAUSE",
  TOGGLE: "expo.modules.music.TOGGLE",
  NEXT: "expo.modules.music.NEXT",
  PREVIOUS: "expo.modules.music.PREVIOUS",
  SEEK_TO: "expo.modules.music.SEEK_TO",
  SET_PLAYBACK_RATE: "expo.modules.music.SET_PLAYBACK_RATE",
  SET_SLEEP_TIMER: "expo.modules.music.SET_SLEEP_TIMER",
  CLEAR_PLAYBACK: "expo.modules.music.CLEAR_PLAYBACK",
} as const;

export const musicCommands = COMMANDS;

function parseSnapshot(json: string | null | undefined): MusicSnapshot | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as MusicSnapshot;
  } catch (e) {
    return null;
  }
}

export async function connectNativeMusic(): Promise<boolean> {
  if (!native) return false;
  try {
    return await native.connect();
  } catch (e) {
    return false;
  }
}

export async function sendNativeMusicCommand(
  action: string,
  payload: Record<string, any> = {},
): Promise<MusicSnapshot | null> {
  if (!native) return null;
  try {
    const raw = await native.sendCommand(action, JSON.stringify(payload));
    return parseSnapshot(raw);
  } catch (e) {
    return null;
  }
}

export async function getNativeTimelinePart(
  kind: string,
  offset = 0,
  limit = 100,
): Promise<MusicTimelinePart | null> {
  if (!native) return null;
  try {
    const raw = await native.getTimelinePart(kind, offset, limit);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      kind: typeof parsed.kind === "string" ? parsed.kind : kind,
      offset: Number.isFinite(Number(parsed.offset)) ? Number(parsed.offset) : offset,
      total: Number.isFinite(Number(parsed.total)) ? Number(parsed.total) : 0,
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch (e) {
    return null;
  }
}

export function getNativeMusicSnapshot(): Promise<MusicSnapshot | null> {
  return sendNativeMusicCommand(COMMANDS.GET_STATE, {});
}

export function onNativePlaybackState(
  listener: (snapshot: MusicSnapshot) => void,
): () => void {
  if (!native) return () => {};
  const subscription = native.addListener("onPlaybackState", (event) => {
    const snapshot = parseSnapshot(event?.snapshot);
    if (snapshot) listener(snapshot);
  });
  return () => subscription.remove();
}

export function onNativePlaybackProgress(
  listener: (progress: MusicProgress) => void,
): () => void {
  if (!native) return () => {};
  const subscription = native.addListener("onPlaybackProgress", (event) => {
    const progress = event as MusicProgress;
    if (!progress || typeof progress.positionMs !== "number") return;
    listener(progress);
  });
  return () => subscription.remove();
}

export default native;
