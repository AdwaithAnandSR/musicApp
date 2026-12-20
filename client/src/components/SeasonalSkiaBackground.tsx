import {
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  AccessibilityInfo,
  AppState,
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  Atlas,
  Canvas,
  Skia,
  useColorBuffer,
  useRSXformBuffer,
  useTexture,
  type SkColor,
  type SkImage,
  type SkRSXform,
  type SkRect,
  type SkSize,
} from "@shopify/react-native-skia";
import {
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

import {
  DEFAULT_FADE_CONFIG,
  DEFAULT_MOTION_CONFIG,
  type AtlasBlendMode,
  type AtlasTintMode,
  type MotionMode,
  type TwinkleCurve,
} from "@constants/particleSchema";
import {
  PARTICLE_SPRITE_SHEET,
  SPRITE_META,
  SPRITE_SIZE,
  SPRITE_VARIANTS,
  buildParticleSpriteSheet,
  type SpriteMeta,
} from "@constants/particleSprites";
import {
  SEASONAL_PARTICLES,
  type SeasonalParticleConfig,
} from "@constants/seasonalParticles";

const SEED_STRIDE = 11;
const TIME_WRAP_SECONDS = 10000;
const DEFAULT_PARTICLE_MARGIN = 48;
const DEFAULT_SEED_BASE = 202612;

export interface SeasonalSkiaBackgroundProps {
  /** Optional particle config override (e.g., live preview in Theme Studio). */
  config?: SeasonalParticleConfig;
  /** Optional custom sprite sheet override for live preview (Theme Studio only). */
  spriteSheet?: ReactElement;
  /** Number of cells in `spriteSheet` (defaults to `SPRITE_VARIANTS`). */
  spriteCount?: number;
  /** Optional per-cell metadata (weight, scaleMult, rotateMult). */
  spriteMeta?: readonly SpriteMeta[];
  /** Optional override for sprite cell dimension in px (defaults to `config.spriteSize` or `SPRITE_SIZE`). */
  spriteSize?: number;
  /** Cache-busting key that triggers `useTexture` to re-bake when `spriteSheet` changes. */
  spriteKey?: string | number;
  /** Number of particles (defaults to `config.count` / `SEASONAL_PARTICLES.count`). */
  count?: number;
  /** Speed multiplier (`>= 0`, defaults to `config.speed` / `SEASONAL_PARTICLES.speed`). `0` freezes particles. */
  speed?: number;
  /** Extra styles applied to the outer container view. */
  style?: StyleProp<ViewStyle>;
  /** Opt-in Android SurfaceView optimization when nothing renders behind this canvas. */
  opaque?: boolean;
  /** Manually pause particle animation. */
  paused?: boolean;
  /** Optional foreground content rendered above the particle canvas. */
  children?: ReactNode;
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

function pickWeightedCellIndices(
  count: number,
  activeSpriteCount: number,
  meta: readonly SpriteMeta[] | undefined,
  seedBase: number,
): number[] {
  if (activeSpriteCount <= 0 || count <= 0) return [];
  if (activeSpriteCount === 1) {
    return new Array<number>(count).fill(0);
  }

  const weights: number[] = [];
  let totalWeight = 0;
  let allEqual = true;
  let firstWeight = -1;

  for (let i = 0; i < activeSpriteCount; i += 1) {
    const raw = meta?.[i]?.weight;
    const w = typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 1;
    weights.push(w);
    totalWeight += w;
    if (firstWeight < 0) firstWeight = w;
    else if (Math.abs(w - firstWeight) > 0.0001) allEqual = false;
  }

  if (allEqual || totalWeight <= 0) {
    return Array.from({ length: count }, (_, idx) => idx % activeSpriteCount);
  }

  const rand = mulberry32(seedBase + 997);
  const result = new Array<number>(count);
  for (let i = 0; i < count; i += 1) {
    let target = rand() * totalWeight;
    let picked = activeSpriteCount - 1;
    for (let c = 0; c < activeSpriteCount; c += 1) {
      target -= weights[c];
      if (target <= 0) {
        picked = c;
        break;
      }
    }
    result[i] = picked;
  }
  return result;
}

interface SeedRanges {
  depthMin: number;
  depthSpan: number;
  sizeMin: number;
  sizeSpan: number;
  swayAmpMin: number;
  swayAmpSpan: number;
  swayFreqMin: number;
  swayFreqSpan: number;
  rotSpeedMin: number;
  rotSpeedSpan: number;
}

function createParticleSeeds(
  count: number,
  seedBase: number,
  ranges: SeedRanges,
  cellIndices: number[],
  meta: readonly SpriteMeta[] | undefined,
): number[] {
  const rand = mulberry32(seedBase);
  const buffer = new Array<number>(count * SEED_STRIDE);

  for (let i = 0; i < count; i += 1) {
    const offset = i * SEED_STRIDE;
    const cellIdx = cellIndices[i] ?? 0;
    const cellMeta = meta?.[cellIdx];
    const scaleMult =
      typeof cellMeta?.scaleMult === "number" && Number.isFinite(cellMeta.scaleMult)
        ? Math.max(0.05, cellMeta.scaleMult)
        : 1;
    const rotateMult =
      typeof cellMeta?.rotateMult === "number" && Number.isFinite(cellMeta.rotateMult)
        ? cellMeta.rotateMult
        : 1;

    buffer[offset + 0] = rand(); // xNorm
    buffer[offset + 1] = rand(); // yNorm
    buffer[offset + 2] = ranges.depthMin + rand() * ranges.depthSpan; // depth
    buffer[offset + 3] = ranges.sizeMin + rand() * ranges.sizeSpan; // sizeFactor
    buffer[offset + 4] = ranges.swayAmpMin + rand() * ranges.swayAmpSpan; // swayAmp
    buffer[offset + 5] = ranges.swayFreqMin + rand() * ranges.swayFreqSpan; // swayFreq
    buffer[offset + 6] = rand() * Math.PI * 2; // phase
    buffer[offset + 7] = ranges.rotSpeedMin + rand() * ranges.rotSpeedSpan; // rotSpeed
    buffer[offset + 8] = rand(); // colorMix
    buffer[offset + 9] = scaleMult; // cellScaleMult
    buffer[offset + 10] = rotateMult; // cellRotateMult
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

// Shared position helper so transform and alpha buffers always stay in sync.
function computeParticlePosition(
  xNorm: number,
  yNorm: number,
  depth: number,
  swayAmp: number,
  swayFreq: number,
  phase: number,
  t: number,
  width: number,
  height: number,
  margin: number,
  baseSpeedPx: number,
  driftXPx: number,
  swayFrequency: number,
  secondarySwayFreqRatio: number,
  secondarySwayAmpRatio: number,
  verticalBobAmp: number,
  windGustAmp: number,
  windGustFreq: number,
  motionModeCode: number,
): { wx: number; wy: number; angleOffset: number } {
  "worklet";
  const spanW = width + margin * 2;
  const spanH = height + margin * 2;

  const gust =
    windGustAmp > 0 ? Math.sin(t * windGustFreq) * windGustAmp : 0;
  const vx = (driftXPx + gust) * (0.45 + depth * 0.75);
  const vyBase = baseSpeedPx * (0.4 + depth * 0.95);
  const vy = motionModeCode === 4 ? -Math.abs(vyBase) : vyBase;

  const baseFreq = swayFreq * swayFrequency;
  let swayX = 0;
  let bobY = 0;
  let angleOffset = 0;

  if (motionModeCode === 1) {
    // flutter: broad drifting arc + subtle vertical lift
    swayX =
      Math.sin(t * baseFreq + phase) * swayAmp * (0.85 + depth * 0.45) +
      Math.cos(t * baseFreq * (secondarySwayFreqRatio || 0.6) - phase * 0.7) *
        (swayAmp * secondarySwayAmpRatio);
    bobY = Math.cos(t * baseFreq * 2 + phase) * (verticalBobAmp || swayAmp * 0.25);
    angleOffset = Math.sin(t * baseFreq + phase) * 0.45;
  } else if (motionModeCode === 2) {
    // swirl: circular/elliptical vortex wobble while drifting
    const radius = swayAmp * (0.55 + depth * 0.45);
    swayX = Math.cos(t * baseFreq + phase) * radius;
    bobY = Math.sin(t * baseFreq * (secondarySwayFreqRatio || 1) + phase) *
      (verticalBobAmp > 0 ? verticalBobAmp : radius * 0.55);
  } else if (motionModeCode === 3) {
    // pendulum: gentle lantern-style arc & tilt
    const swing = Math.sin(t * baseFreq * 0.8 + phase);
    swayX = swing * swayAmp * (0.55 + depth * 0.45);
    bobY = -Math.abs(swing) * (verticalBobAmp || 6);
    angleOffset = swing * 0.22;
  } else if (motionModeCode === 5) {
    // rain: crisp diagonal fall with minimal sway
    swayX = Math.sin(t * baseFreq + phase) * swayAmp * 0.15;
    bobY = 0;
  } else {
    // drift (0) / rise (4)
    swayX =
      Math.sin(t * baseFreq + phase) * swayAmp * (0.55 + depth * 0.5) +
      Math.cos(t * baseFreq * secondarySwayFreqRatio - phase * 0.7) *
        (swayAmp * secondarySwayAmpRatio);
    bobY =
      verticalBobAmp > 0
        ? Math.sin(t * baseFreq * 0.7 + phase * 1.3) * verticalBobAmp
        : 0;
  }

  const wx = modPositive(xNorm * spanW + vx * t + swayX, spanW) - margin;
  const wy = modPositive(yNorm * spanH + vy * t + bobY, spanH) - margin;
  return { wx, wy, angleOffset };
}

function encodeMotionMode(mode: MotionMode): number {
  switch (mode) {
    case "flutter":
      return 1;
    case "swirl":
      return 2;
    case "pendulum":
      return 3;
    case "rise":
      return 4;
    case "rain":
      return 5;
    case "drift":
    default:
      return 0;
  }
}

function encodeTwinkleCurve(curve: TwinkleCurve): number {
  switch (curve) {
    case "none":
      return 0;
    case "pulse":
      return 2;
    case "flicker":
      return 3;
    case "sparkle":
      return 4;
    case "sine":
    default:
      return 1;
  }
}

function computeTwinkle(
  t: number,
  swayFreq: number,
  phase: number,
  curveCode: number,
  twinkleBase: number,
  twinkleAmp: number,
  twinkleFreq: number,
): number {
  "worklet";
  if (curveCode === 0) return 1;
  const w = t * (twinkleFreq + swayFreq * 0.5) + phase;
  if (curveCode === 2) {
    // smooth breathing pulse
    const s = 0.5 + 0.5 * Math.sin(w);
    return twinkleBase + twinkleAmp * s;
  }
  if (curveCode === 3) {
    // warm candle / lantern flicker
    const f =
      0.5 +
      0.3 * Math.sin(w * 2.3) +
      0.2 * Math.sin(w * 5.7 + phase * 1.7);
    return twinkleBase + twinkleAmp * clamp01(f);
  }
  if (curveCode === 4) {
    // crisp star sparkle peak
    const s = Math.max(0, Math.sin(w));
    return twinkleBase + twinkleAmp * (s * s * s);
  }
  // sine (default)
  return twinkleBase + twinkleAmp * Math.sin(w);
}

interface SnowParticleAtlasProps {
  count: number;
  seeds: number[];
  sprites: SkRect[];
  texture: SharedValue<SkImage | null>;
  elapsedTime: SharedValue<number>;
  canvasSize: SharedValue<SkSize>;
  spriteHalf: number;
  margin: number;
  motionModeCode: number;
  twinkleCurveCode: number;
  swayFrequency: number;
  secondarySwayFreqRatio: number;
  secondarySwayAmpRatio: number;
  scalePulseAmp: number;
  scalePulseFreq: number;
  verticalBobAmp: number;
  windGustAmp: number;
  windGustFreq: number;
  baseScale: number;
  scaleRange: number;
  baseSpeedPx: number;
  driftXPx: number;
  baseAlpha: number;
  alphaRange: number;
  topFade0: number;
  topFade1: number;
  bottomFade0: number;
  bottomFade1: number;
  horizFade0: number;
  horizFade1: number;
  twinkleBase: number;
  twinkleAmp: number;
  twinkleFreq: number;
  primaryR: number;
  primaryG: number;
  primaryB: number;
  secondaryR: number;
  secondaryG: number;
  secondaryB: number;
  accentR: number;
  accentG: number;
  accentB: number;
  accentMix: number;
  rotateFactor: number;
  preserveColor: boolean;
  colorBlendMode: "modulate" | "srcIn";
  blendMode: AtlasBlendMode;
}

function SnowParticleAtlas({
  count,
  seeds,
  sprites,
  texture,
  elapsedTime,
  canvasSize,
  spriteHalf,
  margin,
  motionModeCode,
  twinkleCurveCode,
  swayFrequency,
  secondarySwayFreqRatio,
  secondarySwayAmpRatio,
  scalePulseAmp,
  scalePulseFreq,
  verticalBobAmp,
  windGustAmp,
  windGustFreq,
  baseScale,
  scaleRange,
  baseSpeedPx,
  driftXPx,
  baseAlpha,
  alphaRange,
  topFade0,
  topFade1,
  bottomFade0,
  bottomFade1,
  horizFade0,
  horizFade1,
  twinkleBase,
  twinkleAmp,
  twinkleFreq,
  primaryR,
  primaryG,
  primaryB,
  secondaryR,
  secondaryG,
  secondaryB,
  accentR,
  accentG,
  accentB,
  accentMix,
  rotateFactor,
  preserveColor,
  colorBlendMode,
  blendMode,
}: SnowParticleAtlasProps) {
  // Skia's buffer hooks mutate items inside worklets and inspect `worklet.__closure`,
  // which can fail if React Compiler rewrites this function.
  "use no memo";

  const transforms = useRSXformBuffer(
    count,
    (val: SkRSXform, index: number) => {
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
      const cellScaleMult = seeds[o + 9];
      const cellRotateMult = seeds[o + 10];

      const size = canvasSize.get();
      const width = size.width > 1 ? size.width : 1;
      const height = size.height > 1 ? size.height : 1;
      const t = elapsedTime.get();

      const pos = computeParticlePosition(
        xNorm,
        yNorm,
        depth,
        swayAmp,
        swayFreq,
        phase,
        t,
        width,
        height,
        margin,
        baseSpeedPx,
        driftXPx,
        swayFrequency,
        secondarySwayFreqRatio,
        secondarySwayAmpRatio,
        verticalBobAmp,
        windGustAmp,
        windGustFreq,
        motionModeCode,
      );

      const pulse =
        scalePulseAmp > 0
          ? 1 + Math.sin(t * scalePulseFreq + phase * 1.3) * scalePulseAmp
          : 1;
      const scale = Math.max(
        0.01,
        (baseScale + depth * scaleRange) * sizeFactor * cellScaleMult * pulse,
      );
      const effectiveRotMult = rotateFactor * cellRotateMult;
      const angle =
        motionModeCode === 5
          ? Math.atan2(baseSpeedPx, driftXPx) - Math.PI / 2
          : motionModeCode === 3
            ? pos.angleOffset * Math.max(0.2, Math.abs(cellRotateMult))
            : t * rotSpeed * effectiveRotMult +
              phase * (cellRotateMult === 0 ? 0 : 1) +
              pos.angleOffset;

      const scos = scale * Math.cos(angle);
      const ssin = scale * Math.sin(angle);
      const tx = pos.wx - scos * spriteHalf + ssin * spriteHalf;
      const ty = pos.wy - ssin * spriteHalf - scos * spriteHalf;

      val.set(scos, ssin, tx, ty);
    },
  );

  const colors = useColorBuffer(count, (val: SkColor, index: number) => {
    "worklet";
    const o = index * SEED_STRIDE;
    const xNorm = seeds[o + 0];
    const yNorm = seeds[o + 1];
    const depth = seeds[o + 2];
    const swayAmp = seeds[o + 4];
    const swayFreq = seeds[o + 5];
    const phase = seeds[o + 6];
    const colorMix = seeds[o + 8];

    const size = canvasSize.get();
    const width = size.width > 1 ? size.width : 1;
    const height = size.height > 1 ? size.height : 1;
    const t = elapsedTime.get();

    const pos = computeParticlePosition(
      xNorm,
      yNorm,
      depth,
      swayAmp,
      swayFreq,
      phase,
      t,
      width,
      height,
      margin,
      baseSpeedPx,
      driftXPx,
      swayFrequency,
      secondarySwayFreqRatio,
      secondarySwayAmpRatio,
      verticalBobAmp,
      windGustAmp,
      windGustFreq,
      motionModeCode,
    );

    const normalizedY = pos.wy / height;
    const normalizedX = pos.wx / width;

    const topFade = smoothFade(topFade0, topFade1, normalizedY);
    const bottomFade = 1 - smoothFade(bottomFade0, bottomFade1, normalizedY);
    const leftFade =
      horizFade1 > horizFade0
        ? smoothFade(horizFade0, horizFade1, normalizedX)
        : 1;
    const rightFade =
      horizFade1 > horizFade0
        ? 1 - smoothFade(1 - horizFade1, 1 - horizFade0, normalizedX)
        : 1;

    const twinkle = computeTwinkle(
      t,
      swayFreq,
      phase,
      twinkleCurveCode,
      twinkleBase,
      twinkleAmp,
      twinkleFreq,
    );

    const alpha = clamp01(
      (baseAlpha + depth * alphaRange) *
        topFade *
        bottomFade *
        leftFade *
        rightFade *
        twinkle,
    );

    if (preserveColor) {
      val[0] = 1;
      val[1] = 1;
      val[2] = 1;
      val[3] = alpha;
      return;
    }

    const mixR = primaryR + (secondaryR - primaryR) * colorMix;
    const mixG = primaryG + (secondaryG - primaryG) * colorMix;
    const mixB = primaryB + (secondaryB - primaryB) * colorMix;

    const accMix = accentMix * (0.35 + colorMix * 0.65);
    val[0] = clamp01(mixR + (accentR - mixR) * accMix);
    val[1] = clamp01(mixG + (accentG - mixG) * accMix);
    val[2] = clamp01(mixB + (accentB - mixB) * accMix);
    val[3] = alpha;
  });

  return (
    <Atlas
      image={texture}
      sprites={sprites}
      transforms={transforms}
      colors={colors}
      colorBlendMode={colorBlendMode}
      blendMode={blendMode}
    />
  );
}

export function SeasonalSkiaBackground({
  config = SEASONAL_PARTICLES,
  spriteSheet: spriteSheetOverride,
  spriteCount: spriteCountOverride,
  spriteMeta: spriteMetaOverride,
  spriteSize: spriteSizeOverride,
  spriteKey,
  count,
  speed,
  style,
  opaque = false,
  paused = false,
  children,
}: SeasonalSkiaBackgroundProps) {
  const { width, height } = useWindowDimensions();
  const [isAppActive, setIsAppActive] = useState(
    () =>
      AppState.currentState !== "background" &&
      AppState.currentState !== "inactive",
  );
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      setIsAppActive(nextState === "active");
    });
    return () => {
      sub?.remove?.();
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) {
          setReduceMotion(Boolean(enabled));
        }
      })
      .catch(() => {
        // Ignore on platforms where AccessibilityInfo is unavailable.
      });

    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (enabled) => {
        setReduceMotion(Boolean(enabled));
      },
    );

    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  const requestedCount = count ?? config.count;
  const requestedSpeed = speed ?? config.speed;

  const effectiveCount = Number.isFinite(requestedCount)
    ? Math.max(0, Math.round(requestedCount))
    : 0;
  const safeSpeed = Number.isFinite(requestedSpeed)
    ? Math.max(0, requestedSpeed)
    : 0;

  const resolvedSpriteSize = useMemo(() => {
    if (
      spriteSheetOverride === undefined
    ) {
      return SPRITE_SIZE;
    }
    const candidate = spriteSizeOverride ?? config.spriteSize ?? SPRITE_SIZE;
    return Number.isFinite(candidate) && candidate > 0 ? candidate : SPRITE_SIZE;
  }, [spriteSheetOverride, spriteSizeOverride, config.spriteSize]);

  const spriteHalf = resolvedSpriteSize / 2;

  const activeSpriteCount = useMemo(() => {
    if (spriteSheetOverride === undefined) return SPRITE_VARIANTS;
    if (
      typeof spriteCountOverride === "number" &&
      Number.isFinite(spriteCountOverride)
    ) {
      return Math.max(0, Math.round(spriteCountOverride));
    }
    return SPRITE_VARIANTS;
  }, [spriteSheetOverride, spriteCountOverride]);

  const activeSpriteMeta =
    spriteSheetOverride === undefined ? SPRITE_META : spriteMetaOverride;

  const spriteSheetSize = useMemo<SkSize>(
    () => ({
      width: resolvedSpriteSize * Math.max(1, activeSpriteCount),
      height: resolvedSpriteSize,
    }),
    [resolvedSpriteSize, activeSpriteCount],
  );

  const spriteCellRects = useMemo(
    () =>
      Array.from({ length: Math.max(1, activeSpriteCount) }, (_, idx) =>
        Skia.XYWHRect(
          idx * resolvedSpriteSize,
          0,
          resolvedSpriteSize,
          resolvedSpriteSize,
        ),
      ),
    [activeSpriteCount, resolvedSpriteSize],
  );

  const motion = config.motion ?? DEFAULT_MOTION_CONFIG;
  const fade = config.fade ?? DEFAULT_FADE_CONFIG;
  const margin =
    typeof config.particleMargin === "number" &&
    Number.isFinite(config.particleMargin)
      ? Math.max(8, config.particleMargin)
      : DEFAULT_PARTICLE_MARGIN;
  const seedBase =
    (typeof config.seed === "number" && Number.isFinite(config.seed)
      ? Math.round(config.seed)
      : DEFAULT_SEED_BASE) +
    effectiveCount * 31;

  const tintMode: AtlasTintMode = config.tintMode ?? "modulate";
  const blendMode: AtlasBlendMode = config.blendMode ?? "srcOver";
  const preserveColor = tintMode === "preserveColor";
  const colorBlendMode: "modulate" | "srcIn" =
    tintMode === "whiteTint" ? "srcIn" : "modulate";

  const seedRanges = useMemo<SeedRanges>(
    () => ({
      depthMin: motion.depthRange[0],
      depthSpan: Math.max(0, motion.depthRange[1] - motion.depthRange[0]),
      sizeMin: motion.sizeFactorRange[0],
      sizeSpan: Math.max(
        0,
        motion.sizeFactorRange[1] - motion.sizeFactorRange[0],
      ),
      swayAmpMin: motion.swayAmpRange[0],
      swayAmpSpan: Math.max(0, motion.swayAmpRange[1] - motion.swayAmpRange[0]),
      swayFreqMin: motion.swayFreqRange[0],
      swayFreqSpan: Math.max(
        0,
        motion.swayFreqRange[1] - motion.swayFreqRange[0],
      ),
      rotSpeedMin: motion.rotSpeedRange[0],
      rotSpeedSpan: Math.max(
        0,
        motion.rotSpeedRange[1] - motion.rotSpeedRange[0],
      ),
    }),
    [
      motion.depthRange[0],
      motion.depthRange[1],
      motion.sizeFactorRange[0],
      motion.sizeFactorRange[1],
      motion.swayAmpRange[0],
      motion.swayAmpRange[1],
      motion.swayFreqRange[0],
      motion.swayFreqRange[1],
      motion.rotSpeedRange[0],
      motion.rotSpeedRange[1],
    ],
  );

  const metaSignature = useMemo(
    () =>
      (activeSpriteMeta ?? [])
        .map((m) => `${m.weight ?? 1}:${m.scaleMult ?? 1}:${m.rotateMult ?? 1}`)
        .join(","),
    [activeSpriteMeta],
  );

  const cellIndices = useMemo(
    () =>
      pickWeightedCellIndices(
        effectiveCount,
        activeSpriteCount,
        activeSpriteMeta,
        seedBase,
      ),
    [effectiveCount, activeSpriteCount, metaSignature, seedBase],
  );

  const seeds = useMemo(
    () =>
      createParticleSeeds(
        effectiveCount,
        seedBase,
        seedRanges,
        cellIndices,
        activeSpriteMeta,
      ),
    [effectiveCount, seedBase, seedRanges, cellIndices, metaSignature],
  );

  const sprites = useMemo(
    () =>
      activeSpriteCount > 0
        ? cellIndices.map((cellIdx) => spriteCellRects[cellIdx] ?? spriteCellRects[0])
        : [],
    [activeSpriteCount, cellIndices, spriteCellRects],
  );

  const canvasSize = useSharedValue<SkSize>({
    width: Math.max(1, width),
    height: Math.max(1, height),
  });
  const elapsedTime = useSharedValue(0);
  const speedSV = useSharedValue(safeSpeed);

  useEffect(() => {
    speedSV.set(safeSpeed);
  }, [safeSpeed, speedSV]);

  const shouldAnimate =
    !paused && !reduceMotion && isAppActive && safeSpeed > 0;

  const frameCallback = useFrameCallback((frameInfo) => {
    "worklet";
    const dt = Math.min(
      (frameInfo.timeSincePreviousFrame ?? 16.67) / 1000,
      0.05,
    );
    const next = elapsedTime.get() + dt * speedSV.get();
    elapsedTime.set(
      next >= TIME_WRAP_SECONDS ? next - TIME_WRAP_SECONDS : next,
    );
  }, false);

  useEffect(() => {
    frameCallback.setActive(shouldAnimate);
    return () => {
      frameCallback.setActive(false);
    };
  }, [frameCallback, shouldAnimate]);

  const haloBlur = config.haloBlur;
  const crystalBlur = config.crystalBlur;
  const spriteSheet = useMemo(() => {
    if (spriteSheetOverride !== undefined) return spriteSheetOverride;
    return haloBlur === SEASONAL_PARTICLES.haloBlur &&
      crystalBlur === SEASONAL_PARTICLES.crystalBlur
      ? PARTICLE_SPRITE_SHEET
      : buildParticleSpriteSheet(haloBlur, crystalBlur);
  }, [spriteSheetOverride, haloBlur, crystalBlur]);
  const spriteTexture = useTexture(spriteSheet, spriteSheetSize, [
    spriteSheetOverride !== undefined ? "override" : "default",
    activeSpriteCount,
    resolvedSpriteSize,
    spriteKey ?? "",
    haloBlur,
    crystalBlur,
  ]);
  const hasChildren = children !== undefined && children !== null;

  const motionModeCode = encodeMotionMode(motion.mode);
  const twinkleCurveCode = encodeTwinkleCurve(fade.twinkleCurve);
  const horizFade0 = fade.horizontal?.[0] ?? -0.15;
  const horizFade1 = fade.horizontal?.[1] ?? 0.0;

  return (
    <View
      style={[styles.container, style]}
      pointerEvents={hasChildren ? "box-none" : "none"}
    >
      <Canvas
        style={StyleSheet.absoluteFill}
        onSize={canvasSize}
        opaque={opaque}
        pointerEvents="none"
      >
        {effectiveCount > 0 && activeSpriteCount > 0 && (
          <SnowParticleAtlas
            key={`${effectiveCount}:${activeSpriteCount}:${resolvedSpriteSize}:${seedBase}:${colorBlendMode}:${blendMode}`}
            count={effectiveCount}
            seeds={seeds}
            sprites={sprites}
            texture={spriteTexture}
            elapsedTime={elapsedTime}
            canvasSize={canvasSize}
            spriteHalf={spriteHalf}
            margin={margin}
            motionModeCode={motionModeCode}
            twinkleCurveCode={twinkleCurveCode}
            swayFrequency={config.swayFrequency}
            secondarySwayFreqRatio={motion.secondarySwayFreqRatio}
            secondarySwayAmpRatio={motion.secondarySwayAmpRatio}
            scalePulseAmp={motion.scalePulseAmp}
            scalePulseFreq={motion.scalePulseFreq}
            verticalBobAmp={motion.verticalBobAmp}
            windGustAmp={motion.windGustAmp}
            windGustFreq={motion.windGustFreq}
            baseScale={config.baseScale}
            scaleRange={config.scaleRange}
            baseSpeedPx={config.baseSpeedPx}
            driftXPx={config.driftXPx}
            baseAlpha={config.baseAlpha}
            alphaRange={config.alphaRange}
            topFade0={fade.top[0]}
            topFade1={fade.top[1]}
            bottomFade0={fade.bottom[0]}
            bottomFade1={fade.bottom[1]}
            horizFade0={horizFade0}
            horizFade1={horizFade1}
            twinkleBase={fade.twinkleBase}
            twinkleAmp={fade.twinkleAmp}
            twinkleFreq={fade.twinkleFreq}
            primaryR={config.primaryColor[0]}
            primaryG={config.primaryColor[1]}
            primaryB={config.primaryColor[2]}
            secondaryR={config.secondaryColor[0]}
            secondaryG={config.secondaryColor[1]}
            secondaryB={config.secondaryColor[2]}
            accentR={config.accentColor[0]}
            accentG={config.accentColor[1]}
            accentB={config.accentColor[2]}
            accentMix={config.accentMix}
            rotateFactor={config.rotateFactor}
            preserveColor={preserveColor}
            colorBlendMode={colorBlendMode}
            blendMode={blendMode}
          />
        )}
      </Canvas>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "black"
  },
});

export default SeasonalSkiaBackground;
