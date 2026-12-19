import { Skia } from "@shopify/react-native-skia";
import type { SkRuntimeEffect } from "@shopify/react-native-skia";

import type {
  BuiltInShaderType,
  SeasonalShaderType,
} from "./seasonalThemeSchema";

/**
 * Standard uniform contract shared by all built-in seasonal SkSL shaders.
 * Future Phase 2 custom `skia.shaderSource` shaders may declare any subset of
 * these uniforms and will receive live Reanimated-driven values automatically.
 */
export const SUPPORTED_SHADER_UNIFORMS = new Set<string>([
  "uResolution",
  "uTime",
  "uWaveFreq",
  "uBlurAmount",
  "uChromaticAberration",
  "uColor0",
  "uColor1",
  "uColor2",
  "uAccent",
]);

const COMMON_SKSL_HEADER = `
uniform float2 uResolution;
uniform float uTime;
uniform float uWaveFreq;
uniform float uBlurAmount;
uniform float uChromaticAberration;
uniform float3 uColor0;
uniform float3 uColor1;
uniform float3 uColor2;
uniform float3 uAccent;

float hash21(float2 p) {
  p = fract(p * float2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;

/**
 * Winter Solstice aurora & deep-space atmospheric backdrop.
 * Features domain-warped undulating aurora ribbons, blur-controlled softness,
 * subtle chromatic channel split, soft vignette, and OLED anti-banding dither.
 */
const FLUID_AURORA_SNOW_SKSL = `${COMMON_SKSL_HEADER}
float auroraBand(float2 p, float t, float freq, float softness, float phase) {
  float waveA = sin(p.x * (1.8 + freq * 2.1) + t * 0.42 + phase);
  float waveB = sin(p.x * (3.4 + freq * 3.1) - t * 0.27 + phase * 1.7 + waveA * 0.55);
  float waveC = cos(p.x * (1.1 + freq * 1.4) + t * 0.19 - phase * 0.8);
  float center = 0.28 + 0.13 * waveA + 0.065 * waveB + 0.05 * waveC;
  float dist = abs(p.y - center);
  float width = 0.12 + softness * 0.19;
  float core = exp(-(dist * dist) / max(0.004, width * width * 0.36));
  float veil = 1.0 - smoothstep(0.0, width * 2.35, dist);
  return core * 0.65 + veil * 0.35;
}

