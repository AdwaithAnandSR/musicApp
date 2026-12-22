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

export type MusicWidgetConfig = {
  /** 0..100. Minimum is raised automatically on bright artwork for legibility. */
  scrimPercent: number;
};

type MusicWidgetNative = {
  ping(): string;
  setState(json: string): boolean;
  clear(): boolean;
  setConfig(json: string): boolean;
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

export default native;
