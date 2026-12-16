import { useEffect } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import {
  BlurMask,
  Canvas,
  Circle,
  Fill,
  Group,
  RadialGradient,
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

import { useVoiceUiState } from "@hooks/useVoiceCommandRunner";
import { type BackdropLayout, GeminiSparkle } from "./GeminiSparkle";

interface GeminiVoiceBackdropProps {
  pulseSV: SharedValue<number>;
  stageEnergySV: SharedValue<number>;
  exitSV: SharedValue<number>;
}

/** Full-screen dark Gemini radial mesh, sweep halo, ripple pulse, soft inner glow, and 3D sparkle canvas. */
export function GeminiVoiceBackdrop({
  pulseSV,
  stageEnergySV,
  exitSV,
}: GeminiVoiceBackdropProps) {
  const { width, height } = useWindowDimensions();

  const cx = width / 2;
  const cy = height * 0.39;
  const minDim = Math.min(width, height);

  const layoutSV = useSharedValue<BackdropLayout>({ cx, cy, minDim });
  const driftSV = useSharedValue(0);
  const rotationSV = useSharedValue(0);
  const orbBreathSV = useSharedValue(0);
  const rippleProgressSV = useSharedValue(1);
  const ripplePeakAlphaSV = useSharedValue(0);

  useEffect(() => {
    layoutSV.set({ cx, cy, minDim });
  }, [cx, cy, minDim, layoutSV]);

  useEffect(() => {
    driftSV.set(
      withRepeat(
        withTiming(Math.PI * 2, {
          duration: 10500,
          easing: Easing.linear,
        }),
        -1,
        false,
      ),
    );
    rotationSV.set(
      withRepeat(
        withTiming(Math.PI * 2, {
          duration: 7200,
          easing: Easing.linear,
        }),
        -1,
        false,
      ),
    );
    orbBreathSV.set(
      withRepeat(
        withTiming(1, {
          duration: 3100,
          easing: Easing.inOut(Easing.sin),
        }),
        -1,
        true,
      ),
    );

    return () => {
      cancelAnimation(driftSV);
      cancelAnimation(rotationSV);
      cancelAnimation(orbBreathSV);
      cancelAnimation(rippleProgressSV);
    };
  }, [driftSV, rotationSV, orbBreathSV, rippleProgressSV]);

  useEffect(() => {
    return useVoiceUiState.subscribe((state, prevState) => {
      if (state.stage === prevState.stage || state.stage === "listening") {
        return;
      }

      const isStarting = state.stage === "starting";
      ripplePeakAlphaSV.set(isStarting ? 0.72 : 0.28);
      rippleProgressSV.set(0);
      rippleProgressSV.set(
        withTiming(1, {
          duration: isStarting ? 620 : 520,
          easing: Easing.out(Easing.cubic),
        }),
      );
    });
  }, [rippleProgressSV, ripplePeakAlphaSV]);

  const contentOpacity = useDerivedValue(() => {
    "worklet";
    return exitSV.get();
  });

  const centerSV = useDerivedValue(() => {
    "worklet";
    const layout = layoutSV.get();
    return { x: layout.cx, y: layout.cy };
  });

  const orb1Center = useDerivedValue(() => {
    "worklet";
    const t = driftSV.get();
    const energy = stageEnergySV.get();
    const { cx: centerX, cy: centerY, minDim: dim } = layoutSV.get();
    return {
      x: centerX + Math.cos(t) * dim * (0.18 + energy * 0.06),
      y: centerY + Math.sin(t * 1.3) * dim * 0.16 - dim * 0.12,
    };
  });

  const orb2Center = useDerivedValue(() => {
    "worklet";
    const t = driftSV.get();
    const energy = stageEnergySV.get();
    const { cx: centerX, cy: centerY, minDim: dim } = layoutSV.get();
    return {
      x: centerX + Math.sin(t + 2.1) * dim * (0.22 + energy * 0.05),
      y: centerY + Math.cos(t * 0.9 + 1.1) * dim * 0.18 + dim * 0.06,
    };
  });

  const orb3Center = useDerivedValue(() => {
    "worklet";
    const t = driftSV.get();
    const energy = stageEnergySV.get();
    const { cx: centerX, cy: centerY, minDim: dim } = layoutSV.get();
    return {
      x: centerX + Math.cos(t * 0.8 + 4.0) * dim * 0.19,
      y: centerY + Math.sin(t + 3.4) * dim * (0.15 + energy * 0.05) + dim * 0.16,
    };
  });

  const orb1Radius = useDerivedValue(() => {
    "worklet";
    const b = orbBreathSV.get();
    const energy = stageEnergySV.get();
    const { minDim: dim } = layoutSV.get();
    return dim * (0.44 + b * 0.08 + energy * 0.08);
  });

  const orb2Radius = useDerivedValue(() => {
    "worklet";
    const b = orbBreathSV.get();
    const energy = stageEnergySV.get();
    const { minDim: dim } = layoutSV.get();
    return dim * (0.4 + (1 - b) * 0.08 + energy * 0.07);
  });

  const orb3Radius = useDerivedValue(() => {
    "worklet";
    const b = orbBreathSV.get();
    const energy = stageEnergySV.get();
    const { minDim: dim } = layoutSV.get();
    return dim * (0.36 + b * 0.07 + energy * 0.06);
  });

  const haloRadius = useDerivedValue(() => {
    "worklet";
    const p = pulseSV.get();
    const energy = stageEnergySV.get();
    const { minDim: dim } = layoutSV.get();
    return dim * (0.24 + p * 0.045 + energy * 0.055);
  });

  const haloTransform = useDerivedValue(() => {
    "worklet";
    const rot = rotationSV.get();
    const p = pulseSV.get();
    const energy = stageEnergySV.get();
    const { cx: centerX, cy: centerY } = layoutSV.get();
    const s = 0.94 + p * 0.08 + energy * 0.08;
    return [
      { translateX: centerX },
      { translateY: centerY },
      { rotate: rot },
      { scale: s },
      { translateX: -centerX },
      { translateY: -centerY },
    ];
  });

  const innerRingRadius = useDerivedValue(() => {
    "worklet";
    const p = pulseSV.get();
    const energy = stageEnergySV.get();
    return 52 + p * 14 + energy * 12;
  });

  const rippleRadius = useDerivedValue(() => {
    "worklet";
    const progress = rippleProgressSV.get();
    const { minDim: dim } = layoutSV.get();
    return dim * (0.12 + progress * 0.42);
  });

  const rippleOpacity = useDerivedValue(() => {
    "worklet";
    const progress = rippleProgressSV.get();
    const peak = ripplePeakAlphaSV.get();
    const remaining = 1 - progress;
    return peak * remaining * remaining;
  });

  return (
    <Canvas style={StyleSheet.absoluteFill}>
      <Fill color="#050711" />

      <Group opacity={contentOpacity}>
        {/* Flowing Multi-Orb Radial Mesh */}
        <Group>
          <Circle c={orb1Center} r={orb1Radius} opacity={0.55}>
            <RadialGradient
              c={orb1Center}
              r={orb1Radius}
              colors={["#38BDF8", "#2563EB", "rgba(37, 99, 235, 0)"]}
              positions={[0, 0.45, 1]}
            />
            <BlurMask blur={62} style="normal" />
          </Circle>

          <Circle c={orb2Center} r={orb2Radius} opacity={0.52}>
            <RadialGradient
              c={orb2Center}
              r={orb2Radius}
              colors={["#A855F7", "#4F46E5", "rgba(79, 70, 229, 0)"]}
              positions={[0, 0.48, 1]}
            />
            <BlurMask blur={68} style="normal" />
          </Circle>

          <Circle c={orb3Center} r={orb3Radius} opacity={0.46}>
            <RadialGradient
              c={orb3Center}
              r={orb3Radius}
              colors={["#22D3EE", "#6366F1", "rgba(99, 102, 241, 0)"]}
              positions={[0, 0.5, 1]}
            />
            <BlurMask blur={64} style="normal" />
          </Circle>
        </Group>

        {/* Rotating Gemini Sweep Halo */}
        <Group transform={haloTransform}>
          <Circle c={centerSV} r={haloRadius} opacity={0.72}>
            <SweepGradient
              c={centerSV}
              colors={[
                "#3B82F6",
                "#22D3EE",
                "#A855F7",
                "#6366F1",
                "#3B82F6",
              ]}
            />
            <BlurMask blur={42} style="normal" />
          </Circle>
        </Group>

        {/* Soft Inner Core Light Bed */}
        <Circle c={centerSV} r={innerRingRadius} opacity={0.88}>
          <RadialGradient
            c={centerSV}
            r={innerRingRadius}
            colors={[
              "rgba(255, 255, 255, 0.34)",
              "rgba(96, 165, 250, 0.16)",
              "rgba(99, 102, 241, 0)",
            ]}
            positions={[0, 0.48, 1]}
          />
          <BlurMask blur={24} style="normal" />
        </Circle>

        {/* Stage Transition Expand Ripple */}
        <Circle
          c={centerSV}
          r={rippleRadius}
          opacity={rippleOpacity}
          style="stroke"
          strokeWidth={2}
          color="#7DD3FC"
        >
          <BlurMask blur={6} style="normal" />
        </Circle>

        {/* 3D Liquid-Glass Gemini Sparkle */}
        <GeminiSparkle
          layoutSV={layoutSV}
          rotationSV={rotationSV}
          stageEnergySV={stageEnergySV}
        />
      </Group>
    </Canvas>
  );
}