half4 main(float2 fragCoord) {
  float2 res = max(uResolution, float2(1.0));
  float2 uv = fragCoord / res;
  float aspect = res.x / res.y;
  float2 p = float2((uv.x - 0.5) * aspect + 0.5, uv.y);

  float freq = clamp(uWaveFreq, 0.0, 4.0);
  float softness = clamp(uBlurAmount / 64.0, 0.0, 1.0);
  float chroma = clamp(uChromaticAberration, 0.0, 2.0) * 0.024;
  float t = uTime;

  // Multi-stop fluid vertical backdrop gradient
  float gWarp = 0.045 * sin(uv.x * 2.8 + t * 0.18);
  float gPos = clamp(uv.y + gWarp, 0.0, 1.0);
  float3 base = mix(uColor0, uColor1, smoothstep(0.0, 0.55, gPos));
  base = mix(base, uColor2, smoothstep(0.42, 1.0, gPos));

  // Dual aurora curtains with subtle chromatic dispersion
  float2 shiftR = float2(chroma, chroma * 0.35);
  float2 shiftB = float2(-chroma, -chroma * 0.35);

  float band1R = auroraBand(p + shiftR, t, freq, softness, 0.0);
  float band1G = auroraBand(p, t, freq, softness, 0.0);
  float band1B = auroraBand(p + shiftB, t, freq, softness, 0.0);

  float band2R = auroraBand(p + shiftR * 0.8 + float2(0.0, -0.09), t * 0.78, freq * 1.15, softness * 1.1, 2.3);
  float band2G = auroraBand(p + float2(0.0, -0.09), t * 0.78, freq * 1.15, softness * 1.1, 2.3);
  float band2B = auroraBand(p + shiftB * 0.8 + float2(0.0, -0.09), t * 0.78, freq * 1.15, softness * 1.1, 2.3);

  float verticalMask = (1.0 - smoothstep(0.18, 0.92, uv.y)) * smoothstep(-0.08, 0.14, uv.y);
  float3 shimmerTint = mix(uAccent, float3(0.48, 0.35, 1.0), 0.32 + 0.18 * sin(p.x * 1.7 + t * 0.25));

  float3 auroraA = float3(band1R, band1G, band1B) * uAccent;
  float3 auroraB = float3(band2R, band2G, band2B) * shimmerTint;

  float3 col = base + (auroraA * 0.28 + auroraB * 0.22) * verticalMask;

  // Soft upper atmospheric bloom
  float2 glowCenter = float2(0.5 + 0.18 * sin(t * 0.16), 0.24 + 0.05 * cos(t * 0.21));
  float glowDist = length(float2((uv.x - glowCenter.x) * aspect, uv.y - glowCenter.y));
  float glowRadius = 0.52 + softness * 0.48;
  float halo = 1.0 - smoothstep(0.0, glowRadius, glowDist);
  col += uAccent * halo * halo * 0.11;

  // Delicate vignette keeps UI contrast crisp
  float2 centered = uv - 0.5;
  float vig = 1.0 - smoothstep(0.28, 0.95, dot(centered, centered) * 1.45);
  col *= mix(0.72, 1.0, vig);

  // Subtle dither eliminates 8-bit dark gradient banding
  col += (hash21(fragCoord + fract(t * 0.07)) - 0.5) * 0.004;

  return half4(half3(clamp(col, 0.0, 1.0)), 1.0);
}
`;

/**
 * Spring breeze atmospheric backdrop with sunlit diagonal haze bands.
 */
const SPRING_PETALS_SKSL = `${COMMON_SKSL_HEADER}
float hazeWave(float2 p, float t, float freq, float softness, float offset) {
  float diag = p.x * 0.65 + p.y * 0.55;
  float ripple = 0.09 * sin(p.y * (2.6 + freq * 2.2) + t * 0.36 + offset);
  float d = abs(fract(diag * (0.75 + freq * 0.25) + ripple - t * 0.03) - 0.5);
  float width = 0.14 + softness * 0.22;
  return 1.0 - smoothstep(0.0, width, d);
}

half4 main(float2 fragCoord) {
  float2 res = max(uResolution, float2(1.0));
  float2 uv = fragCoord / res;
  float aspect = res.x / res.y;
  float2 p = float2((uv.x - 0.5) * aspect + 0.5, uv.y);

  float freq = clamp(uWaveFreq, 0.0, 4.0);
  float softness = clamp(uBlurAmount / 64.0, 0.0, 1.0);
  float chroma = clamp(uChromaticAberration, 0.0, 2.0) * 0.022;
  float t = uTime;

  float gPos = clamp(uv.y + 0.04 * cos(uv.x * 2.4 - t * 0.2), 0.0, 1.0);
  float3 base = mix(uColor0, uColor1, smoothstep(0.0, 0.52, gPos));
  base = mix(base, uColor2, smoothstep(0.4, 1.0, gPos));

  float hR = hazeWave(p + float2(chroma, 0.0), t, freq, softness, 0.0);
  float hG = hazeWave(p, t, freq, softness, 0.0);
  float hB = hazeWave(p - float2(chroma, 0.0), t, freq, softness, 0.0);

  float3 haze = float3(hR, hG, hB) * mix(uAccent, float3(1.0, 0.88, 0.94), 0.38);
  float3 col = base + haze * 0.16;

  float2 orbA = float2(0.28 + 0.14 * sin(t * 0.18), 0.28 + 0.08 * cos(t * 0.22));
  float2 orbB = float2(0.74 + 0.12 * cos(t * 0.15), 0.66 + 0.09 * sin(t * 0.19));
  float r = 0.45 + softness * 0.42;
  float gA = 1.0 - smoothstep(0.0, r, length(float2((uv.x - orbA.x) * aspect, uv.y - orbA.y)));
  float gB = 1.0 - smoothstep(0.0, r * 1.1, length(float2((uv.x - orbB.x) * aspect, uv.y - orbB.y)));

  col += uAccent * (gA * gA * 0.18 + gB * gB * 0.14);
  col += (hash21(fragCoord + fract(t * 0.05)) - 0.5) * 0.004;

  return half4(half3(clamp(col, 0.0, 1.0)), 1.0);
}
`;

/**
 * Summer twilight horizon glow with slow rising thermal waves.
 */
const SUMMER_EMBER_SKSL = `${COMMON_SKSL_HEADER}
float thermalWave(float2 p, float t, float freq, float softness, float phase) {
  float xWave = sin(p.x * (2.2 + freq * 2.4) + t * 0.45 + phase) * 0.08;
  float rise = 0.72 + xWave + 0.05 * cos(p.x * 4.1 - t * 0.3 + phase * 1.4);
  float dist = abs(p.y - rise);
  float width = 0.16 + softness * 0.24;
  return exp(-(dist * dist) / max(0.006, width * width * 0.45));
}

