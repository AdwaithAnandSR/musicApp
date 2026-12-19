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
  count: 82,
  speed: 0.45,
  swayFrequency: 0.92,
  haloBlur: 5.5,
  crystalBlur: 0.65,
  baseScale: 0.16,
  scaleRange: 0.42,
  baseSpeedPx: 44,
  driftXPx: 11,
  baseAlpha: 0.22,
  alphaRange: 0.68,
  primaryColor: [0.96, 0.99, 1],
  secondaryColor: [0.68, 0.9, 1],
  accentColor: [1, 0.541, 0.239],
  accentMix: 0.36,
  rotateFactor: 0.4,
} as const;

export const SEASONAL_THEMES = {
  gradient: ["#C4B5FD", "#f9f8ff", "#d4c4ff"],
};
