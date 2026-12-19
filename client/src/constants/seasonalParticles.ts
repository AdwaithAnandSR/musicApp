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
 * Constants for the active seasonal particle effect (Solstice Winter frost).
 * Edit values here to tune density, speed, sway, blur, or color tint.
 */
export const SEASONAL_PARTICLES = {
  /** Slightly denser for layered bokeh + sharp crystals. */
  count: Math.floor(Math.random() * 50) + 50,
  /**
   * Playback speed multiplier (`>= 0`).
   * `0` = frozen, `0.5` = calm winter drift, `1` = normal, `2` = blizzard.
   */
  speed: 0.45,
  /** Gentler, wider sway so flakes float naturally. */
  swayFrequency: 0.92,
  /** Tighter blur so glints and snowflakes stay crisp. */
  haloBlur: 5.5,
  crystalBlur: 0.65,
  /** Larger max scale so the dendritic crystal detail reads clearly. */
  baseScale: 0.16,
  scaleRange: 0.42,
  /** Base downward velocity in px/s at `speed = 1`. */
  baseSpeedPx: 44,
  /** Slight cross-breeze drift in px/s at `speed = 1`. */
  driftXPx: 11,
  /** Opacity range before depth/edge fade & twinkle. */
  baseAlpha: 0.22,
  alphaRange: 0.68,
  /** Normalized RGB [0..1] tint colors blended across particles. */
  primaryColor: [0.96, 0.99, 1.0], // crisp snow white
  secondaryColor: [0.68, 0.9, 1.0], // pale glacier blue
  accentColor: [0.0, 0.9, 1.0], // #00E5FF cyan ice accent
  /** How strongly `accentColor` blends into each particle (0..1). */
  accentMix: 0.36,
  /** Slower tumble so hexagonal crystals don't flicker. */
  rotateFactor: 0.4,
} as const;

export const SEASONAL_THEMES = {
  gradient: ["#C4B5FD", "#f9f8ff", "#d4c4ff"],
};
