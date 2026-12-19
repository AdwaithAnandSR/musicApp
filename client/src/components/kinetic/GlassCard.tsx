import React from "react";
import type { ComponentRef, RefObject } from "react";
import { Platform, StyleSheet, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import {
  GestureDetector,
  useExclusiveGestures,
  useLongPressGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useOptionalTheme } from "@context/ThemeContext";

export type GlassElevation = "subtle" | "medium" | "floating";

export interface GlassCardLongPressEvent {
  x: number;
  y: number;
  absoluteX: number;
  absoluteY: number;
}

export interface GlassCardProps {
  children: React.ReactNode;
  elevation?: GlassElevation;
  borderRadius?: number;
  /** Highlights the card rim & soft glow with the active seasonal accent. */
  active?: boolean;
  /** Optional color override for the active glow/border accent. */
  accentColor?: string;
  /** Optional ref to a `BlurTargetView` for native Android/iOS backdrop blur. */
  blurTarget?: RefObject<ComponentRef<typeof View> | null>;
  /** Override blur intensity (0-100); defaults to seasonal `skia.blurAmount`. */
  blurIntensity?: number;
  /** Enable spring-animated tap/long-press gesture handling. */
  interactive?: boolean;
  /** Press scale target while held (default varies subtly by elevation). */
  pressedScale?: number;
  onPress?: () => void;
  onLongPress?: (event: GlassCardLongPressEvent) => void;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  accessibilityRole?: "button" | "none";
  accessibilityLabel?: string;
}

const ELEVATION_SHADOW: Record<GlassElevation, ViewStyle> = {
  subtle: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 4,
  },
  medium: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.36,
    shadowRadius: 16,
    elevation: 8,
  },
  floating: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.48,
    shadowRadius: 24,
    elevation: 16,
  },
};

export const GlassCard: React.FC<GlassCardProps> = ({
  children,
  elevation = "subtle",
  borderRadius = 20,
  active = false,
  accentColor,
  blurTarget,
  blurIntensity,
  interactive = true,
  pressedScale,
  onPress,
  onLongPress,
  style,
  contentStyle,
  accessibilityRole,
  accessibilityLabel,
}) => {
  const theme = useOptionalTheme();
  const pressProgress = useSharedValue<number>(0);

  const springConfig = theme?.springConfig ?? {
    damping: 15,
    stiffness: 110,
    mass: 0.8,
  };
  const surfaceColor = theme?.colors.surface ?? "rgba(20, 26, 38, 0.7)";
  const accent = accentColor ?? theme?.colors.accent ?? "#00E5FF";
  const accentGlow = theme?.colors.accentGlow ?? "rgba(0, 229, 255, 0.25)";

  const targetScale =
    pressedScale ??
    (elevation === "floating" ? 0.985 : elevation === "medium" ? 0.97 : 0.975);

  const resolvedBlur =
    blurIntensity !== undefined
      ? Math.max(1, Math.min(100, blurIntensity))
      : Math.max(
          16,
          Math.min(72, Math.round((theme?.skia.blurAmount ?? 24) * 1.4)),
        );

  const useNativeBlur =
    Platform.OS === "ios"
      ? blurTarget !== undefined || elevation === "floating"
      : blurTarget !== undefined;

  const hasTap = interactive && typeof onPress === "function";
  const hasLongPress = interactive && typeof onLongPress === "function";
  const hasAnyGesture = hasTap || hasLongPress;

  const releaseSpring = () => {
    "worklet";
    pressProgress.set(
      withSpring(0, {
        damping: Math.max(12, springConfig.damping),
        stiffness: Math.max(180, springConfig.stiffness * 1.8),
        mass: springConfig.mass,
      }),
    );
  };

  const tapGesture = useTapGesture({
    enabled: hasTap,
    maxDistance: 10,
    onBegin: () => {
      "worklet";
      pressProgress.set(
        withSpring(1, {
          damping: 18,
          stiffness: 340,
          mass: 0.65,
        }),
      );
    },
    onDeactivate: (event) => {
      "worklet";
      releaseSpring();
      if (!event.canceled && onPress) {
        scheduleOnRN(onPress);
      }
    },
    onFinalize: () => {
      "worklet";
      releaseSpring();
    },
  });

  const longPressGesture = useLongPressGesture({
    enabled: hasLongPress,
    minDuration: 420,
    maxDistance: 14,
    onBegin: () => {
      "worklet";
      pressProgress.set(
        withSpring(1, {
          damping: 18,
          stiffness: 320,
          mass: 0.7,
        }),
      );
    },
    onActivate: (event) => {
      "worklet";
      if (onLongPress) {
        scheduleOnRN(onLongPress, {
          x: event.x,
          y: event.y,
          absoluteX: event.absoluteX,
          absoluteY: event.absoluteY,
        });
      }
      releaseSpring();
    },
    onFinalize: () => {
      "worklet";
      releaseSpring();
    },
  });

  const composedGesture = useExclusiveGestures(longPressGesture, tapGesture);

  const animatedCardStyle = useAnimatedStyle(() => {
    "worklet";
    const p = pressProgress.get();
    return {
      transform: [{ scale: interpolate(p, [0, 1], [1, targetScale]) }],
    };
  });

  const specularStyle = useAnimatedStyle(() => {
    "worklet";
    const p = pressProgress.get();
    return {
      opacity: interpolate(p, [0, 1], [active ? 0.24 : 0.12, 0.32]),
    };
  });

  const borderColor = active ? accent : "rgba(255, 255, 255, 0.14)";
  const topBorderColor = active ? accent : "rgba(255, 255, 255, 0.28)";

  const cardSurface = (
    <Animated.View
      collapsable={false}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.shadowOuter,
        ELEVATION_SHADOW[elevation],
        {
          borderRadius,
          shadowColor: active ? accent : "#000000",
          shadowOpacity: active
            ? 0.42
            : ELEVATION_SHADOW[elevation].shadowOpacity,
        },
        style,
        animatedCardStyle,
      ]}
    >
      <View
        style={[
          styles.clipShell,
          {
            borderRadius,
            backgroundColor: useNativeBlur ? "rgba(12, 16, 24, 0.38)" : surfaceColor,
            borderColor,
            borderTopColor: topBorderColor,
          },
        ]}
      >
        {useNativeBlur && (
          <BlurView
            blurTarget={blurTarget}
            blurMethod={
              Platform.OS === "android" ? "dimezisBlurViewSdk31Plus" : undefined
            }
            tint="dark"
            intensity={resolvedBlur}
            style={StyleSheet.absoluteFill}
          />
        )}

        <LinearGradient
          pointerEvents="none"
          colors={[
            active ? accentGlow : "rgba(255, 255, 255, 0.10)",
            "rgba(255, 255, 255, 0.02)",
            "rgba(0, 0, 0, 0.12)",
          ]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />

        <Animated.View
          pointerEvents="none"
          style={[
            styles.specularRim,
            { backgroundColor: active ? accent : "#FFFFFF" },
            specularStyle,
          ]}
        />

        <View style={[styles.content, contentStyle]}>{children}</View>
      </View>
    </Animated.View>
  );

  if (!hasAnyGesture) {
    return cardSurface;
  }

  return <GestureDetector gesture={composedGesture}>{cardSurface}</GestureDetector>;
};

const styles = StyleSheet.create({
  shadowOuter: {
    overflow: "visible",
  },
  clipShell: {
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth * 1.4,
  },
  specularRim: {
    position: "absolute",
    top: 0,
    left: 16,
    right: 16,
    height: StyleSheet.hairlineWidth * 1.5,
  },
  content: {
    position: "relative",
  },
});

export default GlassCard;
