import {
  BlurMask,
  Circle,
  Group,
  Line,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  RoundedRect,
  Skia,
  vec,
} from "@shopify/react-native-skia";

import { SEASONAL_PARTICLES } from "@constants/seasonalParticles";

export interface SpriteMeta {
  name: string;
  /** Spawn probability weight (defaults to 1). */
  weight?: number;
  /** Per-cell size multiplier (defaults to 1). */
  scaleMult?: number;
  /** Per-cell rotation multiplier (0 keeps lanterns/icons upright; defaults to 1). */
  rotateMult?: number;
}

export const SPRITE_SIZE = 64;
export const SPRITE_HALF = SPRITE_SIZE / 2;
export const SPRITE_VARIANTS = 4;

export const SPRITE_META: readonly SpriteMeta[] = [
  { name: "Bokeh Orb", weight: 1, scaleMult: 1, rotateMult: 0.3 },
  { name: "Snowflake", weight: 1, scaleMult: 1, rotateMult: 1 },
  { name: "Frost Dust", weight: 1, scaleMult: 0.9, rotateMult: 0 },
];

const SPRITE_CLIP_RECT = Skia.XYWHRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

const clampNonNegative = (value: number): number =>
  Number.isFinite(value) ? Math.max(0, value) : 0;

/**
 * Builds the 4-cell (256x64) white-luminance sprite sheet:
 *  - Cell 0: Bokeh Orb
 *  - Cell 1: Snowflake
 *  - Cell 2: Frost Dust
 *  - Cell 3: Dust
 *
 * Draw shapes in white — tint colors come from `SEASONAL_PARTICLES` via
 * `<Atlas colorBlendMode="modulate" />`.
 */
export function buildParticleSpriteSheet(
  haloBlur: number = SEASONAL_PARTICLES.haloBlur,
  crystalBlur: number = SEASONAL_PARTICLES.crystalBlur,
) {
  const safeHaloBlur = clampNonNegative(haloBlur);
  const safeCrystalBlur = clampNonNegative(crystalBlur);

  return (
    <Group>
      {/* Cell 0: Bokeh Orb */}
      <Group transform={[{ translateX: 0 }]} clip={SPRITE_CLIP_RECT}>
        <Group>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={24}>
            <RadialGradient
              c={vec(SPRITE_HALF, SPRITE_HALF)}
              r={24}
              colors={[
                "rgba(255,255,255,0.55)",
                "rgba(255,255,255,0.22)",
                "rgba(255,255,255,0.0)",
              ]}
              positions={[0, 0.55, 1]}
            />
          </Circle>
          <Circle
            cx={SPRITE_HALF}
            cy={SPRITE_HALF}
            r={14}
            style="stroke"
            strokeWidth={1.6}
            color="rgba(255,255,255,0.72)"
          >
            {safeCrystalBlur > 0 && <BlurMask blur={safeCrystalBlur} style="normal" />}
          </Circle>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={7}>
            <RadialGradient
              c={vec(29, 29)}
              r={8}
              colors={[
                "rgba(255,255,255,1.0)",
                "rgba(255,255,255,0.68)",
                "rgba(255,255,255,0.0)",
              ]}
              positions={[0, 0.45, 1]}
            />
          </Circle>
        </Group>
      </Group>

      {/* Cell 1: Snowflake */}
      <Group transform={[{ translateX: SPRITE_SIZE }]} clip={SPRITE_CLIP_RECT}>
        <Group>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={14} color="rgba(255,255,255,0.38)">
            {safeHaloBlur > 0 && <BlurMask blur={safeHaloBlur} style="normal" />}
          </Circle>
          <Path
            path="M32 10 L51 21 L51 43 L32 54 L13 43 L13 21 Z"
            style="stroke"
            strokeWidth={1.8}
            strokeJoin="round"
            color="rgba(255,255,255,0.9)"
          >
            {safeCrystalBlur > 0 && <BlurMask blur={safeCrystalBlur} style="normal" />}
          </Path>
          <Path
            path="M32 18 L44 25 L44 39 L32 46 L20 39 L20 25 Z"
            style="stroke"
            strokeWidth={1.2}
            strokeJoin="round"
            color="rgba(255,255,255,0.55)"
          />
          <Path
            path="M32 12 L32 52 M15 22 L49 42 M49 22 L15 42"
            style="stroke"
            strokeWidth={1.3}
            strokeCap="round"
            color="rgba(255,255,255,0.8)"
          />
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={4} color="#FFFFFF" />
        </Group>
      </Group>

      {/* Cell 2: Frost Dust */}
      <Group transform={[{ translateX: SPRITE_SIZE * 2 }]} clip={SPRITE_CLIP_RECT}>
        <Group>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={13} color="rgba(255,255,255,0.42)">
            {safeHaloBlur > 0 && <BlurMask blur={safeHaloBlur} style="normal" />}
          </Circle>
          <Path
            path="M32 6 L34.5 27.5 L54.5 19 L37 32 L54.5 45 L34.5 36.5 L32 58 L29.5 36.5 L9.5 45 L27 32 L9.5 19 L29.5 27.5 Z"
            color="rgba(255,255,255,0.92)"
          >
            {safeCrystalBlur > 0 && <BlurMask blur={safeCrystalBlur} style="normal" />}
          </Path>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={4.5} color="#FFFFFF" />
        </Group>
      </Group>

      {/* Cell 3: Dust */}
      <Group transform={[{ translateX: SPRITE_SIZE * 3 }]} clip={SPRITE_CLIP_RECT}>
        <Group>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={20}>
            <RadialGradient
              c={vec(SPRITE_HALF, SPRITE_HALF)}
              r={20}
              colors={[
                "rgba(255,255,255,0.92)",
                "rgba(255,255,255,0.34)",
                "rgba(255,255,255,0.0)",
              ]}
              positions={[0, 0.42, 1]}
            />
          </Circle>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={6} color="rgba(255,255,255,0.85)">
            {safeHaloBlur > 0 && <BlurMask blur={safeHaloBlur} style="normal" />}
          </Circle>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={2.5} color="#FFFFFF" />
        </Group>
      </Group>
    </Group>
  );
}

export const PARTICLE_SPRITE_SHEET = buildParticleSpriteSheet();
