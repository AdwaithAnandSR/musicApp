import React, { useEffect, useMemo, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import {
  BlurMask,
  Canvas,
  Group,
  LinearGradient,
  Path,
  RoundedRect,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import * as Haptics from "expo-haptics";

import { useOptionalTheme } from "@context/ThemeContext";

const DEFAULT_BAR_COUNT = 52;
const CANVAS_HEIGHT = 48;
const MAX_BAR_HEIGHT = 34;
const MIN_BAR_HEIGHT = 5;
const TIME_WRAP_SECONDS = 3600;

export interface SkiaWaveformScrubberProps {
  /** Total pixel width of the interactive scrubber track. */
  width: number;
  /** Shared playhead X position in pixels `[0..width]`. */
  panX: SharedValue<number>;
  /** Shared flag indicating an active drag/scrub gesture. */
  isSeekingUI: SharedValue<boolean>;
  /** Unique track key used to seed organic waveform energy envelopes. */
  trackKey?: string;
  /** Optional normalized peak array (`0..1`) for real backend audio peaks. */
  waveformData?: number[];
  /** Animates subtle live frequency ripples while audio is playing. */
  isPlaying?: boolean;
  /** Optional track-specific highlight color blended with the seasonal accent. */
  accentColor?: string;
  /** Callback fired with normalized seek ratio `[0..1]` when scrubbing ends. */
  onSeekComplete: (ratio: number) => void;
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildWaveformBars(
  trackKey: string,
  count: number,
  waveformData?: number[],
): number[] {
  if (Array.isArray(waveformData) && waveformData.length > 0) {
    return Array.from({ length: count }, (_, idx) => {
      const sampleIdx = Math.min(
        waveformData.length - 1,
        Math.floor((idx / Math.max(1, count - 1)) * (waveformData.length - 1)),
      );
      const raw = waveformData[sampleIdx];
      return Number.isFinite(raw) ? Math.min(1, Math.max(0.14, raw)) : 0.4;
    });
  }

  const rand = mulberry32(hashString(trackKey || "seasonal-track"));
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;

  return Array.from({ length: count }, (_, idx) => {
    const t = idx / Math.max(1, count - 1);
    const introOutro = Math.sin(t * Math.PI) * 0.65 + 0.35;
    const phraseA = 0.5 + 0.5 * Math.sin(t * Math.PI * 3.1 + p1);
    const phraseB = 0.5 + 0.5 * Math.cos(t * Math.PI * 6.7 + p2);
    const transient = 0.68 + rand() * 0.5;
    const energy = (phraseA * 0.52 + phraseB * 0.48) * introOutro * transient;
    return Math.min(1, Math.max(0.16, 0.16 + energy * 0.88));
  });
}

function triggerSelectionTick() {
  Haptics.selectionAsync().catch(() => {});
}

export const SkiaWaveformScrubber: React.FC<SkiaWaveformScrubberProps> = ({
  width,
  panX,
  isSeekingUI,
  trackKey = "default-track",
  waveformData,
  isPlaying = false,
  accentColor,
  onSeekComplete,
}) => {
  "use no memo";

  const theme = useOptionalTheme();
  const [isAppActive, setIsAppActive] = useState<boolean>(
    () =>
      AppState.currentState !== "background" &&
      AppState.currentState !== "inactive",
  );

  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      setIsAppActive(nextState === "active");
    });
    return () => {
      sub?.remove?.();
    };
  }, []);

  const reduceMotion = theme?.reduceMotion ?? false;
  const springConfig = theme?.springConfig ?? {
    damping: 15,
    stiffness: 110,
    mass: 0.8,
  };
  const seasonalAccent = theme?.colors.accent ?? "#00E5FF";
  const primaryColor = accentColor || seasonalAccent;
  const secondaryColor =
    accentColor && accentColor !== seasonalAccent ? seasonalAccent : "#FFFFFF";

  const safeWidth = Math.max(40, width);
  const barCount = DEFAULT_BAR_COUNT;
  const step = safeWidth / barCount;
  const barWidth = Math.max(2.1, step * 0.56);
  const barRadius = barWidth / 2;
  const midY = CANVAS_HEIGHT / 2;

  const bars = useMemo(
    () => buildWaveformBars(trackKey, barCount, waveformData),
    [barCount, trackKey, waveformData],
  );

  const wavePhase = useSharedValue<number>(0);
  const scrubProgress = useSharedValue<number>(0);
  const lastHapticBar = useSharedValue<number>(-1);
  const startPanX = useSharedValue<number>(0);
  const didActivatePan = useSharedValue<boolean>(false);

  const shouldAnimate = isPlaying && !reduceMotion && isAppActive;

  const frameCallback = useFrameCallback((frameInfo) => {
    "worklet";
    const dt = Math.min((frameInfo.timeSincePreviousFrame ?? 16.67) / 1000, 0.05);
    const next = wavePhase.get() + dt;
    wavePhase.set(next >= TIME_WRAP_SECONDS ? next - TIME_WRAP_SECONDS : next);
  }, false);

  useEffect(() => {
    frameCallback.setActive(shouldAnimate);
    return () => {
      frameCallback.setActive(false);
    };
  }, [frameCallback, shouldAnimate]);

  const scrubGesture = usePanGesture({
    activeOffsetX: [-4, 4],
    failOffsetY: [-18, 18],
    onBegin: () => {
      "worklet";
      startPanX.set(panX.get());
      didActivatePan.set(false);
    },
    onActivate: (event) => {
      "worklet";
      const clampedX = Math.max(0, Math.min(safeWidth, event.x));
      didActivatePan.set(true);
      isSeekingUI.set(true);
      scrubProgress.set(
        withSpring(1, {
          damping: Math.max(12, springConfig.damping),
          stiffness: Math.max(220, springConfig.stiffness * 1.8),
          mass: springConfig.mass,
        }),
      );
      panX.set(clampedX);
      const barIdx = Math.floor(clampedX / step);
      lastHapticBar.set(barIdx);
      scheduleOnRN(triggerSelectionTick);
    },
    onUpdate: (event) => {
      "worklet";
      const clampedX = Math.max(0, Math.min(safeWidth, event.x));
      panX.set(clampedX);
      const barIdx = Math.floor(clampedX / step);
      if (Math.abs(barIdx - lastHapticBar.get()) >= 3) {
        lastHapticBar.set(barIdx);
        scheduleOnRN(triggerSelectionTick);
      }
    },
    onFinalize: (event) => {
      "worklet";
      if (!didActivatePan.get()) {
        return;
      }
      didActivatePan.set(false);
      isSeekingUI.set(false);
      lastHapticBar.set(-1);
      scrubProgress.set(
        withSpring(0, {
          damping: springConfig.damping,
          stiffness: Math.max(180, springConfig.stiffness * 1.5),
          mass: springConfig.mass,
        }),
      );
      if (event.canceled) {
        panX.set(startPanX.get());
        return;
      }
      const ratio = Math.max(0, Math.min(1, panX.get() / safeWidth));
      scheduleOnRN(onSeekComplete, ratio);
    },
  });

  const tapSeekGesture = useTapGesture({
    maxDistance: 10,
    onDeactivate: (event) => {
      "worklet";
      if (event.canceled) return;
      const clampedX = Math.max(0, Math.min(safeWidth, event.x));
      const ratio = clampedX / safeWidth;
      panX.set(clampedX);
      scrubProgress.set(
        withSpring(0, {
          damping: springConfig.damping,
          stiffness: Math.max(200, springConfig.stiffness * 1.6),
          mass: springConfig.mass,
        }),
      );
      scheduleOnRN(triggerSelectionTick);
      scheduleOnRN(onSeekComplete, ratio);
    },
  });

  const gesture = useCompetingGestures(scrubGesture, tapSeekGesture);

  const wavePaths = useDerivedValue(() => {
    "worklet";
    const headX = Math.max(0, Math.min(safeWidth, panX.get()));
    const phase = wavePhase.get();
    const scrub = scrubProgress.get();

    const playedBuilder = Skia.PathBuilder.Make();
    const unplayedBuilder = Skia.PathBuilder.Make();

    for (let i = 0; i < barCount; i += 1) {
      const centerX = i * step + step * 0.5;
      const dist = Math.abs(centerX - headX);
      const normDist = dist / safeWidth;

      // Magnetic Gaussian bulge around the playhead while scrubbing.
      const lens = Math.exp(-(dist * dist) / (safeWidth * safeWidth * 0.012));
      const scrubLift = scrub * lens * 0.52;

      // Subtle live harmonic wave traveling outward from playhead during playback.
      const ripple =
        isPlaying && !reduceMotion
          ? Math.sin(i * 0.52 - phase * 6.0) *
            Math.exp(-normDist * 4.5) *
            0.12
          : 0;

      const rawAmp = bars[i] + scrubLift + ripple;
      const clampedAmp = rawAmp < 0.14 ? 0.14 : rawAmp > 1.28 ? 1.28 : rawAmp;
      const barHeight = Math.max(
        MIN_BAR_HEIGHT,
        Math.min(CANVAS_HEIGHT - 6, clampedAmp * MAX_BAR_HEIGHT),
      );
      const x = centerX - barWidth * 0.5;
      const y = midY - barHeight * 0.5;
      const rrect = Skia.RRectXY(
        Skia.XYWHRect(x, y, barWidth, barHeight),
        barRadius,
        barRadius,
      );

      if (centerX <= headX) {
        playedBuilder.addRRect(rrect);
      } else {
        unplayedBuilder.addRRect(rrect);
      }
    }

    return {
      played: playedBuilder.detach(),
      unplayed: unplayedBuilder.detach(),
    };
  });

  const playedPath = useDerivedValue(() => wavePaths.get().played);
  const unplayedPath = useDerivedValue(() => wavePaths.get().unplayed);

  const cursorWidth = useDerivedValue(() => 3.0 + scrubProgress.get() * 1.4);
  const cursorHeight = useDerivedValue(() => 24 + scrubProgress.get() * 18);
  const cursorX = useDerivedValue(() => {
    const headX = Math.max(0, Math.min(safeWidth, panX.get()));
    return headX - cursorWidth.get() * 0.5;
  });
  const cursorY = useDerivedValue(() => midY - cursorHeight.get() * 0.5);
  const haloOpacity = useDerivedValue(() => 0.45 + scrubProgress.get() * 0.45);

  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        style={[styles.container, { width: safeWidth, height: CANVAS_HEIGHT }]}
        accessibilityRole="adjustable"
        accessibilityLabel="Audio waveform seek bar"
      >
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Path path={unplayedPath} color="rgba(255, 255, 255, 0.24)" />

          <Path path={playedPath}>
            <LinearGradient
              start={vec(0, midY)}
              end={vec(safeWidth, midY)}
              colors={[primaryColor, secondaryColor, primaryColor]}
            />
          </Path>

          <Group opacity={haloOpacity}>
            <RoundedRect
              x={cursorX}
              y={cursorY}
              width={cursorWidth}
              height={cursorHeight}
              r={4}
              color={primaryColor}
            >
              <BlurMask blur={7} style="normal" />
            </RoundedRect>
          </Group>

          <RoundedRect
            x={cursorX}
            y={cursorY}
            width={cursorWidth}
            height={cursorHeight}
            r={4}
            color="#FFFFFF"
          />
        </Canvas>
      </View>
    </GestureDetector>
  );
};

const styles = StyleSheet.create({
  container: {
    justifyContent: "center",
    marginHorizontal: 8,
  },
});

export default SkiaWaveformScrubber;
