/**
 * Extensible Phase 1 schema & defensive parser for dynamic seasonal theme JSON.
 *
 * Pure TypeScript (no React Native or Skia runtime imports) so it stays
 * easy to validate, reuse across future Phase 2 UI modules, and unit test.
 */

export type BuiltInShaderType =
  | "fluid_aurora_snow"
  | "spring_petals"
  | "summer_ember"
  | "autumn_drift";

/** Open union so remote/future configs can introduce new shader identifiers. */
export type SeasonalShaderType = BuiltInShaderType | (string & {});

export type ParticlePreset = "snow" | "petals" | "embers" | "leaves";

export type RGBTuple = [number, number, number];
export type RGBATuple = [number, number, number, number];

export interface SeasonalThemeColors {
  background: string;
  surface: string;
  accent: string;
  accentGlow: string;
  textPrimary: string;
  textSecondary: string;
  /** At least 3 stops used by the SkSL backdrop shader & gradients. */
  gradient: [string, string, string, ...string[]];
}

export interface SeasonalSkiaConfig {
  shaderType: SeasonalShaderType;
  /** Optional custom SkSL fragment shader source for future dynamic configs. */
  shaderSource?: string;
  /** Optional explicit override; otherwise derived from `shaderType`. */
  particlePreset?: ParticlePreset;
  /** Optional tint override for particles; defaults to preset-tuned palette. */
  particleColor?: string;
  particleCount: number;
  particleSpeed: number;
  waveFrequency: number;
  blurAmount: number;
  chromaticAberration: number;
}

export interface SeasonalSpringConfig {
  damping: number;
  stiffness: number;
  mass: number;
  overshootClamping?: boolean;
  restDisplacementThreshold?: number;
  restSpeedThreshold?: number;
}

export interface SeasonalReanimatedConfig {
  springConfig: SeasonalSpringConfig;
}

export interface SeasonalThemeConfig {
  themeName: string;
  version: string;
  colors: SeasonalThemeColors;
  skia: SeasonalSkiaConfig;
  reanimated: SeasonalReanimatedConfig;
  /**
   * Preserves unknown top-level keys from future Phase 2 JSON schemas
   * without failing Phase 1 validation.
   */
  extensions?: Record<string, unknown>;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

export interface ThemeParseResult {
  config: SeasonalThemeConfig;
  usedFallback: boolean;
  warnings: string[];
}

export const DEFAULT_SEASONAL_THEME: SeasonalThemeConfig = {
  themeName: "Solstice Winter '26",
  version: "1.4.2",
  colors: {
    background: "#0B0E14",
    surface: "rgba(20, 26, 38, 0.7)",
    accent: "#00E5FF",
    accentGlow: "#00E5FF40",
    textPrimary: "#FFFFFF",
    textSecondary: "#8E9AA8",
    gradient: ["#0B0E14", "#121A2E", "#061A29"],
  },
  skia: {
    shaderType: "fluid_aurora_snow",
    particleCount: 120,
    particleSpeed: 0.4,
    waveFrequency: 0.68,
    blurAmount: 24,
    chromaticAberration: 0.25,
  },
  reanimated: {
    springConfig: {
      damping: 15,
      stiffness: 110,
      mass: 0.8,
    },
  },
};

export const PARTICLE_LIMITS = {
  minCount: 0,
  maxCount: 300,
  minSpeed: 0,
  maxSpeed: 4,
  minWaveFrequency: 0,
  maxWaveFrequency: 4,
  minBlurAmount: 0,
  maxBlurAmount: 64,
  minChromaticAberration: 0,
  maxChromaticAberration: 2,
} as const;

const KNOWN_TOP_LEVEL_KEYS = new Set([
  "themeName",
  "version",
  "colors",
  "skia",
  "reanimated",
]);

const VALID_PARTICLE_PRESETS = new Set<ParticlePreset>([
  "snow",
  "petals",
  "embers",
  "leaves",
]);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const clampNumber = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const readString = (
  value: unknown,
  fallback: string,
  fieldPath: string,
  warnings: string[],
): string => {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }
  if (value !== undefined) {
    warnings.push(`Invalid string at "${fieldPath}", using fallback.`);
  }
  return fallback;
};

const readColorString = (
  value: unknown,
  fallback: string,
  fieldPath: string,
  warnings: string[],
): string => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (parseColorToRGBA(trimmed) !== null) {
      return trimmed;
    }
  }
  if (value !== undefined) {
    warnings.push(`Invalid color at "${fieldPath}", using fallback.`);
  }
  return fallback;
};

const readClampedNumber = (
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  fieldPath: string,
  warnings: string[],
): number => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return clampNumber(value, min, max);
  }
  if (value !== undefined) {
    warnings.push(`Invalid number at "${fieldPath}", using fallback.`);
  }
  return clampNumber(fallback, min, max);
};

