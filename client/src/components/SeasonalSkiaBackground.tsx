import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from "react";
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
  PARTICLE_SPRITE_SHEET,
  SPRITE_HALF,
  SPRITE_SIZE,
  SPRITE_VARIANTS,
  buildParticleSpriteSheet,
} from "@constants/particleSprites";
import {
  SEASONAL_PARTICLES,
  type SeasonalParticleConfig,
} from "@constants/seasonalParticles";

const SPRITE_SHEET_SIZE: SkSize = {
  width: SPRITE_SIZE * SPRITE_VARIANTS,
  height: SPRITE_SIZE,
};

const SEED_STRIDE = 9;
const PARTICLE_MARGIN = 48;
const TIME_WRAP_SECONDS = 10000;

const SPRITE_CELL_RECTS = Array.from({ length: SPRITE_VARIANTS }, (_, idx) =>
  Skia.XYWHRect(idx * SPRITE_SIZE, 0, SPRITE_SIZE, SPRITE_SIZE),
);

export interface SeasonalSkiaBackgroundProps {
  /** Optional particle config override (e.g., live preview in Theme Studio). */
  config?: SeasonalParticleConfig;
  /** Optional custom sprite sheet override for live preview (Theme Studio only). */
  spriteSheet?: ReactElement;
  /** Number of cells in `spriteSheet` (defaults to `SPRITE_VARIANTS`). */
  spriteCount?: number;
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

interface SnowParticleAtlasProps {
  count: number;
  seeds: number[];
  sprites: SkRect[];
  texture: SharedValue<SkImage | null>;
  elapsedTime: SharedValue<number>;
  canvasSize: SharedValue<SkSize>;
  swayFrequency: number;
  baseScale: number;
  scaleRange: number;
  baseSpeedPx: number;
  driftXPx: number;
  baseAlpha: number;
  alphaRange: number;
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
}

function SnowParticleAtlas({
  count,
  seeds,
  sprites,
  texture,
  elapsedTime,
  canvasSize,
  swayFrequency,
  baseScale,
  scaleRange,
  baseSpeedPx,
  driftXPx,
  baseAlpha,
  alphaRange,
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

      const size = canvasSize.get();
      const width = size.width > 1 ? size.width : 1;
      const height = size.height > 1 ? size.height : 1;
      const spanW = width + PARTICLE_MARGIN * 2;
      const spanH = height + PARTICLE_MARGIN * 2;

      const t = elapsedTime.get();
      const vx = driftXPx * (0.45 + depth * 0.75);
      const vy = baseSpeedPx * (0.4 + depth * 0.95);

      const swayX =
        Math.sin(t * swayFreq * swayFrequency + phase) *
          swayAmp *
          (0.55 + depth * 0.5) +
        Math.cos(t * swayFreq * 0.55 * swayFrequency - phase * 0.7) *
          (swayAmp * 0.25);

      const wx =
        modPositive(xNorm * spanW + vx * t + swayX, spanW) - PARTICLE_MARGIN;
      const wy = modPositive(yNorm * spanH + vy * t, spanH) - PARTICLE_MARGIN;

      const scale = (baseScale + depth * scaleRange) * sizeFactor;
      const angle = t * rotSpeed * rotateFactor + phase;
      const scos = scale * Math.cos(angle);
      const ssin = scale * Math.sin(angle);
      const tx = wx - scos * SPRITE_HALF + ssin * SPRITE_HALF;
      const ty = wy - ssin * SPRITE_HALF - scos * SPRITE_HALF;

      val.set(scos, ssin, tx, ty);
    },
  );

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
    const vy = baseSpeedPx * (0.4 + depth * 0.95);
    const wy = modPositive(yNorm * spanH + vy * t, spanH) - PARTICLE_MARGIN;
    const normalizedY = wy / height;

    const topFade = smoothFade(-0.08, 0.1, normalizedY);
    const bottomFade = 1 - smoothFade(0.88, 1.08, normalizedY);
    const twinkle = 0.78 + 0.22 * Math.sin(t * (0.9 + swayFreq * 0.5) + phase);

    const alpha = clamp01(
      (baseAlpha + depth * alphaRange) * topFade * bottomFade * twinkle,
    );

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
      colorBlendMode="modulate"
    />
  );
}

export function SeasonalSkiaBackground({
  config = SEASONAL_PARTICLES,
  spriteSheet: spriteSheetOverride,
  spriteCount: spriteCountOverride,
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

  const spriteSheetSize = useMemo<SkSize>(
    () =>
      spriteSheetOverride === undefined
        ? SPRITE_SHEET_SIZE
        : {
            width: SPRITE_SIZE * Math.max(1, activeSpriteCount),
            height: SPRITE_SIZE,
          },
    [spriteSheetOverride, activeSpriteCount],
  );

  const spriteCellRects = useMemo(
    () =>
      spriteSheetOverride === undefined
        ? SPRITE_CELL_RECTS
        : Array.from({ length: Math.max(1, activeSpriteCount) }, (_, idx) =>
            Skia.XYWHRect(idx * SPRITE_SIZE, 0, SPRITE_SIZE, SPRITE_SIZE),
          ),
    [spriteSheetOverride, activeSpriteCount],
  );

  const seeds = useMemo(
    () => createParticleSeeds(effectiveCount, 202612 + effectiveCount * 31),
    [effectiveCount],
  );
  const sprites = useMemo(
    () =>
      activeSpriteCount > 0
        ? Array.from(
            { length: effectiveCount },
            (_, idx) => spriteCellRects[idx % activeSpriteCount],
          )
        : [],
    [effectiveCount, activeSpriteCount, spriteCellRects],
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
    spriteKey ?? "",
    haloBlur,
    crystalBlur,
  ]);
  const hasChildren = children !== undefined && children !== null;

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
            key={`${effectiveCount}:${activeSpriteCount}`}
            count={effectiveCount}
            seeds={seeds}
            sprites={sprites}
            texture={spriteTexture}
            elapsedTime={elapsedTime}
            canvasSize={canvasSize}
            swayFrequency={config.swayFrequency}
            baseScale={config.baseScale}
            scaleRange={config.scaleRange}
            baseSpeedPx={config.baseSpeedPx}
            driftXPx={config.driftXPx}
            baseAlpha={config.baseAlpha}
            alphaRange={config.alphaRange}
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
  },
});

export default SeasonalSkiaBackground;
