export const ALLOWED_SPRITE_SIZES = [64, 96, 128] as const;
export type AllowedSpriteSize = (typeof ALLOWED_SPRITE_SIZES)[number];

export const MOTION_MODES = [
  "drift",
  "flutter",
  "swirl",
  "pendulum",
  "rise",
  "rain",
] as const;
export type MotionMode = (typeof MOTION_MODES)[number];

export const TWINKLE_CURVES = [
  "none",
  "sine",
  "pulse",
  "flicker",
  "sparkle",
] as const;
export type TwinkleCurve = (typeof TWINKLE_CURVES)[number];

export const ATLAS_TINT_MODES = [
  "modulate",
  "whiteTint",
  "preserveColor",
] as const;
export type AtlasTintMode = (typeof ATLAS_TINT_MODES)[number];

export const ATLAS_BLEND_MODES = [
  "srcOver",
  "plus",
  "screen",
  "softLight",
] as const;
export type AtlasBlendMode = (typeof ATLAS_BLEND_MODES)[number];

export const PARTICLE_LIMITS = {
  count: { min: 0, max: 400, step: 1 },
  speed: { min: 0, max: 4, step: 0.05 },
  swayFrequency: { min: 0, max: 4, step: 0.02 },
  haloBlur: { min: 0, max: 24, step: 0.1 },
  crystalBlur: { min: 0, max: 12, step: 0.05 },
  baseScale: { min: 0.05, max: 1.8, step: 0.01 },
  scaleRange: { min: 0, max: 1.5, step: 0.01 },
  baseSpeedPx: { min: -400, max: 600, step: 2 },
  driftXPx: { min: -250, max: 250, step: 1 },
  baseAlpha: { min: 0, max: 1, step: 0.02 },
  alphaRange: { min: 0, max: 1, step: 0.02 },
  accentMix: { min: 0, max: 1, step: 0.02 },
  rotateFactor: { min: -5, max: 5, step: 0.05 },
  particleMargin: { min: 16, max: 180, step: 2 },
  seed: { min: 1, max: 999999, step: 1 },
  // Motion advanced limits
  swayAmp: { min: 0, max: 160, step: 1 },
  swayFreq: { min: 0, max: 4, step: 0.05 },
  secondarySwayFreqRatio: { min: 0, max: 3, step: 0.05 },
  secondarySwayAmpRatio: { min: 0, max: 1.5, step: 0.05 },
  depth: { min: 0.05, max: 1.5, step: 0.05 },
  sizeFactor: { min: 0.1, max: 2.5, step: 0.05 },
  rotSpeed: { min: -6, max: 6, step: 0.1 },
  scalePulseAmp: { min: 0, max: 0.8, step: 0.02 },
  scalePulseFreq: { min: 0, max: 6, step: 0.1 },
  verticalBobAmp: { min: 0, max: 80, step: 1 },
  windGustAmp: { min: 0, max: 140, step: 2 },
  windGustFreq: { min: 0, max: 4, step: 0.05 },
  // Fade & twinkle limits
  fadeEdge: { min: -0.3, max: 1.3, step: 0.02 },
  twinkleBase: { min: 0, max: 1, step: 0.02 },
  twinkleAmp: { min: 0, max: 1, step: 0.02 },
  twinkleFreq: { min: 0, max: 8, step: 0.1 },
} as const;

export const HEADER_GRADIENT_LIMITS = {
  minStops: 2,
  maxStops: 8,
} as const;

export const SPRITE_LIMITS = {
  maxCells: 12,
  maxNameLength: 40,
  maxCodeLength: 16000,
  maxTotalCodeLength: 64000,
  maxRawFileLength: 120000,
  dispatchPayloadSoftLimitBytes: 58000,
} as const;

export const DEFAULT_MOTION_CONFIG = {
  mode: "drift" as MotionMode,
  swayAmpRange: [12, 46] as readonly [number, number],
  swayFreqRange: [0.45, 1.65] as readonly [number, number],
  secondarySwayFreqRatio: 0.55,
  secondarySwayAmpRatio: 0.25,
  depthRange: [0.25, 1.0] as readonly [number, number],
  sizeFactorRange: [0.75, 1.35] as readonly [number, number],
  rotSpeedRange: [-1.2, 1.2] as readonly [number, number],
  scalePulseAmp: 0,
  scalePulseFreq: 1.2,
  verticalBobAmp: 0,
  windGustAmp: 0,
  windGustFreq: 0.35,
} as const;

export const DEFAULT_FADE_CONFIG = {
  top: [-0.08, 0.1] as readonly [number, number],
  bottom: [0.88, 1.08] as readonly [number, number],
  horizontal: [-0.15, 0.0] as readonly [number, number],
  twinkleCurve: "sine" as TwinkleCurve,
  twinkleBase: 0.78,
  twinkleAmp: 0.22,
  twinkleFreq: 0.9,
} as const;