const readGradient = (
  value: unknown,
  fallback: [string, string, string, ...string[]],
  warnings: string[],
): [string, string, string, ...string[]] => {
  if (Array.isArray(value) && value.length > 0) {
    const validColors = value.filter(
      (entry): entry is string =>
        typeof entry === "string" && parseColorToRGBA(entry.trim()) !== null,
    ).map((entry) => entry.trim());

    if (validColors.length >= 3) {
      return validColors as [string, string, string, ...string[]];
    }
    if (validColors.length === 2) {
      return [validColors[0], validColors[1], fallback[2]];
    }
    if (validColors.length === 1) {
      return [validColors[0], validColors[0], validColors[0]];
    }
  }
  if (value !== undefined) {
    warnings.push('Invalid array at "colors.gradient", using fallback.');
  }
  return [...fallback] as [string, string, string, ...string[]];
};

const normalizeHexByte = (chunk: string): number | null => {
  const parsed = Number.parseInt(chunk, 16);
  return Number.isFinite(parsed) ? parsed / 255 : null;
};

/**
 * Parses `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`, `rgb(...)`, or `rgba(...)`
 * into normalized floating-point RGBA `[0..1]`. Returns `null` if invalid.
 */
export function parseColorToRGBA(color: string): RGBATuple | null {
  const trimmed = color.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("#")) {
    const hex = trimmed.slice(1);
    if (!/^[0-9a-fA-F]+$/.test(hex)) return null;

    if (hex.length === 3 || hex.length === 4) {
      const r = normalizeHexByte(hex[0] + hex[0]);
      const g = normalizeHexByte(hex[1] + hex[1]);
      const b = normalizeHexByte(hex[2] + hex[2]);
      const a = hex.length === 4 ? normalizeHexByte(hex[3] + hex[3]) : 1;
      if (r === null || g === null || b === null || a === null) return null;
      return [r, g, b, a];
    }

    if (hex.length === 6 || hex.length === 8) {
      const r = normalizeHexByte(hex.slice(0, 2));
      const g = normalizeHexByte(hex.slice(2, 4));
      const b = normalizeHexByte(hex.slice(4, 6));
      const a = hex.length === 8 ? normalizeHexByte(hex.slice(6, 8)) : 1;
      if (r === null || g === null || b === null || a === null) return null;
      return [r, g, b, a];
    }

    return null;
  }

  const rgbMatch = trimmed.match(
    /^rgba?\(\s*([0-9.]+%?)\s*,\s*([0-9.]+%?)\s*,\s*([0-9.]+%?)(?:\s*,\s*([0-9.]+%?))?\s*\)$/i,
  );
  if (!rgbMatch) return null;

  const parseChannel = (raw: string): number | null => {
    const isPercent = raw.endsWith("%");
    const num = Number.parseFloat(isPercent ? raw.slice(0, -1) : raw);
    if (!Number.isFinite(num)) return null;
    return clampNumber(isPercent ? num / 100 : num / 255, 0, 1);
  };

  const r = parseChannel(rgbMatch[1]);
  const g = parseChannel(rgbMatch[2]);
  const b = parseChannel(rgbMatch[3]);
  if (r === null || g === null || b === null) return null;

  let a = 1;
  if (rgbMatch[4] !== undefined) {
    const rawAlpha = rgbMatch[4];
    const isPercent = rawAlpha.endsWith("%");
    const num = Number.parseFloat(
      isPercent ? rawAlpha.slice(0, -1) : rawAlpha,
    );
    if (!Number.isFinite(num)) return null;
    a = clampNumber(isPercent ? num / 100 : num, 0, 1);
  }

  return [r, g, b, a];
}

export function createColorTuple(
  color: string,
  fallback: RGBTuple = [0, 0, 0],
): RGBTuple {
  const rgba = parseColorToRGBA(color);
  return rgba ? [rgba[0], rgba[1], rgba[2]] : fallback;
}

/**
 * Infers a particle preset from `shaderType` so JSON configs only need to set
 * `shaderType` unless they want to explicitly override `particlePreset`.
 */
export function resolveParticlePreset(
  shaderType: SeasonalShaderType,
  explicitPreset?: ParticlePreset,
): ParticlePreset {
  if (explicitPreset && VALID_PARTICLE_PRESETS.has(explicitPreset)) {
    return explicitPreset;
  }

  const normalized = shaderType.toLowerCase();
  if (
    normalized.includes("petal") ||
    normalized.includes("spring") ||
    normalized.includes("sakura") ||
    normalized.includes("blossom")
  ) {
    return "petals";
  }
  if (
    normalized.includes("ember") ||
    normalized.includes("summer") ||
    normalized.includes("firefly") ||
    normalized.includes("solar")
  ) {
    return "embers";
  }
  if (
    normalized.includes("autumn") ||
    normalized.includes("fall") ||
    normalized.includes("leaf") ||
    normalized.includes("leaves")
  ) {
    return "leaves";
  }
  return "snow";
}

