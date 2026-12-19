export type RGBTuple = readonly [number, number, number];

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
}

/**
 * Constants for the active seasonal particle effect.
 * Edit values here or publish updates via Admin -> Theme Studio.
 */
export const SEASONAL_PARTICLES = {
  count: 88,
  speed: 0.75,
  swayFrequency: 1.25,
  haloBlur: 5.5,
  crystalBlur: 0.65,
  baseScale: 0.1,
  scaleRange: 0.26,
  baseSpeedPx: -46,
  driftXPx: 8,
  baseAlpha: 0.24,
  alphaRange: 0.7,
  primaryColor: [1, 0.88, 0.62],
  secondaryColor: [1, 0.52, 0.24],
  accentColor: [1, 0.54, 0.24],
  accentMix: 0.45,
  rotateFactor: 0.2,
} as const;

export const SEASONAL_THEMES = {
  gradient: ["#FDBA74", "#FFF7ED", "#FB923C"],
};
