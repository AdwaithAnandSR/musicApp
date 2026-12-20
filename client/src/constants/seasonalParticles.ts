import type {
  AllowedSpriteSize,
  AtlasBlendMode,
  AtlasTintMode,
  MotionMode,
  TwinkleCurve,
} from "@constants/particleSchema";

export type RGBTuple = readonly [number, number, number];

export interface ParticleMotionConfig {
  mode: MotionMode;
  swayAmpRange: readonly [number, number];
  swayFreqRange: readonly [number, number];
  secondarySwayFreqRatio: number;
  secondarySwayAmpRatio: number;
  depthRange: readonly [number, number];
  sizeFactorRange: readonly [number, number];
  rotSpeedRange: readonly [number, number];
  scalePulseAmp: number;
  scalePulseFreq: number;
  verticalBobAmp: number;
  windGustAmp: number;
  windGustFreq: number;
}

export interface ParticleFadeConfig {
  top: readonly [number, number];
  bottom: readonly [number, number];
  horizontal?: readonly [number, number];
  twinkleCurve: TwinkleCurve;
  twinkleBase: number;
  twinkleAmp: number;
  twinkleFreq: number;
}

export interface SeasonalParticleConfig {
  count: number;
  speed: number;
  swayFrequency: number;
  haloBlur: number;
  crystalBlur: number;
  baseScale: number;
  scaleRange: number;
  baseSpeedPx: number;
  driftXPx: number;
  baseAlpha: number;
  alphaRange: number;
  primaryColor: RGBTuple;
  secondaryColor: RGBTuple;
  accentColor: RGBTuple;
  accentMix: number;
  rotateFactor: number;
  /** Optional full-control overrides (defaults applied in SeasonalSkiaBackground). */
  spriteSize?: AllowedSpriteSize;
  particleMargin?: number;
  seed?: number;
  tintMode?: AtlasTintMode;
  blendMode?: AtlasBlendMode;
  motion?: ParticleMotionConfig;
  fade?: ParticleFadeConfig;
}

/**
 * Constants for the active seasonal particle effect.
 * Edit values here or publish updates via Admin -> Theme Studio.
 */
export const SEASONAL_PARTICLES = {
  count: 58,
  speed: 0.15,
  swayFrequency: 0.96,
  haloBlur: 16,
  crystalBlur: 1,
  baseScale: 0.63,
  scaleRange: 0.45,
  baseSpeedPx: 38,
  driftXPx: 13,
  baseAlpha: 0.26,
  alphaRange: 0.48,
  primaryColor: [1, 0.88, 0.62],
  secondaryColor: [1, 0.52, 0.24],
  accentColor: [0.769, 0.71, 0.992],
  accentMix: 0.8,
  rotateFactor: 3,
} as const;

export const SEASONAL_THEMES = {
  gradient: ["#FDBA74", "#FFF7ED", "#FB923C"],
};
