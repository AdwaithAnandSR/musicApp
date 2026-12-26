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
  count: 30,
  speed: 0.15,
  swayFrequency: 0.96,
  haloBlur: 1.5,
  crystalBlur: 0.5,
  baseScale: 0.63,
  scaleRange: 0.45,
  baseSpeedPx: 38,
  driftXPx: 48,
  baseAlpha: 0.26,
  alphaRange: 0.64,
  primaryColor: [1, 0.88, 0.62],
  secondaryColor: [1, 0.52, 0.24],
  accentColor: [0.769, 0.71, 0.992],
  accentMix: 0.6,
  rotateFactor: 4.4,
  spriteSize: 64,
  particleMargin: 48,
  seed: 202612,
  tintMode: "modulate",
  blendMode: "softLight",
  motion: {
    mode: "rain",
    swayAmpRange: [12, 46],
    swayFreqRange: [0.45, 1.65],
    secondarySwayFreqRatio: 0.55,
    secondarySwayAmpRatio: 0.25,
    depthRange: [0.25, 1],
    sizeFactorRange: [0.75, 1.35],
    rotSpeedRange: [-1.2, 1.2],
    scalePulseAmp: 0,
    scalePulseFreq: 1.2,
    verticalBobAmp: 0,
    windGustAmp: 0,
    windGustFreq: 0.35,
  },
  fade: {
    top: [-0.08, 0.1],
    bottom: [0.88, 1.08],
    horizontal: [-0.15, 0],
    twinkleCurve: "sparkle",
    twinkleBase: 0.78,
    twinkleAmp: 0.22,
    twinkleFreq: 0.9,
  },
};

export const SEASONAL_THEMES = {
  gradient: ["#FDBA74", "#FFF7ED", "#FB923C"],
};
