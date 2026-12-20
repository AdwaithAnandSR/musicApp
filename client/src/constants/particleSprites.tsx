import {
  BlurMask,
  Circle,
  CornerPathEffect,
  DashPathEffect,
  DiscretePathEffect,
  Group,
  Line,
  LinearGradient,
  Oval,
  Paint,
  Path,
  RadialGradient,
  Rect,
  RoundedRect,
  Shadow,
  Skia,
  SweepGradient,
  TwoPointConicalGradient,
  vec,
} from "@shopify/react-native-skia";

import { SEASONAL_PARTICLES } from "@constants/seasonalParticles";

export interface SpriteMeta {
  name: string;
  weight?: number;
  scaleMult?: number;
  rotateMult?: number;
}

export const SPRITE_SIZE = 64;
export const SPRITE_HALF = SPRITE_SIZE / 2;
export const SPRITE_VARIANTS = 3;

export const SPRITE_META: readonly SpriteMeta[] = [
  { name: "Bokeh Orb", weight: 0.8, scaleMult: 0.45, rotateMult: 1.1 },
  { name: "Snowflake", weight: 1, scaleMult: 0.65, rotateMult: 1 },
  { name: "Frost Dust", weight: 1, scaleMult: 0.95, rotateMult: 0 },
];

const SPRITE_CLIP_RECT = Skia.XYWHRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

const clampNonNegative = (value: number): number =>
  Number.isFinite(value) ? Math.max(0, value) : 0;

const polar = (cx: number, cy: number, r: number, angleDeg: number) => {
  const rad = (angleDeg * Math.PI) / 180;
  return vec(cx + Math.cos(rad) * r, cy + Math.sin(rad) * r);
};

/**
 * Builds the 3-cell (192x64) sprite sheet:
 *  - Cell 0: Bokeh Orb
 *  - Cell 1: Snowflake
 *  - Cell 2: Frost Dust
 */
export function buildParticleSpriteSheet(
  haloBlur: number = SEASONAL_PARTICLES.haloBlur,
  crystalBlur: number = SEASONAL_PARTICLES.crystalBlur,
) {
  const safeHaloBlur = clampNonNegative(haloBlur);
  const safeCrystalBlur = clampNonNegative(crystalBlur);
  void polar;

  return (
    <Group>
      {/* Cell 0: Bokeh Orb */}
      <Group transform={[{ translateX: 0 }]} clip={SPRITE_CLIP_RECT}>
        <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={26}>
          <RadialGradient
            c={vec(SPRITE_HALF, SPRITE_HALF)}
            r={26}
            colors={[
              "rgba(255,255,255,0.45)",
              "rgba(255,255,255,0.18)",
              "rgba(255,255,255,0.0)",
            ]}
            positions={[0, 0.55, 1]}
          />
          {safeHaloBlur > 0 && <BlurMask blur={safeHaloBlur} style="normal" />}
        </Circle>
        <Circle
          cx={SPRITE_HALF}
          cy={SPRITE_HALF}
          r={14}
          style="stroke"
          strokeWidth={1.6}
          color="rgba(255,255,255,0.55)"
        >
          <BlurMask blur={1.5} style="normal" />
        </Circle>
        <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={5} color="#FFFFFF">
          <BlurMask blur={1.2} style="normal" />
        </Circle>
      </Group>

      {/* Cell 1: Snowflake */}
      <Group transform={[{ translateX: SPRITE_SIZE }]} clip={SPRITE_CLIP_RECT}>
        <Group origin={vec(SPRITE_HALF, SPRITE_HALF)}>
          <Path
            path="M32 7 L32 57 M10.35 19.5 L53.65 44.5 M53.65 19.5 L10.35 44.5"
            style="stroke"
            strokeWidth={1.9}
            strokeCap="round"
            color="rgba(255,255,255,0.95)"
          >
            {safeCrystalBlur > 0 && <BlurMask blur={safeCrystalBlur} style="normal" />}
          </Path>
          <Path
            path={[
              "M32 15 L26 10 M32 15 L38 10 M32 22 L27 18 M32 22 L37 18",
              "M32 49 L26 54 M32 49 L38 54 M32 42 L27 46 M32 42 L37 46",
              "M17.3 23.5 L11.5 22 M17.3 23.5 L16 17.5",
              "M46.7 40.5 L52.5 42 M46.7 40.5 L48 46.5",
              "M46.7 23.5 L52.5 22 M46.7 23.5 L48 17.5",
              "M17.3 40.5 L11.5 42 M17.3 40.5 L16 46.5",
            ].join(" ")}
            style="stroke"
            strokeWidth={1.45}
            strokeCap="round"
            color="rgba(255,255,255,0.9)"
          >
            {safeCrystalBlur > 0 && <BlurMask blur={safeCrystalBlur} style="normal" />}
          </Path>
          <Path
            path="M32 25 L38 28.5 L38 35.5 L32 39 L26 35.5 L26 28.5 Z"
            style="stroke"
            strokeWidth={1.3}
            strokeJoin="round"
            color="rgba(255,255,255,0.85)"
          >
            {safeCrystalBlur > 0 && <BlurMask blur={safeCrystalBlur} style="normal" />}
          </Path>
          <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={2.8} color="#FFFFFF">
            {safeCrystalBlur > 0 && <BlurMask blur={safeCrystalBlur} style="normal" />}
          </Circle>
        </Group>
      </Group>

      {/* Cell 2: Frost Dust */}
      <Group transform={[{ translateX: SPRITE_SIZE * 2 }]} clip={SPRITE_CLIP_RECT}>
        <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={18}>
          <RadialGradient
            c={vec(SPRITE_HALF, SPRITE_HALF)}
            r={18}
            colors={[
              "rgba(255,255,255,0.95)",
              "rgba(255,255,255,0.35)",
              "rgba(255,255,255,0.0)",
            ]}
            positions={[0, 0.42, 1]}
          />
          {safeHaloBlur > 0 && <BlurMask blur={safeHaloBlur} style="normal" />}
        </Circle>
      </Group>
    </Group>
  );
}

export const PARTICLE_SPRITE_SHEET = buildParticleSpriteSheet();
