import React, { useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  BlurMask,
  Canvas,
  Circle,
  Fill,
  Group,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Shadow,
  SweepGradient,
} from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { router, useLocalSearchParams, useRootNavigationState } from "expo-router";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import checkIsAuth from "@controllers/auth/checkIsAuth";
import { getToken } from "@services/storage.js";
import { useAppStatus } from "@store/appState.store.js";
import { ensureBackgroundAudioMode } from "@store/player";
import {
  type ParsedVoiceCommand,
  type VoiceExecutionStage,
  type VoiceIntentType,
  executeVoiceCommand,
  parseVoiceCommand,
} from "@utils/voiceCommandParser";

// Smooth 4-fold symmetric Gemini sparkle on a 96x96 box (24x24 viewBox x4)
// with G1-continuous cubic curves, fuller waist, and gently softened tips.
const GEMINI_SPARKLE_PATH =
  "M 47.0 5.4 C 47.4 3.4 48.6 3.4 49.0 5.4 C 53.2 26.4 69.6 42.8 90.6 47.0 C 92.6 47.4 92.6 48.6 90.6 49.0 C 69.6 53.2 53.2 69.6 49.0 90.6 C 48.6 92.6 47.4 92.6 47.0 90.6 C 42.8 69.6 26.4 53.2 5.4 49.0 C 3.4 48.6 3.4 47.4 5.4 47.0 C 26.4 42.8 42.8 26.4 47.0 5.4 Z";

const INTENT_BADGE_LABELS: Record<VoiceIntentType, string> = {
  song: "Song Match",
  playlist: "Playlist",
  vibe: "Smart Vibe",
  random: "Shuffle Mix",
};

const STAGE_ENERGY: Record<VoiceExecutionStage, number> = {
  listening: 0.28,
  understanding: 0.55,
  searching: 0.85,
  starting: 1.2,
};

function firstParam(value: string | string[] | undefined): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return "";
}

function getStatusHeadline(
  stage: VoiceExecutionStage,
  intent: ParsedVoiceCommand,
): string {
  switch (stage) {
    case "listening":
      return "Listening...";
    case "understanding":
      return "Understanding request...";
    case "searching":
      if (intent.type === "random" || !intent.displayLabel) {
        return "Searching for music...";
      }
      return `Searching for ${intent.displayLabel}...`;
    case "starting":
      return "Starting playback...";
  }
}

