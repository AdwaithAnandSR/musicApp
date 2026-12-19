/**
 * Constants for the active seasonal particle effect (snow).
 * Edit values here to tune density, speed, sway, blur, or color tint.
 */
export const SEASONAL_PARTICLES = {
  /** Default number of particles (can be overridden per screen via `count`). */
  count: 120,
  /**
   * Playback speed multiplier (`>= 0`).
   * `0` = frozen, `0.5` = slow, `1` = normal (~50 px/s base fall), `2` = 2x faster.
   */
  speed: 0.5,
  /** Side-to-side sway frequency multiplier. */
  swayFrequency: 1.06,
  /** Blur radii (px) for the pre-rendered snow sprites. */
  haloBlur: 4.4,
  crystalBlur: 1.0,
  /** Size range as a scale factor of the 64px sprite sheet. */
  baseScale: 0.14,
  scaleRange: 0.34,
  /** Base downward velocity in px/s at `speed = 1`. */
  baseSpeedPx: 50,
  /** Base horizontal wind drift in px/s at `speed = 1`. */
  driftXPx: 8,
  /** Opacity range before depth/edge fade & twinkle. */
  baseAlpha: 0.24,
  alphaRange: 0.62,
  /** Normalized RGB [0..1] tint colors blended across particles. */
  primaryColor: [0.95, 0.98, 1.0], // icy white
  secondaryColor: [0.76, 0.93, 1.0], // pale frost blue
  accentColor: [0.0, 0.9, 1.0], // #00E5FF cyan accent
  /** How strongly `accentColor` blends into each particle (0..1). */
  accentMix: 0.32,
  /** Spin speed multiplier. */
  rotateFactor: 0.55,
} as const;