half4 main(float2 fragCoord) {
  float2 res = max(uResolution, float2(1.0));
  float2 uv = fragCoord / res;
  float aspect = res.x / res.y;
  float2 p = float2((uv.x - 0.5) * aspect + 0.5, uv.y);

  float freq = clamp(uWaveFreq, 0.0, 4.0);
  float softness = clamp(uBlurAmount / 64.0, 0.0, 1.0);
  float chroma = clamp(uChromaticAberration, 0.0, 2.0) * 0.025;
  float t = uTime;

  float3 base = mix(uColor0, uColor1, smoothstep(0.0, 0.58, uv.y));
  base = mix(base, uColor2, smoothstep(0.45, 1.0, uv.y));

  float wR = thermalWave(p + float2(chroma, -chroma * 0.4), t, freq, softness, 0.0);
  float wG = thermalWave(p, t, freq, softness, 0.0);
  float wB = thermalWave(p - float2(chroma, -chroma * 0.4), t, freq, softness, 0.0);

  float horizonGlow = smoothstep(0.2, 1.0, uv.y);
  float3 emberTint = mix(uAccent, float3(1.0, 0.48, 0.16), 0.35);
  float3 col = base + float3(wR, wG, wB) * emberTint * 0.28;
  col += uAccent * horizonGlow * horizonGlow * (0.14 + softness * 0.08);
  col += (hash21(fragCoord + fract(t * 0.09)) - 0.5) * 0.004;

  return half4(half3(clamp(col, 0.0, 1.0)), 1.0);
}
`;

/**
 * Autumn twilight wind-swept sweeping light ribbons.
 */
const AUTUMN_DRIFT_SKSL = `${COMMON_SKSL_HEADER}
float windRibbon(float2 p, float t, float freq, float softness, float phase) {
  float sweep = 0.5 + 0.16 * sin(p.x * (1.5 + freq * 1.9) - t * 0.32 + phase)
                    + 0.07 * sin(p.y * 3.0 + t * 0.21 + phase * 1.3);
  float dist = abs(p.y - sweep);
  float width = 0.13 + softness * 0.21;
  return 1.0 - smoothstep(0.0, width * 2.0, dist);
}