/**
 * Parses a JSON string or raw object into a normalized `SeasonalThemeConfig`.
 * Never throws: invalid fields fall back safely and emit descriptive warnings.
 */
export function parseSeasonalTheme(
  input: unknown,
  fallback: SeasonalThemeConfig = DEFAULT_SEASONAL_THEME,
): ThemeParseResult {
  const warnings: string[] = [];
  let raw: unknown = input;

  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch (error) {
      warnings.push(
        `Failed to parse theme JSON string: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return { config: fallback, usedFallback: true, warnings };
    }
  }

  if (!isPlainObject(raw)) {
    warnings.push("Theme config root must be a JSON object.");
    return { config: fallback, usedFallback: true, warnings };
  }

  const rawColors = isPlainObject(raw.colors) ? raw.colors : {};
  if (raw.colors !== undefined && !isPlainObject(raw.colors)) {
    warnings.push('Invalid object at "colors", using fallback colors.');
  }

  const rawSkia = isPlainObject(raw.skia) ? raw.skia : {};
  if (raw.skia !== undefined && !isPlainObject(raw.skia)) {
    warnings.push('Invalid object at "skia", using fallback Skia settings.');
  }

  const rawReanimated = isPlainObject(raw.reanimated) ? raw.reanimated : {};
  if (raw.reanimated !== undefined && !isPlainObject(raw.reanimated)) {
    warnings.push(
      'Invalid object at "reanimated", using fallback Reanimated settings.',
    );
  }

  const rawSpring = isPlainObject(rawReanimated.springConfig)
    ? rawReanimated.springConfig
    : {};
  if (
    rawReanimated.springConfig !== undefined &&
    !isPlainObject(rawReanimated.springConfig)
  ) {
    warnings.push(
      'Invalid object at "reanimated.springConfig", using fallback spring.',
    );
  }

  let particlePreset = fallback.skia.particlePreset;
  if (rawSkia.particlePreset !== undefined) {
    if (
      typeof rawSkia.particlePreset === "string" &&
      VALID_PARTICLE_PRESETS.has(rawSkia.particlePreset as ParticlePreset)
    ) {
      particlePreset = rawSkia.particlePreset as ParticlePreset;
    } else {
      warnings.push(
        'Invalid "skia.particlePreset", deriving preset from shaderType.',
      );
    }
  }

  let shaderSource = fallback.skia.shaderSource;
  if (rawSkia.shaderSource !== undefined) {
    if (
      typeof rawSkia.shaderSource === "string" &&
      rawSkia.shaderSource.trim().length > 0
    ) {
      shaderSource = rawSkia.shaderSource;
    } else {
      warnings.push('Invalid string at "skia.shaderSource", ignoring.');
    }
  }

  let particleColor = fallback.skia.particleColor;
  if (rawSkia.particleColor !== undefined) {
    if (
      typeof rawSkia.particleColor === "string" &&
      parseColorToRGBA(rawSkia.particleColor.trim()) !== null
    ) {
      particleColor = rawSkia.particleColor.trim();
    } else {
      warnings.push('Invalid color at "skia.particleColor", ignoring.');
    }
  }

  const extensions: Record<string, unknown> = {
    ...(fallback.extensions ?? {}),
  };
  for (const key of Object.keys(raw)) {
    if (!KNOWN_TOP_LEVEL_KEYS.has(key)) {
      extensions[key] = raw[key];
    }
  }

  const config: SeasonalThemeConfig = {
    themeName: readString(raw.themeName, fallback.themeName, "themeName", warnings),
    version: readString(raw.version, fallback.version, "version", warnings),
    colors: {
      background: readColorString(
        rawColors.background,
        fallback.colors.background,
        "colors.background",
        warnings,
      ),
      surface: readColorString(
        rawColors.surface,
        fallback.colors.surface,
        "colors.surface",
        warnings,
      ),
      accent: readColorString(
        rawColors.accent,
        fallback.colors.accent,
        "colors.accent",
        warnings,
      ),
      accentGlow: readColorString(
        rawColors.accentGlow,
        fallback.colors.accentGlow,
        "colors.accentGlow",
        warnings,
      ),
      textPrimary: readColorString(
        rawColors.textPrimary,
        fallback.colors.textPrimary,
        "colors.textPrimary",
        warnings,
      ),
      textSecondary: readColorString(
        rawColors.textSecondary,
        fallback.colors.textSecondary,
        "colors.textSecondary",
        warnings,
      ),
      gradient: readGradient(
        rawColors.gradient,
        fallback.colors.gradient,
        warnings,
      ),
    },
    skia: {
      shaderType: readString(
        rawSkia.shaderType,
        fallback.skia.shaderType,
        "skia.shaderType",
        warnings,
      ),
      ...(shaderSource ? { shaderSource } : {}),
      ...(particlePreset ? { particlePreset } : {}),
      ...(particleColor ? { particleColor } : {}),
      particleCount: Math.round(
        readClampedNumber(
          rawSkia.particleCount,
          fallback.skia.particleCount,
          PARTICLE_LIMITS.minCount,
          PARTICLE_LIMITS.maxCount,
          "skia.particleCount",
          warnings,
        ),
      ),
      particleSpeed: readClampedNumber(
        rawSkia.particleSpeed,
        fallback.skia.particleSpeed,
        PARTICLE_LIMITS.minSpeed,
        PARTICLE_LIMITS.maxSpeed,
        "skia.particleSpeed",
        warnings,
      ),
      waveFrequency: readClampedNumber(
        rawSkia.waveFrequency,
        fallback.skia.waveFrequency,
        PARTICLE_LIMITS.minWaveFrequency,
        PARTICLE_LIMITS.maxWaveFrequency,
        "skia.waveFrequency",
        warnings,
      ),
      blurAmount: readClampedNumber(
        rawSkia.blurAmount,
        fallback.skia.blurAmount,
        PARTICLE_LIMITS.minBlurAmount,
        PARTICLE_LIMITS.maxBlurAmount,
        "skia.blurAmount",
        warnings,
      ),
      chromaticAberration: readClampedNumber(
        rawSkia.chromaticAberration,
        fallback.skia.chromaticAberration,
        PARTICLE_LIMITS.minChromaticAberration,
        PARTICLE_LIMITS.maxChromaticAberration,
        "skia.chromaticAberration",
        warnings,
      ),
    },
    reanimated: {
      springConfig: {
        damping: readClampedNumber(
          rawSpring.damping,
          fallback.reanimated.springConfig.damping,
          1,
          200,
          "reanimated.springConfig.damping",
          warnings,
        ),
        stiffness: readClampedNumber(
          rawSpring.stiffness,
          fallback.reanimated.springConfig.stiffness,
          1,
          1000,
          "reanimated.springConfig.stiffness",
          warnings,
        ),
        mass: readClampedNumber(
          rawSpring.mass,
          fallback.reanimated.springConfig.mass,
          0.1,
          20,
          "reanimated.springConfig.mass",
          warnings,
        ),
        ...(typeof rawSpring.overshootClamping === "boolean"
          ? { overshootClamping: rawSpring.overshootClamping }
          : fallback.reanimated.springConfig.overshootClamping !== undefined
            ? {
                overshootClamping:
                  fallback.reanimated.springConfig.overshootClamping,
              }
            : {}),
        ...(typeof rawSpring.restDisplacementThreshold === "number" &&
        Number.isFinite(rawSpring.restDisplacementThreshold)
          ? {
              restDisplacementThreshold: Math.max(
                0.0001,
                rawSpring.restDisplacementThreshold,
              ),
            }
          : {}),
        ...(typeof rawSpring.restSpeedThreshold === "number" &&
        Number.isFinite(rawSpring.restSpeedThreshold)
          ? { restSpeedThreshold: Math.max(0.0001, rawSpring.restSpeedThreshold) }
          : {}),
      },
    },
    ...(Object.keys(extensions).length > 0 ? { extensions } : {}),
  };

  return { config, usedFallback: false, warnings };
}

/**
 * Deep-merges a partial seasonal theme override into a base config and
 * re-validates all fields against the schema.
 */
export function mergeSeasonalTheme(
  base: SeasonalThemeConfig,
  partial: DeepPartial<SeasonalThemeConfig>,
): ThemeParseResult {
  const { extensions: baseExtensions, ...baseRest } = base;
  const { extensions: partialExtensions, ...partialRest } = partial;

  const merged = {
    ...(baseExtensions ?? {}),
    ...baseRest,
    ...partialRest,
    ...(isPlainObject(partialExtensions) ? partialExtensions : {}),
    colors: {
      ...base.colors,
      ...(isPlainObject(partial.colors) ? partial.colors : {}),
    },
    skia: {
      ...base.skia,
      ...(isPlainObject(partial.skia) ? partial.skia : {}),
    },
    reanimated: {
      ...base.reanimated,
      ...(isPlainObject(partial.reanimated) ? partial.reanimated : {}),
      springConfig: {
        ...base.reanimated.springConfig,
        ...(isPlainObject(partial.reanimated) &&
        isPlainObject(partial.reanimated.springConfig)
          ? partial.reanimated.springConfig
          : {}),
      },
    },
  };

  return parseSeasonalTheme(merged, base);
}