export default function PlayVoiceScreen() {
  const { width, height } = useWindowDimensions();
  const rootNavState = useRootNavigationState();
  const isNavReady = Boolean(rootNavState?.key);

  const rawParams = useLocalSearchParams();
  const q = firstParam(rawParams.q);
  const focus = firstParam(rawParams.focus);
  const playlist = firstParam(rawParams.playlist);
  const artist = firstParam(rawParams.artist);
  const genre = firstParam(rawParams.genre);
  const title = firstParam(rawParams.title);

  const commandKey = JSON.stringify([q, focus, playlist, artist, genre, title]);
  const parsedPreview = parseVoiceCommand({
    q,
    focus,
    playlist,
    artist,
    genre,
    title,
  });

  const [isReady, setIsReady] = useState(false);
  const [stage, setStage] = useState<VoiceExecutionStage>("listening");
  const [activeIntent, setActiveIntent] =
    useState<ParsedVoiceCommand>(parsedPreview);

  const handledKeyRef = useRef<string | null>(null);
  const didNavigateRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  // ── UI-thread Reanimated SharedValues driving Skia ──────────────
  const driftSV = useSharedValue(0);
  const rotationSV = useSharedValue(0);
  const pulseSV = useSharedValue(0);
  const breathSV = useSharedValue(0);
  const swaySV = useSharedValue(0);
  const shimmerSV = useSharedValue(0);
  const stageEnergySV = useSharedValue(STAGE_ENERGY.listening);

  useEffect(() => {
    driftSV.set(
      withRepeat(
        withTiming(Math.PI * 2, {
          duration: 9000,
          easing: Easing.linear,
        }),
        -1,
        false,
      ),
    );
    rotationSV.set(
      withRepeat(
        withTiming(Math.PI * 2, {
          duration: 6400,
          easing: Easing.linear,
        }),
        -1,
        false,
      ),
    );
    pulseSV.set(
      withRepeat(
        withTiming(1, {
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
        }),
        -1,
        true,
      ),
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
      cancelAnimation(driftSV);
      cancelAnimation(rotationSV);
      cancelAnimation(pulseSV);
      cancelAnimation(breathSV);
      cancelAnimation(swaySV);
      cancelAnimation(shimmerSV);
      cancelAnimation(stageEnergySV);
    };
  }, [
    driftSV,
    rotationSV,
    pulseSV,
    breathSV,
    swaySV,
    shimmerSV,
    stageEnergySV,
  ]);

  useEffect(() => {
    stageEnergySV.set(
      withTiming(STAGE_ENERGY[stage], {
        duration: 480,
        easing: Easing.out(Easing.cubic),
      }),
    );
  }, [stage, stageEnergySV]);

  const cx = width / 2;
  const cy = height * 0.39;
  const minDim = Math.min(width, height);

  const layoutSV = useSharedValue({ cx, cy, minDim });

  useEffect(() => {
    layoutSV.set({ cx, cy, minDim });
  }, [cx, cy, minDim, layoutSV]);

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
    const p = pulseSV.get();
    const energy = stageEnergySV.get();
    const { minDim: dim } = layoutSV.get();
    return dim * (0.44 + p * 0.08 + energy * 0.08);
  });

  const orb2Radius = useDerivedValue(() => {
    "worklet";
    const p = pulseSV.get();
    const energy = stageEnergySV.get();
    const { minDim: dim } = layoutSV.get();
    return dim * (0.4 + (1 - p) * 0.08 + energy * 0.07);
  });

  const orb3Radius = useDerivedValue(() => {
    "worklet";
    const p = pulseSV.get();
    const energy = stageEnergySV.get();
    const { minDim: dim } = layoutSV.get();
    return dim * (0.36 + p * 0.07 + energy * 0.06);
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
    const s = 0.94 + p * 0.1 + energy * 0.08;
    return [
      { translateX: centerX },
      { translateY: centerY },
      { rotate: rot },
      { scale: s },
      { translateX: -centerX },
      { translateY: -centerY },
    ];
  });

  const sparkleTransform = useDerivedValue(() => {
    "worklet";
    const b = breathSV.get();
    const sway = swaySV.get();
    const energy = stageEnergySV.get();
    const { cx: centerX, cy: centerY } = layoutSV.get();

    const s = (0.96 + b * 0.09) * (1 + energy * 0.05);
    const maxSwayRad = (6 * Math.PI) / 180;
    const angle = -maxSwayRad + sway * (maxSwayRad * 2);
    const floatY = -3 + b * 6;

    return [
      { translateX: centerX },
      { translateY: centerY + floatY },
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

  const innerRingRadius = useDerivedValue(() => {
    "worklet";
    const p = pulseSV.get();
    const energy = stageEnergySV.get();
    return 44 + p * 14 + energy * 10;
  });

  const textPulseStyle = useAnimatedStyle(() => {
    "worklet";
    return {
      opacity: 0.84 + pulseSV.get() * 0.16,
      transform: [{ scale: 0.985 + pulseSV.get() * 0.015 }],
    };
  });

  // ── Step 1: Wait for navigation mount, audio mode, and auth hydration ──
  useEffect(() => {
    if (!isNavReady) return;

    let active = true;

    const prepareAppReadiness = async () => {
      try {
        await ensureBackgroundAudioMode();

        const token = getToken();
        const currentVerified = Boolean(useAppStatus.getState().user?.isVerified);

        if (!currentVerified && token) {
          await checkIsAuth();
        }

        if (!active) return;

        const finalVerified = Boolean(useAppStatus.getState().user?.isVerified);
        if (!finalVerified) {
          didNavigateRef.current = true;
          router.replace("/");
          return;
        }

        setIsReady(true);
      } catch (err) {
        console.warn("Voice screen readiness check failed:", err);
        if (active && !didNavigateRef.current) {
          const verified = Boolean(useAppStatus.getState().user?.isVerified);
          if (!verified) {
            didNavigateRef.current = true;
            router.replace("/");
          } else {
            setIsReady(true);
          }
        }
      }
    };

    void prepareAppReadiness();

    return () => {
      active = false;
    };
  }, [isNavReady]);

  // ── Step 2: Execute voice command once ready (guarded by useRef + AbortController) ──
  useEffect(() => {
    if (!isReady || didNavigateRef.current) return;
    if (handledKeyRef.current === commandKey) return;

    handledKeyRef.current = commandKey;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const paramsPayload = { q, focus, playlist, artist, genre, title };
    setActiveIntent(parseVoiceCommand(paramsPayload));
    setStage("listening");

    let finishTimeout: ReturnType<typeof setTimeout> | null = null;

    const run = async () => {
      const result = await executeVoiceCommand({
        params: paramsPayload,
        signal: controller.signal,
        onStageChange: (nextStage, nextIntent) => {
          if (controller.signal.aborted) return;
          setActiveIntent(nextIntent);
          setStage(nextStage);
        },
      });

      if (controller.signal.aborted || didNavigateRef.current) return;

      if (result.ok) {
        setStage("starting");
        finishTimeout = setTimeout(() => {
          if (controller.signal.aborted || didNavigateRef.current) return;
          didNavigateRef.current = true;
          router.replace("/secure/Home");
        }, 120);
        return;
      }

      if (result.reason === "aborted") {
        return;
      }

      didNavigateRef.current = true;
      router.replace({
        pathname: "/secure/search/Search",
        params: {
          q: result.fallbackQuery,
          voiceFallback: "1",
        },
      });
    };

    void run();

    return () => {
      if (finishTimeout) clearTimeout(finishTimeout);
      controller.abort();
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (!didNavigateRef.current) {
        handledKeyRef.current = null;
      }
    };
  }, [isReady, commandKey, q, focus, playlist, artist, genre, title]);

  const handleCancel = () => {
    abortControllerRef.current?.abort();
    if (didNavigateRef.current) return;
    didNavigateRef.current = true;
    const verified = Boolean(useAppStatus.getState().user?.isVerified);
    router.replace(verified ? "/secure/Home" : "/");
  };

  const headline = getStatusHeadline(stage, activeIntent);
  const badgeLabel = INTENT_BADGE_LABELS[activeIntent.type];

  return (
    <View style={styles.root}>
      {/* GPU-accelerated Gemini-inspired Skia gradient mesh */}
      <Canvas style={StyleSheet.absoluteFill}>
        <Fill color="#050711" />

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

        {/* Inner Core Glow */}
        <Circle c={centerSV} r={innerRingRadius} opacity={0.9}>
          <RadialGradient
            c={centerSV}
            r={innerRingRadius}
            colors={[
              "rgba(255, 255, 255, 0.42)",
              "rgba(96, 165, 250, 0.22)",
              "rgba(99, 102, 241, 0)",
            ]}
            positions={[0, 0.48, 1]}
          />
        </Circle>

        {/* 3D Liquid-Glass Gemini Sparkle */}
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
      </Canvas>

      {/* Foreground Status Overlay */}
      <SafeAreaView style={styles.overlay}>
        <View style={styles.topRow}>
          <View style={styles.geminiBadge}>
            <Ionicons name="sparkles" size={13} color="#7dd3fc" />
            <Text style={styles.geminiBadgeText}>{badgeLabel}</Text>
          </View>
        </View>

        <View style={styles.bottomCluster}>
          <View style={styles.statusBlock}>
            <Animated.Text style={[styles.statusHeadline, textPulseStyle]}>
              {headline}
            </Animated.Text>

            {activeIntent.rawQuery ? (
              <Text numberOfLines={2} style={styles.querySubtitle}>
                &ldquo;{activeIntent.rawQuery}&rdquo;
              </Text>
            ) : (
              <Text style={styles.querySubtitle}>
                Preparing your personalized queue
              </Text>
            )}
          </View>

          <TouchableOpacity
            onPress={handleCancel}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Cancel voice request"
            style={styles.cancelBtn}
          >
            <Ionicons name="close" size={16} color="#cbd5e1" />
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#050711",
  },
  overlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  topRow: {
    width: "100%",
    alignItems: "center",
    marginTop: 12,
  },
  geminiBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: "rgba(15, 23, 42, 0.65)",
    borderWidth: 1,
    borderColor: "rgba(125, 211, 252, 0.28)",
  },
  geminiBadgeText: {
    color: "#e0f2fe",
    fontSize: 12.5,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  bottomCluster: {
    width: "100%",
    alignItems: "center",
    gap: 26,
    marginBottom: 8,
  },
  statusBlock: {
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 10,
  },
  statusHeadline: {
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "800",
    textAlign: "center",
    letterSpacing: -0.3,
  },
  querySubtitle: {
    color: "rgba(203, 213, 225, 0.85)",
    fontSize: 14.5,
    fontWeight: "500",
    textAlign: "center",
    lineHeight: 20,
  },
  cancelBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 22,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.25)",
    marginBottom: 12,
  },
  cancelText: {
    color: "#e2e8f0",
    fontSize: 14,
    fontWeight: "600",
  },
});
