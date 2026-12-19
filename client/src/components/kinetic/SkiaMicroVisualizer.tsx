import React, { useEffect, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import {
  BlurMask,
  Canvas,
  Group,
  LinearGradient,
  RoundedRect,
  vec,
} from "@shopify/react-native-skia";
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import { useOptionalTheme } from "@context/ThemeContext";

const BAR_INDICES = [0, 1, 2, 3, 4] as const;
const BAR_COUNT = BAR_INDICES.length;
const REST_HEIGHTS = [0.24, 0.42, 0.34, 0.48, 0.22] as const;
const FREQ_MULTIPLIERS = [2.6, 3.8, 3.1, 4.4, 2.9] as const;
const PHASE_OFFSETS = [0.0, 1.35, 2.6, 0.8, 3.9] as const;
const TIME_WRAP_SECONDS = 3600;

export interface SkiaMicroVisualizerProps {
  /** Animates the bouncing waveform only while audio is actively playing. */
  isPlaying: boolean;
  /** Visual placement style: frosted overlay on thumbnails or inline strip. */
  variant?: "thumbnail" | "inline";
  /** Optional explicit width/height override. */
  width?: number;
  height?: number;
  /** Optional color override; defaults to active seasonal theme accent. */
  color?: string;
  /** Secondary top highlight color for bar gradient. */
  highlightColor?: string;
  /** Numeric phase seed so different tracks don't mirror identical frames. */
  seed?: number;
  style?: StyleProp<ViewStyle>;
}

interface VisualizerBarProps {
  index: number;
  x: number;
  barWidth: number;
  canvasHeight: number;
  phase: SharedValue<number>;
  energy: SharedValue<number>;
  seedOffset: number;
}

const VisualizerBar: React.FC<VisualizerBarProps> = ({
  index,
  x,
  barWidth,
  canvasHeight,
  phase,
  energy,
  seedOffset,
}) => {
  const restRatio = REST_HEIGHTS[index];
  const freq = FREQ_MULTIPLIERS[index];
  const offset = PHASE_OFFSETS[index] + seedOffset;
  const maxBarHeight = Math.max(4, canvasHeight - 2);
  const radius = barWidth / 2;

  const barHeight = useDerivedValue(() => {
    "worklet";
    const t = phase.get();
    const e = energy.get();
    const waveA = 0.5 + 0.5 * Math.sin(t * freq + offset);
    const waveB = 0.5 + 0.5 * Math.cos(t * (freq * 0.62) - offset * 0.7);
    const animatedRatio = 0.22 + 0.78 * (waveA * 0.68 + waveB * 0.32);
    const ratio = restRatio + (animatedRatio - restRatio) * e;
    return Math.max(barWidth, ratio * maxBarHeight);
  });

  const barY = useDerivedValue(() => {
    "worklet";
    return (canvasHeight - barHeight.get()) * 0.5;
  });

  return (
    <RoundedRect
      x={x}
      y={barY}
      width={barWidth}
      height={barHeight}
      r={radius}
    />
  );
};

export const SkiaMicroVisualizer: React.FC<SkiaMicroVisualizerProps> = ({
  isPlaying,
  variant = "inline",
  width,
  height,
  color,
  highlightColor = "#FFFFFF",
  seed = 0,
  style,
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
  const accent = color ?? theme?.colors.accent ?? "#00E5FF";

  const resolvedWidth = width ?? (variant === "thumbnail" ? 26 : 24);
  const resolvedHeight = height ?? (variant === "thumbnail" ? 20 : 18);
  const gap = variant === "thumbnail" ? 2.4 : 2.2;
  const barWidth = Math.max(
    2,
    (resolvedWidth - gap * (BAR_COUNT - 1)) / BAR_COUNT,
  );
  const seedOffset = (seed % 17) * 0.37;

  const phase = useSharedValue<number>(0);
  const energy = useSharedValue<number>(isPlaying && !reduceMotion ? 1 : 0);

  useEffect(() => {
    energy.set(
      withTiming(isPlaying && !reduceMotion ? 1 : 0, {
        duration: isPlaying ? 180 : 280,
      }),
    );
  }, [energy, isPlaying, reduceMotion]);

  const shouldAnimate = isPlaying && !reduceMotion && isAppActive;

  const frameCallback = useFrameCallback((frameInfo) => {
    "worklet";
    const dt = Math.min((frameInfo.timeSincePreviousFrame ?? 16.67) / 1000, 0.05);
    const next = phase.get() + dt;
    phase.set(next >= TIME_WRAP_SECONDS ? next - TIME_WRAP_SECONDS : next);
  }, false);

  useEffect(() => {
    frameCallback.setActive(shouldAnimate);
    return () => {
      frameCallback.setActive(false);
    };
  }, [frameCallback, shouldAnimate]);

  const canvasNode = (
    <Canvas
      style={{ width: resolvedWidth, height: resolvedHeight }}
      pointerEvents="none"
    >
      <Group>
        <LinearGradient
          start={vec(0, 0)}
          end={vec(0, resolvedHeight)}
          colors={[highlightColor, accent]}
        />
        {variant === "thumbnail" && <BlurMask blur={0.6} style="solid" />}
        {BAR_INDICES.map((idx) => (
          <VisualizerBar
            key={idx}
            index={idx}
            x={idx * (barWidth + gap)}
            barWidth={barWidth}
            canvasHeight={resolvedHeight}
            phase={phase}
            energy={energy}
            seedOffset={seedOffset}
          />
        ))}
      </Group>
    </Canvas>
  );

  if (variant === "thumbnail") {
    return (
      <View
        pointerEvents="none"
        style={[
          styles.thumbnailBadge,
          { borderColor: theme?.colors.accentGlow ?? "rgba(255,255,255,0.22)" },
          style,
        ]}
      >
        {canvasNode}
      </View>
    );
  }

  return (
    <View pointerEvents="none" style={[styles.inlineWrap, style]}>
      {canvasNode}
    </View>
  );
};

const styles = StyleSheet.create({
  thumbnailBadge: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(6, 9, 15, 0.56)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  inlineWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
});

export default SkiaMicroVisualizer;
