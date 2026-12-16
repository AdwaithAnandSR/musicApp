import { useEffect } from "react";
import {
  BlurMask,
  Circle,
  Group,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  SweepGradient,
} from "@shopify/react-native-skia";
import {
  Easing,
  type SharedValue,
  cancelAnimation,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { useVoiceUiState } from "@hooks/useVoiceCommandRunner";
import type { VoiceExecutionStage } from "@utils/voiceCommandParser";

export interface BackdropLayout {
  cx: number;
  cy: number;
  minDim: number;
}

// Smooth 4-fold symmetric Gemini sparkle on a 96x96 box (24x24 viewBox x4)
// with G1-continuous cubic curves, fuller waist, and gently softened tips.
const GEMINI_SPARKLE_PATH =
  "M 47.0 5.4 C 47.4 3.4 48.6 3.4 49.0 5.4 C 53.2 26.4 69.6 42.8 90.6 47.0 C 92.6 47.4 92.6 48.6 90.6 49.0 C 69.6 53.2 53.2 69.6 49.0 90.6 C 48.6 92.6 47.4 92.6 47.0 90.6 C 42.8 69.6 26.4 53.2 5.4 49.0 C 3.4 48.6 3.4 47.4 5.4 47.0 C 26.4 42.8 42.8 26.4 47.0 5.4 Z";

const QUARTER_TURN = Math.PI / 2;
const FULL_TURN = Math.PI * 2;
const GEMINI_TURN_EASING = Easing.bezier(0.22, 1, 0.36, 1);

interface GeminiSparkleProps {
  layoutSV: SharedValue<BackdropLayout>;
  rotationSV: SharedValue<number>;
  stageEnergySV: SharedValue<number>;
}

/** Smooth 3D liquid-glass Gemini sparkle with stage-driven choreography and locked top-left key lighting. */
export function GeminiSparkle({
  layoutSV,
  rotationSV,
  stageEnergySV,
}: GeminiSparkleProps) {
  const enterSV = useSharedValue(0);
  const breathSV = useSharedValue(0);
  const shimmerSV = useSharedValue(0);
  const twistSV = useSharedValue(0);
  const climaxSV = useSharedValue(1);

  useEffect(() => {
    enterSV.set(
      withTiming(1, {
        duration: 320,
        easing: Easing.out(Easing.cubic),
      }),
    );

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

    // One-way diagonal specular sweep followed by an off-screen pause (no windshield-wiper reverse)
    shimmerSV.set(
      withRepeat(
        withSequence(
          withTiming(1, {
            duration: 1150,
            easing: Easing.inOut(Easing.cubic),
          }),
          withDelay(1850, withTiming(0, { duration: 0 })),
        ),
        -1,
        false,
      ),
    );

    return () => {
      cancelAnimation(enterSV);
      cancelAnimation(breathSV);
      cancelAnimation(shimmerSV);
      cancelAnimation(twistSV);
      cancelAnimation(climaxSV);
    };
  }, [enterSV, breathSV, shimmerSV, twistSV, climaxSV]);

  useEffect(() => {
    const runStageChoreography = (stage: VoiceExecutionStage) => {
      if (stage === "listening") {
        climaxSV.set(
          withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) }),
        );
        const snapped =
          Math.round(twistSV.get() / QUARTER_TURN) * QUARTER_TURN;
        twistSV.set(
          withTiming(snapped, {
            duration: 380,
            easing: Easing.out(Easing.cubic),
          }),
        );
        return;
      }

      if (stage === "understanding") {
        const base = Math.round(twistSV.get() / QUARTER_TURN) * QUARTER_TURN;
        twistSV.set(
          withTiming(base + QUARTER_TURN, {
            duration: 620,
            easing: GEMINI_TURN_EASING,
          }),
        );
        return;
      }

      if (stage === "searching") {
        const base = Math.round(twistSV.get() / QUARTER_TURN) * QUARTER_TURN;
        twistSV.set(
          withRepeat(
            withSequence(
              withTiming(base + QUARTER_TURN, {
                duration: 620,
                easing: GEMINI_TURN_EASING,
              }),
              withDelay(
                360,
                withTiming(base + QUARTER_TURN * 2, {
                  duration: 620,
                  easing: GEMINI_TURN_EASING,
                }),
              ),
              withDelay(
                360,
                withTiming(base + QUARTER_TURN * 3, {
                  duration: 620,
                  easing: GEMINI_TURN_EASING,
                }),
              ),
              withDelay(
                360,
                withTiming(base + FULL_TURN, {
                  duration: 620,
                  easing: GEMINI_TURN_EASING,
                }),
              ),
              withDelay(360, withTiming(base, { duration: 0 })),
            ),
            -1,
            false,
          ),
        );
        return;
      }

      if (stage === "starting") {
        const snapped =
          Math.round(twistSV.get() / QUARTER_TURN) * QUARTER_TURN;
        twistSV.set(
          withTiming(snapped, {
            duration: 280,
            easing: Easing.out(Easing.cubic),
          }),
        );
        climaxSV.set(
          withSequence(
            withTiming(0.88, {
              duration: 100,
              easing: Easing.out(Easing.quad),
            }),
            withSpring(1.13, { damping: 11, stiffness: 230 }),
            withTiming(1, {
              duration: 220,
              easing: Easing.out(Easing.cubic),
            }),
          ),
        );
      }
    };

    runStageChoreography(useVoiceUiState.getState().stage);

    return useVoiceUiState.subscribe((state, prevState) => {
      if (state.stage !== prevState.stage) {
        runStageChoreography(state.stage);
      }
    });
  }, [twistSV, climaxSV]);

  const sparkleOpacity = useDerivedValue(() => {
    "worklet";
    return enterSV.get();
  });

  const sparkleContainerTransform = useDerivedValue(() => {
    "worklet";
    const enter = enterSV.get();
    const b = breathSV.get();
    const climax = climaxSV.get();
    const energy = stageEnergySV.get();
    const { cx, cy } = layoutSV.get();

    const introScale = 0.74 + enter * 0.26;
    const breathScale = 0.975 + b * 0.055;
    const energyScale = 1 + (energy - 0.28) * 0.04;
    const s = introScale * breathScale * energyScale * climax;
    const floatY = (0.5 - b) * 5;

    return [
      { translateX: cx },
      { translateY: cy + floatY },
      { scale: s },
      { translateX: -48 },
      { translateY: -48 },
    ];
  });

  const twistTransform = useDerivedValue(() => {
    "worklet";
    const twist = twistSV.get();
    return [
      { translateX: 48 },
      { translateY: 48 },
      { rotate: twist },
      { translateX: -48 },
      { translateY: -48 },
    ];
  });

  // Counter-rotates twist so 3D key light stays anchored at top-left in screen space
  const keyLightTransform = useDerivedValue(() => {
    "worklet";
    const twist = twistSV.get();
    const b = breathSV.get();
    const ambientTilt = ((b - 0.5) * 16 * Math.PI) / 180;
    return [
      { translateX: 48 },
      { translateY: 48 },
      { rotate: -twist + ambientTilt },
      { translateX: -48 },
      { translateY: -48 },
    ];
  });

  const bloomGradientTransform = useDerivedValue(() => {
    "worklet";
    const rot = rotationSV.get();
    const twist = twistSV.get();
    return [
      { translateX: 48 },
      { translateY: 48 },
      { rotate: rot - twist },
      { translateX: -48 },
      { translateY: -48 },
    ];
  });

  const shimmerContainerTransform = useDerivedValue(() => {
    "worklet";
    const twist = twistSV.get();
    return [
      { translateX: 48 },
      { translateY: 48 },
      { rotate: -twist },
      { translateX: -48 },
      { translateY: -48 },
    ];
  });

  const shimmerTransform = useDerivedValue(() => {
    "worklet";
    const progress = shimmerSV.get();
    const offset = -48 + progress * 168;
    return [
      { translateX: offset },
      { translateY: 48 },
      { rotate: Math.PI / 5 },
      { translateX: -14 },
      { translateY: -48 },
    ];
  });

  return (
    <Group opacity={sparkleOpacity} transform={sparkleContainerTransform}>
      <Group transform={twistTransform}>
        {/* Soft colored outer bloom */}
        <Path path={GEMINI_SPARKLE_PATH} opacity={0.76}>
          <SweepGradient
            c={{ x: 48, y: 48 }}
            colors={[
              "#38BDF8",
              "#4285F4",
              "#8B5CF6",
              "#A855F7",
              "#38BDF8",
            ]}
            transform={bloomGradientTransform}
          />
          <BlurMask blur={16} style="normal" />
        </Path>

        {/* Base smooth liquid-glass gradient anchored to top-left light */}
        <Path path={GEMINI_SPARKLE_PATH}>
          <LinearGradient
            start={{ x: 8, y: 8 }}
            end={{ x: 88, y: 88 }}
            colors={[
              "#E0F2FE",
              "#38BDF8",
              "#4285F4",
              "#8B5CF6",
              "#7C3AED",
            ]}
            positions={[0, 0.24, 0.54, 0.8, 1]}
            transform={keyLightTransform}
          />
        </Path>

        {/* Clipped screen-locked 3D depth shading + top-left highlight + one-way sheen */}
        <Group clip={GEMINI_SPARKLE_PATH}>
          {/* Bottom-right molded depth shadow */}
          <Circle cx={64} cy={64} r={40} transform={keyLightTransform}>
            <RadialGradient
              c={{ x: 64, y: 64 }}
              r={40}
              colors={[
                "rgba(23, 21, 66, 0.58)",
                "rgba(49, 46, 129, 0.22)",
                "rgba(49, 46, 129, 0)",
              ]}
              positions={[0, 0.55, 1]}
            />
            <BlurMask blur={10} style="normal" />
          </Circle>

          {/* Top-left inflated liquid highlight */}
          <Circle cx={32} cy={32} r={34} transform={keyLightTransform}>
            <RadialGradient
              c={{ x: 32, y: 32 }}
              r={34}
              colors={[
                "rgba(255, 255, 255, 0.82)",
                "rgba(224, 242, 254, 0.34)",
                "rgba(56, 189, 248, 0)",
              ]}
              positions={[0, 0.45, 1]}
            />
            <BlurMask blur={10} style="normal" />
          </Circle>

          {/* One-way diagonal specular glint */}
          <Group transform={shimmerContainerTransform}>
            <Group transform={shimmerTransform}>
              <Rect x={0} y={-24} width={28} height={144}>
                <LinearGradient
                  start={{ x: 0, y: 0 }}
                  end={{ x: 28, y: 0 }}
                  colors={[
                    "rgba(255, 255, 255, 0)",
                    "rgba(255, 255, 255, 0.16)",
                    "rgba(255, 255, 255, 0.48)",
                    "rgba(224, 242, 254, 0.16)",
                    "rgba(255, 255, 255, 0)",
                  ]}
                  positions={[0, 0.24, 0.5, 0.76, 1]}
                />
              </Rect>
            </Group>
          </Group>
        </Group>

        {/* Smooth glass rim catchlight locked to top-left key light */}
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
              "rgba(186, 230, 253, 0.52)",
              "rgba(167, 139, 250, 0.2)",
              "rgba(99, 102, 241, 0.08)",
            ]}
            transform={keyLightTransform}
          />
        </Path>
      </Group>
    </Group>
  );
}
