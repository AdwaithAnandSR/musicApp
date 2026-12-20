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
export const SEASONAL_PARTICLES: SeasonalParticleConfig = {
  count: 154,
  speed: 0.3,
  swayFrequency: 1.25,
  haloBlur: 5.5,
  crystalBlur: 0.65,
  baseScale: 0.5,
  scaleRange: 0.26,
  baseSpeedPx: -46,
  driftXPx: 16,
  baseAlpha: 0.24,
  alphaRange: 0.7,
  primaryColor: [1, 0.88, 0.62],
  secondaryColor: [1, 0.52, 0.24],
  accentColor: [1, 0.54, 0.24],
  accentMix: 0.22,
  rotateFactor: 2,
};

export const SEASONAL_THEMES = {
  gradient: ["#FDBA74", "#FFF7ED", "#FB923C"],
};
