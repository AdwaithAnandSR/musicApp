import { useEffect } from "react";
import {
  BlurMask,
  Circle,
  Group,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Shadow,
  SweepGradient,
} from "@shopify/react-native-skia";
import {
  Easing,
  type SharedValue,
  cancelAnimation,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

export interface BackdropLayout {
  cx: number;
  cy: number;
  minDim: number;
}

// Smooth 4-fold symmetric Gemini sparkle on a 96x96 box (24x24 viewBox x4)
// with G1-continuous cubic curves, fuller waist, and gently softened tips.
const GEMINI_SPARKLE_PATH =
  "M 47.0 5.4 C 47.4 3.4 48.6 3.4 49.0 5.4 C 53.2 26.4 69.6 42.8 90.6 47.0 C 92.6 47.4 92.6 48.6 90.6 49.0 C 69.6 53.2 53.2 69.6 49.0 90.6 C 48.6 92.6 47.4 92.6 47.0 90.6 C 42.8 69.6 26.4 53.2 5.4 49.0 C 3.4 48.6 3.4 47.4 5.4 47.0 C 26.4 42.8 42.8 26.4 47.0 5.4 Z";

interface GeminiSparkleProps {
  layoutSV: SharedValue<BackdropLayout>;
  rotationSV: SharedValue<number>;
  stageEnergySV: SharedValue<number>;
}

/** Smooth 3D liquid-glass Gemini sparkle driven purely on the UI thread via Skia + Reanimated. */
export function GeminiSparkle({
  layoutSV,
  rotationSV,
  stageEnergySV,
}: GeminiSparkleProps) {
  const breathSV = useSharedValue(0);
  const swaySV = useSharedValue(0);
  const shimmerSV = useSharedValue(0);

  useEffect(() => {
    breathSV.set(
      withRepeat(
        withTiming(1, {
          duration: 2400,
          easing: Easing.inOut(Easing.sin),
        }),
        -1,
        true,
      ),
    );
    swaySV.set(
      withRepeat(
        withTiming(1, {
          duration: 3200,
          easing: Easing.inOut(Easing.sin),
        }),
        -1,
        true,
      ),
    );
    shimmerSV.set(
      withRepeat(
        withTiming(1, {
          duration: 2800,
          easing: Easing.inOut(Easing.sin),
        }),
        -1,
        true,
      ),
    );

    return () => {
      cancelAnimation(breathSV);
      cancelAnimation(swaySV);
      cancelAnimation(shimmerSV);
    };
  }, [breathSV, swaySV, shimmerSV]);

  const sparkleTransform = useDerivedValue(() => {
    "worklet";
    const b = breathSV.get();
    const sway = swaySV.get();
    const energy = stageEnergySV.get();
    const { cx, cy } = layoutSV.get();

    const s = (0.96 + b * 0.09) * (1 + energy * 0.05);
    const maxSwayRad = (6 * Math.PI) / 180;
    const angle = -maxSwayRad + sway * (maxSwayRad * 2);
    const floatY = -3 + b * 6;

    return [
      { translateX: cx },
      { translateY: cy + floatY },
      { rotate: angle },
      { scale: s },
      { translateX: -48 },
      { translateY: -48 },
    ];
  });

  const sparkleGradientTransform = useDerivedValue(() => {
    "worklet";
    const rot = rotationSV.get();
    return [
      { translateX: 48 },
      { translateY: 48 },
      { rotate: rot },
      { translateX: -48 },
      { translateY: -48 },
    ];
  });

  const shimmerTransform = useDerivedValue(() => {
    "worklet";
    const progress = shimmerSV.get();
    const offset = -90 + progress * 220;
    return [
      { translateX: offset },
      { translateY: 48 },
      { rotate: Math.PI / 5 },
      { translateY: -48 },
    ];
  });

  return (
    <Group transform={sparkleTransform}>
      {/* Soft colored outer bloom */}
      <Path path={GEMINI_SPARKLE_PATH} opacity={0.78}>
        <SweepGradient
          c={{ x: 48, y: 48 }}
          colors={[
            "#38BDF8",
            "#4285F4",
            "#8B5CF6",
            "#A855F7",
            "#38BDF8",
          ]}
          transform={sparkleGradientTransform}
        />
        <BlurMask blur={16} style="normal" />
      </Path>

      {/* Base smooth liquid-glass gradient fill + bottom-right molded inner depth shadow */}
      <Path path={GEMINI_SPARKLE_PATH}>
        <LinearGradient
          start={{ x: 8, y: 8 }}
          end={{ x: 88, y: 88 }}
          colors={[
            "#E0F2FE",
            "#38BDF8",
            "#4285F4",
            "#8B5CF6",
            "#A855F7",
          ]}
          positions={[0, 0.24, 0.52, 0.78, 1]}
          transform={sparkleGradientTransform}
        />
        <Shadow
          dx={-4}
          dy={-4}
          blur={10}
          color="rgba(30, 27, 75, 0.68)"
          inner
        />
      </Path>

      {/* Clipped 3D top-left inflated highlight + silky shimmer sweep */}
      <Group clip={GEMINI_SPARKLE_PATH}>
        <Circle cx={34} cy={34} r={36}>
          <RadialGradient
            c={{ x: 34, y: 34 }}
            r={36}
            colors={[
              "rgba(255, 255, 255, 0.82)",
              "rgba(224, 242, 254, 0.36)",
              "rgba(56, 189, 248, 0)",
            ]}
            positions={[0, 0.45, 1]}
          />
          <BlurMask blur={10} style="normal" />
        </Circle>

        <Group transform={shimmerTransform}>
          <Rect x={0} y={-20} width={52} height={136}>
            <LinearGradient
              start={{ x: 0, y: 0 }}
              end={{ x: 52, y: 0 }}
              colors={[
                "rgba(255, 255, 255, 0)",
                "rgba(255, 255, 255, 0.14)",
                "rgba(255, 255, 255, 0.52)",
                "rgba(224, 242, 254, 0.14)",
                "rgba(255, 255, 255, 0)",
              ]}
              positions={[0, 0.25, 0.5, 0.75, 1]}
            />
          </Rect>
        </Group>
      </Group>

      {/* Smooth glass rim catchlight */}
      <Path
        path={GEMINI_SPARKLE_PATH}
        style="stroke"
        strokeWidth={1.15}
        strokeJoin="round"
      >
        <LinearGradient
          start={{ x: 8, y: 8 }}
          end={{ x: 88, y: 88 }}
          colors={[
            "rgba(255, 255, 255, 0.9)",
            "rgba(186, 230, 253, 0.55)",
            "rgba(167, 139, 250, 0.22)",
            "rgba(99, 102, 241, 0.08)",
          ]}
        />
      </Path>
    </Group>
  );
}
