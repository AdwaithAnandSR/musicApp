import React, { useEffect, useMemo, useState } from "react";
import {
  AppState,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import {
  Atlas,
  BlurMask,
  Canvas,
  Circle,
  Fill,
  Group,
  LinearGradient,
  Path,
  RadialGradient,
  Shader,
  Skia,
  useColorBuffer,
  useRSXformBuffer,
  useTexture,
  vec,
} from "@shopify/react-native-skia";
import type {
  SkColor,
  SkImage,
  SkRSXform,
  SkSize,
} from "@shopify/react-native-skia";
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import {
  compileSeasonalShader,
  resolveSeasonalShaderSource,
} from "@constants/seasonalShaders";
import {
  DEFAULT_SEASONAL_THEME,
  PARTICLE_LIMITS,
  createColorTuple,
  mergeSeasonalTheme,
  resolveParticlePreset,
} from "@constants/seasonalThemeSchema";
import type {
  DeepPartial,
  ParticlePreset,
  RGBTuple,
  SeasonalSpringConfig,
  SeasonalThemeConfig,
} from "@constants/seasonalThemeSchema";
import { useOptionalTheme } from "@context/ThemeContext";

const SPRITE_SIZE = 64;
const SPRITE_HALF = SPRITE_SIZE / 2;
const SPRITE_VARIANTS = 4;
const SPRITE_SHEET_SIZE: SkSize = {
  width: SPRITE_SIZE * SPRITE_VARIANTS,
  height: SPRITE_SIZE,
};

const SEED_STRIDE = 9;
const PARTICLE_MARGIN = 48;
const TIME_WRAP_SECONDS = 10000;

export interface SeasonalSkiaBackgroundProps {
  /** Optional local override merged on top of the active ThemeContext config. */
  themeOverride?: DeepPartial<SeasonalThemeConfig>;
  /** Extra styles applied to the outer container view. */
  style?: StyleProp<ViewStyle>;
  /**
   * Opt-in Android SurfaceView optimization when nothing renders behind this
   * canvas. Kept `false` by default for safe stacking in modals and tabs.
   */
  opaque?: boolean;
  /** Manually pause shader & particle animation. */
  paused?: boolean;
  /** Locally disable particles even if enabled globally in ThemeContext. */
  showParticles?: boolean;
  /** Override particle count without mutating global ThemeContext state. */
  particleCountOverride?: number;
  /** Optional foreground content rendered above the background canvas. */
  children?: React.ReactNode;
}

interface PresetTuning {
  mode: 0 | 1 | 2 | 3;
  baseScale: number;
  scaleRange: number;
  baseSpeedPx: number;
  driftXPx: number;
  baseAlpha: number;
  alphaRange: number;
  primaryTint: RGBTuple;
  secondaryTint: RGBTuple;
  accentMix: number;
  rotateFactor: number;
}

const PRESET_TUNING: Record<ParticlePreset, PresetTuning> = {
  snow: {
    mode: 0,
    baseScale: 0.14,
    scaleRange: 0.34,
    baseSpeedPx: 54,
    driftXPx: 8,
    baseAlpha: 0.24,
    alphaRange: 0.62,
    primaryTint: [0.95, 0.98, 1.0],
    secondaryTint: [0.76, 0.93, 1.0],
    accentMix: 0.32,
    rotateFactor: 0.55,
  },
  petals: {
    mode: 1,
    baseScale: 0.24,
    scaleRange: 0.32,
    baseSpeedPx: 66,
    driftXPx: 42,
    baseAlpha: 0.35,
    alphaRange: 0.55,
    primaryTint: [1.0, 0.88, 0.93],
    secondaryTint: [1.0, 0.72, 0.84],
    accentMix: 0.42,
    rotateFactor: 1.2,
  },
  embers: {
    mode: 2,
    baseScale: 0.12,
    scaleRange: 0.28,
    baseSpeedPx: -48,
    driftXPx: 6,
    baseAlpha: 0.22,
    alphaRange: 0.72,
    primaryTint: [1.0, 0.86, 0.58],
    secondaryTint: [1.0, 0.45, 0.18],
    accentMix: 0.45,
    rotateFactor: 0.1,
  },
  leaves: {
    mode: 3,
    baseScale: 0.26,
    scaleRange: 0.34,
    baseSpeedPx: 74,
    driftXPx: 48,
    baseAlpha: 0.34,
    alphaRange: 0.56,
    primaryTint: [0.98, 0.66, 0.32],
    secondaryTint: [0.85, 0.36, 0.2],
    accentMix: 0.28,
    rotateFactor: 1.6,
  },
};

const SPRITE_CELL_RECTS = Array.from({ length: SPRITE_VARIANTS }, (_, idx) =>
  Skia.XYWHRect(idx * SPRITE_SIZE, 0, SPRITE_SIZE, SPRITE_SIZE),
);

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createParticleSeeds(count: number, seedBase: number): number[] {
  const rand = mulberry32(seedBase);
  const buffer = new Array<number>(count * SEED_STRIDE);

  for (let i = 0; i < count; i += 1) {
    const offset = i * SEED_STRIDE;
    buffer[offset + 0] = rand(); // xNorm
    buffer[offset + 1] = rand(); // yNorm
    buffer[offset + 2] = 0.25 + rand() * 0.75; // depth
    buffer[offset + 3] = 0.75 + rand() * 0.6; // sizeFactor
    buffer[offset + 4] = 12 + rand() * 34; // swayAmp
    buffer[offset + 5] = 0.45 + rand() * 1.2; // swayFreq
    buffer[offset + 6] = rand() * Math.PI * 2; // phase
    buffer[offset + 7] = (rand() - 0.5) * 2.4; // rotSpeed
    buffer[offset + 8] = rand(); // colorMix
  }

  return buffer;
}

function clamp01(value: number): number {
  "worklet";
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function modPositive(value: number, period: number): number {
  "worklet";
  const r = value % period;
  return r < 0 ? r + period : r;
}

function smoothFade(edge0: number, edge1: number, x: number): number {
  "worklet";
  const t = clamp01((x - edge0) / Math.max(0.0001, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Quantizes blur into 4 discrete tiers so animated `blurAmount` tweaks don't
 * churn offscreen Skia textures on every frame.
 */
function getBlurTier(blurAmount: number): number {
  if (blurAmount <= 8) return 0;
  if (blurAmount <= 20) return 1;
  if (blurAmount <= 38) return 2;
  return 3;
}

/**
 * Builds the 4-cell white-luminance sprite sheet rendered once offscreen via
 * `useTexture`. Dynamic particle colors are applied in a single GPU pass using
 * `<Atlas colorBlendMode="modulate" />`.
 */
function buildParticleSpriteSheet(preset: ParticlePreset, blurTier: number) {
  const softHaloBlur = 2 + blurTier * 1.6;
  const crispBlur = 0.6 + blurTier * 0.5;

  if (preset === "petals") {
    return (
      <Group>
        <Group transform={[{ translateX: 0 }]}>
          <Path
            path="M32 10 C45 14 52 28 46 43 C42 51 35 54 32 54 C29 54 22 51 18 43 C12 28 19 14 32 10 Z"
            opacity={0.96}
          >
            <LinearGradient
              start={vec(32, 10)}
              end={vec(32, 54)}
              colors={["rgba(255,255,255,0.95)", "rgba(255,255,255,0.45)"]}
            />
            <BlurMask blur={crispBlur} style="normal" />
          </Path>
        </Group>

        <Group transform={[{ translateX: SPRITE_SIZE }]}>
          <Path
            path="M32 12 C42 13 48 22 44 37 C41 47 36 53 32 53 C28 53 23 47 20 37 C16 22 22 13 32 12 Z"
            opacity={0.92}
          >
            <LinearGradient
              start={vec(18, 12)}
              end={vec(46, 53)}
              colors={["rgba(255,255,255,0.92)", "rgba(255,255,255,0.38)"]}
            />
            <BlurMask blur={crispBlur * 1.15} style="normal" />
          </Path>
        </Group>

        <Group transform={[{ translateX: SPRITE_SIZE * 2 }]}>
          <Path
            path="M32 11 C38 11 40 16 32 19 C24 16 26 11 32 11 Z M32 15 C46 15 51 28 43 44 C38 52 33 54 32 54 C31 54 26 52 21 44 C13 28 18 15 32 15 Z"
            opacity={0.9}
          >
            <LinearGradient
              start={vec(32, 12)}
              end={vec(32, 54)}
              colors={["rgba(255,255,255,0.95)", "rgba(255,255,255,0.32)"]}
            />
            <BlurMask blur={crispBlur * 0.9} style="normal" />
          </Path>
        </Group>

        <Group transform={[{ translateX: SPRITE_SIZE * 3 }]}>
          <Path
            path="M34 10 C48 16 50 32 41 45 C35 53 25 53 21 44 C15 31 20 14 34 10 Z"
            opacity={0.85}
          >
            <LinearGradient
              start={vec(20, 12)}
              end={vec(44, 52)}
              colors={["rgba(255,255,255,0.9)", "rgba(255,255,255,0.3)"]}
            />
            <BlurMask blur={softHaloBlur * 0.55} style="normal" />
          </Path>
        </Group>
      </Group>
    );
  }

  if (preset === "embers") {
    return (
      <Group>
        <Group transform={[{ translateX: 0 }]}>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={24}>
            <RadialGradient
              c={vec(SPRITE_HALF, SPRITE_HALF)}
              r={24}
              colors={[
                "rgba(255,255,255,1)",
                "rgba(255,255,255,0.58)",
                "rgba(255,255,255,0.0)",
              ]}
              positions={[0, 0.28, 1]}
            />
          </Circle>
        </Group>

        <Group transform={[{ translateX: SPRITE_SIZE }]}>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={18}>
            <RadialGradient
              c={vec(SPRITE_HALF, SPRITE_HALF)}
              r={18}
              colors={[
                "rgba(255,255,255,1)",
                "rgba(255,255,255,0.45)",
                "rgba(255,255,255,0.0)",
              ]}
              positions={[0, 0.35, 1]}
            />
          </Circle>
        </Group>

        <Group transform={[{ translateX: SPRITE_SIZE * 2 }]}>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={10} color="#FFFFFF">
            <BlurMask blur={softHaloBlur} style="normal" />
          </Circle>
        </Group>

        <Group transform={[{ translateX: SPRITE_SIZE * 3 }]}>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={20}>
            <RadialGradient
              c={vec(SPRITE_HALF, SPRITE_HALF)}
              r={20}
              colors={[
                "rgba(255,255,255,0.9)",
                "rgba(255,255,255,0.22)",
                "rgba(255,255,255,0.0)",
              ]}
              positions={[0, 0.45, 1]}
            />
          </Circle>
        </Group>
      </Group>
    );
  }

  if (preset === "leaves") {
    return (
      <Group>
        <Group transform={[{ translateX: 0 }]}>
          <Path path="M32 8 C46 16 51 34 32 56 C13 34 18 16 32 8 Z">
            <LinearGradient
              start={vec(18, 12)}
              end={vec(46, 52)}
              colors={["rgba(255,255,255,0.95)", "rgba(255,255,255,0.52)"]}
            />
            <BlurMask blur={crispBlur * 0.8} style="normal" />
          </Path>
          <Path
            path="M32 13 L32 52"
            style="stroke"
            strokeWidth={1.6}
            color="rgba(255,255,255,0.8)"
            strokeCap="round"
          />
        </Group>

        <Group transform={[{ translateX: SPRITE_SIZE }]}>
          <Path path="M32 9 C42 15 52 24 44 40 C39 49 34 54 32 56 C30 54 25 49 20 40 C12 24 22 15 32 9 Z">
            <LinearGradient
              start={vec(32, 9)}
              end={vec(32, 56)}
              colors={["rgba(255,255,255,0.92)", "rgba(255,255,255,0.44)"]}
            />
            <BlurMask blur={crispBlur} style="normal" />
          </Path>
        </Group>

        <Group transform={[{ translateX: SPRITE_SIZE * 2 }]}>
          <Path path="M36 9 C50 18 48 39 30 56 C16 42 18 19 36 9 Z">
            <LinearGradient
              start={vec(20, 12)}
              end={vec(46, 54)}
              colors={["rgba(255,255,255,0.92)", "rgba(255,255,255,0.48)"]}
            />
            <BlurMask blur={crispBlur * 0.9} style="normal" />
          </Path>
        </Group>

        <Group transform={[{ translateX: SPRITE_SIZE * 3 }]}>
          <Path path="M32 11 C45 14 52 26 42 42 C37 50 32 54 32 54 C32 54 27 50 22 42 C12 26 19 14 32 11 Z">
            <LinearGradient
              start={vec(20, 14)}
              end={vec(44, 52)}
              colors={["rgba(255,255,255,0.88)", "rgba(255,255,255,0.4)"]}
            />
            <BlurMask blur={softHaloBlur * 0.5} style="normal" />
          </Path>
        </Group>
      </Group>
    );
  }

  // Default: "snow" — bokeh orbs + crisp crystal + delicate 6-point snowflake
  return (
    <Group>
      <Group transform={[{ translateX: 0 }]}>
        <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={22}>
          <RadialGradient
            c={vec(SPRITE_HALF, SPRITE_HALF)}
            r={22}
            colors={[
              "rgba(255,255,255,1)",
              "rgba(255,255,255,0.68)",
              "rgba(255,255,255,0.0)",
            ]}
            positions={[0, 0.36, 1]}
          />
        </Circle>
      </Group>

      <Group transform={[{ translateX: SPRITE_SIZE }]}>
        <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={12} color="#FFFFFF">
          <BlurMask blur={softHaloBlur * 0.85} style="normal" />
        </Circle>
      </Group>

      <Group transform={[{ translateX: SPRITE_SIZE * 2 }]}>
        <Path
          path="M32 10 L32 54 M13 21 L51 43 M51 21 L13 43 M32 18 L27 13 M32 18 L37 13 M32 46 L27 51 M32 46 L37 51"
          style="stroke"
          strokeWidth={2.4}
          strokeCap="round"
          color="rgba(255,255,255,0.95)"
        >
          <BlurMask blur={crispBlur * 0.65} style="normal" />
        </Path>
        <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={5} color="#FFFFFF" />
      </Group>

      <Group transform={[{ translateX: SPRITE_SIZE * 3 }]}>
        <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={16}>
          <RadialGradient
            c={vec(SPRITE_HALF, SPRITE_HALF)}
            r={16}
            colors={[
              "rgba(255,255,255,0.92)",
              "rgba(255,255,255,0.28)",
              "rgba(255,255,255,0.0)",
            ]}
            positions={[0, 0.5, 1]}
          />
        </Circle>
      </Group>
    </Group>
  );
}

interface SeasonalParticleAtlasProps {
  count: number;
  preset: ParticlePreset;
  texture: SharedValue<SkImage | null>;
  elapsedTime: SharedValue<number>;
  canvasSize: SharedValue<SkSize>;
  waveFreq: SharedValue<number>;
  particleSpeed: SharedValue<number>;
  accentR: SharedValue<number>;
  accentG: SharedValue<number>;
  accentB: SharedValue<number>;
  customParticleColor: RGBTuple | null;
}

/**
 * Single-draw-call Skia `<Atlas>` particle system driven by dynamic
 * `useRSXformBuffer` and `useColorBuffer` Reanimated worklet buffers.
 *
 * Keyed by `${preset}-${count}` in the parent so `sprites`, `transforms`,
 * `colors`, and `seeds` always remain identical length during dynamic updates.
 */
const SeasonalParticleAtlas = React.memo(function SeasonalParticleAtlas({
  count,
  preset,
  texture,
  elapsedTime,
  canvasSize,
  waveFreq,
  particleSpeed,
  accentR,
  accentG,
  accentB,
  customParticleColor,
}: SeasonalParticleAtlasProps) {
  "use no memo";

  const tuning = PRESET_TUNING[preset];
  const basePrimary = customParticleColor ?? tuning.primaryTint;
  const baseSecondary = customParticleColor ?? tuning.secondaryTint;

  const seeds = useMemo(
    () => createParticleSeeds(count, 202612 + tuning.mode * 7919 + count * 31),
    [count, tuning.mode],
  );

  const sprites = useMemo(
    () =>
      Array.from({ length: count }, (_, idx) => {
        const variant = idx % SPRITE_VARIANTS;
        return SPRITE_CELL_RECTS[variant];
      }),
    [count],
  );

  const transforms = useRSXformBuffer(count, (val: SkRSXform, index: number) => {
    "worklet";
    const o = index * SEED_STRIDE;
    const xNorm = seeds[o + 0];
    const yNorm = seeds[o + 1];
    const depth = seeds[o + 2];
    const sizeFactor = seeds[o + 3];
    const swayAmp = seeds[o + 4];
    const swayFreq = seeds[o + 5];
    const phase = seeds[o + 6];
    const rotSpeed = seeds[o + 7];

    const size = canvasSize.get();
    const width = size.width > 1 ? size.width : 1;
    const height = size.height > 1 ? size.height : 1;
    const spanW = width + PARTICLE_MARGIN * 2;
    const spanH = height + PARTICLE_MARGIN * 2;

    const t = elapsedTime.get();
    const speedFactor = 0.25 + particleSpeed.get() * 1.65;
    const freq = 0.35 + waveFreq.get() * 1.05;

    const vx = tuning.driftXPx * speedFactor * (0.45 + depth * 0.75);
    const vy = tuning.baseSpeedPx * speedFactor * (0.4 + depth * 0.95);

    const swayX =
      Math.sin(t * swayFreq * freq + phase) * swayAmp * (0.55 + depth * 0.5) +
      Math.cos(t * swayFreq * 0.55 * freq - phase * 0.7) * (swayAmp * 0.25);

    const wx =
      modPositive(xNorm * spanW + vx * t + swayX, spanW) - PARTICLE_MARGIN;
    const wy = modPositive(yNorm * spanH + vy * t, spanH) - PARTICLE_MARGIN;

    const baseScale =
      (tuning.baseScale + depth * tuning.scaleRange) * sizeFactor;
    const flutter =
      tuning.mode === 1 || tuning.mode === 3
        ? 0.76 + 0.24 * Math.cos(t * swayFreq * 1.35 + phase)
        : tuning.mode === 2
          ? 0.8 + 0.2 * Math.sin(t * swayFreq * 2.2 + phase)
          : 1.0;
    const scale = baseScale * flutter;

    const angle =
      tuning.mode === 0
        ? t * rotSpeed * tuning.rotateFactor + phase
        : tuning.mode === 2
          ? 0
          : t * rotSpeed * tuning.rotateFactor +
            Math.sin(t * swayFreq * 0.9 + phase) * 0.65;

    const scos = scale * Math.cos(angle);
    const ssin = scale * Math.sin(angle);
    const tx = wx - scos * SPRITE_HALF + ssin * SPRITE_HALF;
    const ty = wy - ssin * SPRITE_HALF - scos * SPRITE_HALF;

    val.set(scos, ssin, tx, ty);
  });

  const colors = useColorBuffer(count, (val: SkColor, index: number) => {
    "worklet";
    const o = index * SEED_STRIDE;
    const yNorm = seeds[o + 1];
    const depth = seeds[o + 2];
    const swayFreq = seeds[o + 5];
    const phase = seeds[o + 6];
    const colorMix = seeds[o + 8];

    const size = canvasSize.get();
    const height = size.height > 1 ? size.height : 1;
    const spanH = height + PARTICLE_MARGIN * 2;

    const t = elapsedTime.get();
    const speedFactor = 0.25 + particleSpeed.get() * 1.65;
    const vy = tuning.baseSpeedPx * speedFactor * (0.4 + depth * 0.95);
    const wy = modPositive(yNorm * spanH + vy * t, spanH) - PARTICLE_MARGIN;
    const normalizedY = wy / height;

    const topFade = smoothFade(-0.08, 0.1, normalizedY);
    const bottomFade = 1 - smoothFade(0.88, 1.08, normalizedY);
    const twinkle =
      tuning.mode === 2
        ? 0.55 + 0.45 * Math.sin(t * (1.8 + swayFreq) + phase)
        : 0.78 + 0.22 * Math.sin(t * (0.9 + swayFreq * 0.5) + phase);

    const alpha = clamp01(
      (tuning.baseAlpha + depth * tuning.alphaRange) *
        topFade *
        bottomFade *
        twinkle,
    );

    const mixR =
      basePrimary[0] + (baseSecondary[0] - basePrimary[0]) * colorMix;
    const mixG =
      basePrimary[1] + (baseSecondary[1] - basePrimary[1]) * colorMix;
    const mixB =
      basePrimary[2] + (baseSecondary[2] - basePrimary[2]) * colorMix;

    const accMix = tuning.accentMix * (0.35 + colorMix * 0.65);
    const r = clamp01(mixR + (accentR.get() - mixR) * accMix);
    const g = clamp01(mixG + (accentG.get() - mixG) * accMix);
    const b = clamp01(mixB + (accentB.get() - mixB) * accMix);

    val[0] = r;
    val[1] = g;
    val[2] = b;
    val[3] = alpha;
  });

  return (
    <Atlas
      image={texture}
      sprites={sprites}
      transforms={transforms}
      colors={colors}
      colorBlendMode="modulate"
    />
  );
});

export const SeasonalSkiaBackground: React.FC<SeasonalSkiaBackgroundProps> = ({
  themeOverride,
  style,
  opaque = false,
  paused = false,
  showParticles = true,
  particleCountOverride,
  children,
}) => {
  "use no memo";

  const themeContext = useOptionalTheme();
  const windowDims = useWindowDimensions();
  const [isAppActive, setIsAppActive] = useState<boolean>(
    () => AppState.currentState !== "background" && AppState.currentState !== "inactive",
  );

  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      setIsAppActive(nextState === "active");
    });
    return () => {
      sub?.remove?.();
    };
  }, []);

  const contextTheme = themeContext?.theme ?? DEFAULT_SEASONAL_THEME;
  const activeTheme = useMemo<SeasonalThemeConfig>(() => {
    if (!themeOverride) return contextTheme;
    return mergeSeasonalTheme(contextTheme, themeOverride).config;
  }, [contextTheme, themeOverride]);

  const reduceMotion = themeContext?.reduceMotion ?? false;
  const globalParticlesEnabled = themeContext?.particlesEnabled ?? true;

  const particlePreset = useMemo(
    () =>
      resolveParticlePreset(
        activeTheme.skia.shaderType,
        activeTheme.skia.particlePreset,
      ),
    [activeTheme.skia.particlePreset, activeTheme.skia.shaderType],
  );

  const shaderSource = useMemo(
    () =>
      resolveSeasonalShaderSource(
        activeTheme.skia.shaderType,
        activeTheme.skia.shaderSource,
      ),
    [activeTheme.skia.shaderSource, activeTheme.skia.shaderType],
  );

  const runtimeEffect = useMemo(
    () => compileSeasonalShader(shaderSource),
    [shaderSource],
  );

  const color0 = useMemo(
    () => createColorTuple(activeTheme.colors.gradient[0], [0.04, 0.05, 0.08]),
    [activeTheme.colors.gradient],
  );
  const color1 = useMemo(
    () => createColorTuple(activeTheme.colors.gradient[1], [0.07, 0.1, 0.18]),
    [activeTheme.colors.gradient],
  );
  const color2 = useMemo(
    () => createColorTuple(activeTheme.colors.gradient[2], [0.02, 0.1, 0.16]),
    [activeTheme.colors.gradient],
  );
  const accentColor = useMemo(
    () => createColorTuple(activeTheme.colors.accent, [0.0, 0.9, 1.0]),
    [activeTheme.colors.accent],
  );
  const customParticleColor = useMemo<RGBTuple | null>(() => {
    if (!activeTheme.skia.particleColor) return null;
    return createColorTuple(activeTheme.skia.particleColor, [1, 1, 1]);
  }, [activeTheme.skia.particleColor]);

  const canvasSize = useSharedValue<SkSize>({
    width: Math.max(1, windowDims.width),
    height: Math.max(1, windowDims.height),
  });
  const elapsedTime = useSharedValue<number>(0);

  const waveFreqSV = useSharedValue<number>(activeTheme.skia.waveFrequency);
  const blurAmountSV = useSharedValue<number>(activeTheme.skia.blurAmount);
  const chromaSV = useSharedValue<number>(activeTheme.skia.chromaticAberration);
  const particleSpeedSV = useSharedValue<number>(activeTheme.skia.particleSpeed);

  const c0r = useSharedValue<number>(color0[0]);
  const c0g = useSharedValue<number>(color0[1]);
  const c0b = useSharedValue<number>(color0[2]);
  const c1r = useSharedValue<number>(color1[0]);
  const c1g = useSharedValue<number>(color1[1]);
  const c1b = useSharedValue<number>(color1[2]);
  const c2r = useSharedValue<number>(color2[0]);
  const c2g = useSharedValue<number>(color2[1]);
  const c2b = useSharedValue<number>(color2[2]);
  const accR = useSharedValue<number>(accentColor[0]);
  const accG = useSharedValue<number>(accentColor[1]);
  const accB = useSharedValue<number>(accentColor[2]);

  useEffect(() => {
    const spring: SeasonalSpringConfig = activeTheme.reanimated.springConfig;
    const clampedSpring: SeasonalSpringConfig = {
      ...spring,
      overshootClamping: true,
    };

    waveFreqSV.set(withSpring(activeTheme.skia.waveFrequency, spring));
    blurAmountSV.set(withSpring(activeTheme.skia.blurAmount, clampedSpring));
    chromaSV.set(
      withSpring(activeTheme.skia.chromaticAberration, clampedSpring),
    );
    particleSpeedSV.set(
      withSpring(activeTheme.skia.particleSpeed, clampedSpring),
    );

    c0r.set(withSpring(color0[0], clampedSpring));
    c0g.set(withSpring(color0[1], clampedSpring));
    c0b.set(withSpring(color0[2], clampedSpring));
    c1r.set(withSpring(color1[0], clampedSpring));
    c1g.set(withSpring(color1[1], clampedSpring));
    c1b.set(withSpring(color1[2], clampedSpring));
    c2r.set(withSpring(color2[0], clampedSpring));
    c2g.set(withSpring(color2[1], clampedSpring));
    c2b.set(withSpring(color2[2], clampedSpring));
    accR.set(withSpring(accentColor[0], clampedSpring));
    accG.set(withSpring(accentColor[1], clampedSpring));
    accB.set(withSpring(accentColor[2], clampedSpring));
  }, [
    accB,
    accG,
    accR,
    accentColor,
    activeTheme.reanimated.springConfig,
    activeTheme.skia.blurAmount,
    activeTheme.skia.chromaticAberration,
    activeTheme.skia.particleSpeed,
    activeTheme.skia.waveFrequency,
    blurAmountSV,
    c0b,
    c0g,
    c0r,
    c1b,
    c1g,
    c1r,
    c2b,
    c2g,
    c2r,
    chromaSV,
    color0,
    color1,
    color2,
    particleSpeedSV,
    waveFreqSV,
  ]);

  const shouldAnimate = !paused && !reduceMotion && isAppActive;

  const frameCallback = useFrameCallback((frameInfo) => {
    "worklet";
    const dt = Math.min((frameInfo.timeSincePreviousFrame ?? 16.67) / 1000, 0.05);
    const next = elapsedTime.get() + dt;
    elapsedTime.set(next >= TIME_WRAP_SECONDS ? next - TIME_WRAP_SECONDS : next);
  }, false);

  useEffect(() => {
    frameCallback.setActive(shouldAnimate);
    return () => {
      frameCallback.setActive(false);
    };
  }, [frameCallback, shouldAnimate]);

  const shaderUniforms = useDerivedValue(() => {
    const size = canvasSize.get();
    return {
      uResolution: [Math.max(1, size.width), Math.max(1, size.height)],
      uTime: elapsedTime.get(),
      uWaveFreq: waveFreqSV.get(),
      uBlurAmount: blurAmountSV.get(),
      uChromaticAberration: chromaSV.get(),
      uColor0: [clamp01(c0r.get()), clamp01(c0g.get()), clamp01(c0b.get())],
      uColor1: [clamp01(c1r.get()), clamp01(c1g.get()), clamp01(c1b.get())],
      uColor2: [clamp01(c2r.get()), clamp01(c2g.get()), clamp01(c2b.get())],
      uAccent: [clamp01(accR.get()), clamp01(accG.get()), clamp01(accB.get())],
    };
  });

  const blurTier = getBlurTier(activeTheme.skia.blurAmount);
  const spriteElement = useMemo(
    () => buildParticleSpriteSheet(particlePreset, blurTier),
    [blurTier, particlePreset],
  );
  const spriteTexture = useTexture(spriteElement, SPRITE_SHEET_SIZE, [
    particlePreset,
    blurTier,
  ]);

  const requestedCount =
    particleCountOverride !== undefined
      ? particleCountOverride
      : activeTheme.skia.particleCount;
  const effectiveParticleCount =
    showParticles && globalParticlesEnabled && Number.isFinite(requestedCount)
      ? Math.max(
          PARTICLE_LIMITS.minCount,
          Math.min(PARTICLE_LIMITS.maxCount, Math.round(requestedCount)),
        )
      : 0;

  const fallbackGradientEnd = useDerivedValue(() => {
    const size = canvasSize.get();
    return vec(size.width * 0.5, Math.max(1, size.height));
  });

  const hasChildren = children !== undefined && children !== null;

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: activeTheme.colors.background },
        style,
      ]}
      pointerEvents={hasChildren ? "box-none" : "none"}
    >
      <Canvas
        style={StyleSheet.absoluteFill}
        onSize={canvasSize}
        opaque={opaque}
        pointerEvents="none"
      >
        <Fill>
          {runtimeEffect ? (
            <Shader source={runtimeEffect} uniforms={shaderUniforms} />
          ) : (
            <LinearGradient
              start={vec(0, 0)}
              end={fallbackGradientEnd}
              colors={activeTheme.colors.gradient}
            />
          )}
        </Fill>

        {effectiveParticleCount > 0 && (
          <SeasonalParticleAtlas
            key={`${particlePreset}-${effectiveParticleCount}`}
            count={effectiveParticleCount}
            preset={particlePreset}
            texture={spriteTexture}
            elapsedTime={elapsedTime}
            canvasSize={canvasSize}
            waveFreq={waveFreqSV}
            particleSpeed={particleSpeedSV}
            accentR={accR}
            accentG={accG}
            accentB={accB}
            customParticleColor={customParticleColor}
          />
        )}
      </Canvas>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
  },
});

export default SeasonalSkiaBackground;