half4 main(float2 fragCoord) {
  float2 res = max(uResolution, float2(1.0));
  float2 uv = fragCoord / res;
  float aspect = res.x / res.y;
  float2 p = float2((uv.x - 0.5) * aspect + 0.5, uv.y);

  float freq = clamp(uWaveFreq, 0.0, 4.0);
  float softness = clamp(uBlurAmount / 64.0, 0.0, 1.0);
  float chroma = clamp(uChromaticAberration, 0.0, 2.0) * 0.022;
  float t = uTime;

  float3 base = mix(uColor0, uColor1, smoothstep(0.0, 0.55, uv.y));
  base = mix(base, uColor2, smoothstep(0.45, 1.0, uv.y));

  float r1 = windRibbon(p + float2(chroma, 0.0), t, freq, softness, 0.4);
  float g1 = windRibbon(p, t, freq, softness, 0.4);
  float b1 = windRibbon(p - float2(chroma, 0.0), t, freq, softness, 0.4);

  float r2 = windRibbon(p + float2(0.0, -0.18), t * 0.72, freq * 1.2, softness, 2.6);
  float3 tint = mix(uAccent, float3(0.95, 0.58, 0.26), 0.4);

  float3 col = base + float3(r1, g1, b1) * uAccent * 0.18 + tint * r2 * 0.12;
  float vig = 1.0 - smoothstep(0.28, 0.98, dot(uv - 0.5, uv - 0.5) * 1.4);
  col *= mix(0.75, 1.0, vig);
  col += (hash21(fragCoord + fract(t * 0.06)) - 0.5) * 0.004;

  return half4(half3(clamp(col, 0.0, 1.0)), 1.0);
}
`;

export const BUILT_IN_SEASONAL_SHADERS: Record<BuiltInShaderType, string> = {
  fluid_aurora_snow: FLUID_AURORA_SNOW_SKSL,
  spring_petals: SPRING_PETALS_SKSL,
  summer_ember: SUMMER_EMBER_SKSL,
  autumn_drift: AUTUMN_DRIFT_SKSL,
};

/**
 * Resolves the active SkSL source string from theme config.
 * Explicit `customSource` wins over built-in lookup by `shaderType`.
 */
export function resolveSeasonalShaderSource(
  shaderType: SeasonalShaderType,
  customSource?: string,
): string {
  if (typeof customSource === "string" && customSource.trim().length > 0) {
    return customSource;
  }

  if (
    Object.prototype.hasOwnProperty.call(BUILT_IN_SEASONAL_SHADERS, shaderType)
  ) {
    return BUILT_IN_SEASONAL_SHADERS[shaderType as BuiltInShaderType];
  }

  const normalized = shaderType.toLowerCase();
  if (
    normalized.includes("petal") ||
    normalized.includes("spring") ||
    normalized.includes("sakura")
  ) {
    return BUILT_IN_SEASONAL_SHADERS.spring_petals;
  }
  if (
    normalized.includes("ember") ||
    normalized.includes("summer") ||
    normalized.includes("solar")
  ) {
    return BUILT_IN_SEASONAL_SHADERS.summer_ember;
  }
  if (
    normalized.includes("autumn") ||
    normalized.includes("fall") ||
    normalized.includes("leaf")
  ) {
    return BUILT_IN_SEASONAL_SHADERS.autumn_drift;
  }

  return BUILT_IN_SEASONAL_SHADERS.fluid_aurora_snow;
}

function validateUniformContract(effect: SkRuntimeEffect): string | null {
  const count = effect.getUniformCount();
  for (let i = 0; i < count; i += 1) {
    const name = effect.getUniformName(i);
    if (!SUPPORTED_SHADER_UNIFORMS.has(name)) {
      return name;
    }
  }
  return null;
}

/**
 * Compiles a SkSL shader source with `Skia.RuntimeEffect.Make`, validating its
 * uniform contract and falling back to the default built-in shader if a
 * dynamic JSON shader fails to compile or requests unsupported uniforms.
 */
export function compileSeasonalShader(
  source: string,
  fallbackSource: string = BUILT_IN_SEASONAL_SHADERS.fluid_aurora_snow,
): SkRuntimeEffect | null {
  const tryCompile = (sksl: string): SkRuntimeEffect | null => {
    try {
      const effect = Skia.RuntimeEffect.Make(sksl);
      if (!effect) return null;

      const unsupportedUniform = validateUniformContract(effect);
      if (unsupportedUniform !== null) {
        console.warn(
          `[SeasonalShaders] Shader declares unsupported uniform "${unsupportedUniform}". Falling back.`,
        );
        return null;
      }

      return effect;
    } catch (error) {
      console.warn("[SeasonalShaders] Failed to compile SkSL shader:", error);
      return null;
    }
  };

  const primary = tryCompile(source);
  if (primary) return primary;

  if (source !== fallbackSource) {
    return tryCompile(fallbackSource);
  }

  return null;
}
