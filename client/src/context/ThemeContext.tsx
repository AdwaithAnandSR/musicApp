import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AccessibilityInfo } from "react-native";

import defaultSeasonalThemeJson from "@constants/seasonal_theme.json";
import { resolveSeasonalShaderSource } from "@constants/seasonalShaders";
import {
  DEFAULT_SEASONAL_THEME,
  mergeSeasonalTheme,
  parseSeasonalTheme,
  resolveParticlePreset,
} from "@constants/seasonalThemeSchema";
import type {
  DeepPartial,
  ParticlePreset,
  SeasonalReanimatedConfig,
  SeasonalSkiaConfig,
  SeasonalSpringConfig,
  SeasonalThemeColors,
  SeasonalThemeConfig,
} from "@constants/seasonalThemeSchema";
import { storage } from "@services/storage.js";

export type {
  DeepPartial,
  ParticlePreset,
  SeasonalReanimatedConfig,
  SeasonalSkiaConfig,
  SeasonalSpringConfig,
  SeasonalThemeColors,
  SeasonalThemeConfig,
};

export const THEME_STORAGE_KEY = "seasonal_theme_config_v1";
export const PARTICLES_ENABLED_STORAGE_KEY =
  "seasonal_theme_particles_enabled_v1";

export interface ThemeApplyOptions {
  /** Persist this override in MMKV across cold launches (default: true). */
  persist?: boolean;
}

export interface ThemeLoadUrlOptions extends ThemeApplyOptions {
  signal?: AbortSignal;
}

export interface ThemeUpdateResult {
  ok: boolean;
  config: SeasonalThemeConfig;
  warnings: string[];
}

export interface ThemeContextValue {
  /** Full parsed & normalized theme configuration. */
  theme: SeasonalThemeConfig;
  /** Convenience shortcuts into the active theme config. */
  colors: SeasonalThemeColors;
  skia: SeasonalSkiaConfig;
  reanimated: SeasonalReanimatedConfig;
  springConfig: SeasonalSpringConfig;
  /** Particle geometry preset derived from `skia.particlePreset` or `shaderType`. */
  particlePreset: ParticlePreset;
  /** Active SkSL fragment shader source string. */
  shaderSource: string;
  /** True when the bundled default seasonal theme is active. */
  isDefaultTheme: boolean;
  /** True while fetching a remote theme config via `loadThemeFromUrl`. */
  isLoading: boolean;
  /** Non-fatal error from the most recent parse or remote fetch attempt. */
  error: string | null;
  /** Validation warnings emitted while parsing the active theme config. */
  warnings: string[];
  /** User/app toggle for the seasonal Skia particle layer. */
  particlesEnabled: boolean;
  /** Mirrors OS accessibility "Reduce Motion" preference. */
  reduceMotion: boolean;
  /** Parses and applies a JSON string or config object dynamically. */
  applyThemeJson: (
    jsonOrObject: string | Record<string, unknown>,
    options?: ThemeApplyOptions,
  ) => ThemeUpdateResult;
  /** Deep-merges a partial theme patch into the currently active config. */
  mergeThemeConfig: (
    partial: DeepPartial<SeasonalThemeConfig>,
    options?: ThemeApplyOptions,
  ) => ThemeUpdateResult;
  /** Fetches, validates, and applies a seasonal theme JSON from a URL. */
  loadThemeFromUrl: (
    url: string,
    options?: ThemeLoadUrlOptions,
  ) => Promise<ThemeUpdateResult>;
  /** Clears any persisted override and reverts to the bundled seasonal theme. */
  resetTheme: () => void;
  /** Enables or disables seasonal particle rendering (persisted in MMKV). */
  setParticlesEnabled: (enabled: boolean) => void;
}

export interface ThemeProviderProps {
  children: React.ReactNode;
  /** Optional bundled/override config used instead of `seasonal_theme.json`. */
  initialTheme?: string | Record<string, unknown>;
  /** Disable MMKV read/write when rendering previews or isolated stories. */
  disablePersistence?: boolean;
}

const BUNDLED_THEME_RESULT = parseSeasonalTheme(
  defaultSeasonalThemeJson,
  DEFAULT_SEASONAL_THEME,
);

const readPersistedTheme = (
  fallback: SeasonalThemeConfig,
): { config: SeasonalThemeConfig; warnings: string[]; persisted: boolean } => {
  try {
    const raw = storage.getString(THEME_STORAGE_KEY);
    if (!raw) {
      return { config: fallback, warnings: [], persisted: false };
    }
    const parsed = parseSeasonalTheme(raw, fallback);
    if (parsed.usedFallback) {
      return {
        config: fallback,
        warnings: parsed.warnings,
        persisted: false,
      };
    }
    return {
      config: parsed.config,
      warnings: parsed.warnings,
      persisted: true,
    };
  } catch (err) {
    console.warn("[ThemeContext] Failed to read persisted theme:", err);
    return { config: fallback, warnings: [], persisted: false };
  }
};

const writePersistedTheme = (config: SeasonalThemeConfig): void => {
  try {
    storage.set(THEME_STORAGE_KEY, JSON.stringify(config));
  } catch (err) {
    console.warn("[ThemeContext] Failed to persist theme:", err);
  }
};

const deletePersistedTheme = (): void => {
  try {
    storage.delete(THEME_STORAGE_KEY);
  } catch (err) {
    console.warn("[ThemeContext] Failed to clear persisted theme:", err);
  }
};

const readPersistedParticlesEnabled = (): boolean => {
  try {
    return storage.getBoolean(PARTICLES_ENABLED_STORAGE_KEY) ?? true;
  } catch {
    return true;
  }
};

const writePersistedParticlesEnabled = (enabled: boolean): void => {
  try {
    storage.set(PARTICLES_ENABLED_STORAGE_KEY, enabled);
  } catch (err) {
    console.warn(
      "[ThemeContext] Failed to persist particle toggle:",
      err,
    );
  }
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<ThemeProviderProps> = ({
  children,
  initialTheme,
  disablePersistence = false,
}) => {
  const baseTheme = useMemo<SeasonalThemeConfig>(() => {
    if (initialTheme !== undefined) {
      return parseSeasonalTheme(initialTheme, BUNDLED_THEME_RESULT.config)
        .config;
    }
    return BUNDLED_THEME_RESULT.config;
  }, [initialTheme]);

  const [initialState] = useState(() => {
    if (disablePersistence || initialTheme !== undefined) {
      return {
        theme: baseTheme,
        warnings: BUNDLED_THEME_RESULT.warnings,
        isDefaultTheme: initialTheme === undefined,
      };
    }
    const stored = readPersistedTheme(baseTheme);
    return {
      theme: stored.config,
      warnings: stored.warnings,
      isDefaultTheme: !stored.persisted,
    };
  });

  const [theme, setTheme] = useState<SeasonalThemeConfig>(initialState.theme);
  const [isDefaultTheme, setIsDefaultTheme] = useState<boolean>(
    initialState.isDefaultTheme,
  );
  const [warnings, setWarnings] = useState<string[]>(initialState.warnings);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [particlesEnabled, setParticlesEnabledState] = useState<boolean>(() =>
    disablePersistence ? true : readPersistedParticlesEnabled(),
  );
  const [reduceMotion, setReduceMotion] = useState<boolean>(false);

  const themeRef = useRef<SeasonalThemeConfig>(theme);
  const requestIdRef = useRef<number>(0);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    let mounted = true;

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) {
          setReduceMotion(Boolean(enabled));
        }
      })
      .catch(() => {
        // Ignore on platforms where AccessibilityInfo is unavailable.
      });

    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (enabled) => {
        setReduceMotion(Boolean(enabled));
      },
    );

    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  const applyThemeJson = useCallback(
    (
      jsonOrObject: string | Record<string, unknown>,
      options?: ThemeApplyOptions,
    ): ThemeUpdateResult => {
      const parsed = parseSeasonalTheme(jsonOrObject, baseTheme);
      if (parsed.usedFallback) {
        const message =
          parsed.warnings[0] ?? "Invalid seasonal theme JSON configuration.";
        setError(message);
        setWarnings(parsed.warnings);
        return { ok: false, config: themeRef.current, warnings: parsed.warnings };
      }

      setTheme(parsed.config);
      setIsDefaultTheme(false);
      setWarnings(parsed.warnings);
      setError(null);

      if (!disablePersistence && options?.persist !== false) {
        writePersistedTheme(parsed.config);
      }

      return { ok: true, config: parsed.config, warnings: parsed.warnings };
    },
    [baseTheme, disablePersistence],
  );

  const mergeThemeConfig = useCallback(
    (
      partial: DeepPartial<SeasonalThemeConfig>,
      options?: ThemeApplyOptions,
    ): ThemeUpdateResult => {
      const parsed = mergeSeasonalTheme(themeRef.current, partial);
      if (parsed.usedFallback) {
        const message =
          parsed.warnings[0] ?? "Invalid seasonal theme patch configuration.";
        setError(message);
        setWarnings(parsed.warnings);
        return { ok: false, config: themeRef.current, warnings: parsed.warnings };
      }

      setTheme(parsed.config);
      setIsDefaultTheme(false);
      setWarnings(parsed.warnings);
      setError(null);

      if (!disablePersistence && options?.persist !== false) {
        writePersistedTheme(parsed.config);
      }

      return { ok: true, config: parsed.config, warnings: parsed.warnings };
    },
    [disablePersistence],
  );

  const loadThemeFromUrl = useCallback(
    async (
      url: string,
      options?: ThemeLoadUrlOptions,
    ): Promise<ThemeUpdateResult> => {
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      setIsLoading(true);
      setError(null);

      try {
        const response = await fetch(url, { signal: options?.signal });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} while loading theme config`);
        }

        const rawText = await response.text();
        if (requestIdRef.current !== requestId) {
          return { ok: false, config: themeRef.current, warnings: [] };
        }

        return applyThemeJson(rawText, options);
      } catch (err) {
        if (requestIdRef.current === requestId) {
          const message =
            err instanceof Error ? err.message : "Failed to load theme config.";
          setError(message);
          return {
            ok: false,
            config: themeRef.current,
            warnings: [message],
          };
        }
        return { ok: false, config: themeRef.current, warnings: [] };
      } finally {
        if (requestIdRef.current === requestId) {
          setIsLoading(false);
        }
      }
    },
    [applyThemeJson],
  );

  const resetTheme = useCallback(() => {
    requestIdRef.current += 1;
    setTheme(baseTheme);
    setIsDefaultTheme(initialTheme === undefined);
    setWarnings(BUNDLED_THEME_RESULT.warnings);
    setError(null);
    setIsLoading(false);

    if (!disablePersistence) {
      deletePersistedTheme();
    }
  }, [baseTheme, disablePersistence, initialTheme]);

  const setParticlesEnabled = useCallback(
    (enabled: boolean) => {
      const next = Boolean(enabled);
      setParticlesEnabledState(next);
      if (!disablePersistence) {
        writePersistedParticlesEnabled(next);
      }
    },
    [disablePersistence],
  );

  const particlePreset = useMemo(
    () =>
      resolveParticlePreset(theme.skia.shaderType, theme.skia.particlePreset),
    [theme.skia.particlePreset, theme.skia.shaderType],
  );

  const shaderSource = useMemo(
    () =>
      resolveSeasonalShaderSource(
        theme.skia.shaderType,
        theme.skia.shaderSource,
      ),
    [theme.skia.shaderSource, theme.skia.shaderType],
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      colors: theme.colors,
      skia: theme.skia,
      reanimated: theme.reanimated,
      springConfig: theme.reanimated.springConfig,
      particlePreset,
      shaderSource,
      isDefaultTheme,
      isLoading,
      error,
      warnings,
      particlesEnabled,
      reduceMotion,
      applyThemeJson,
      mergeThemeConfig,
      loadThemeFromUrl,
      resetTheme,
      setParticlesEnabled,
    }),
    [
      applyThemeJson,
      error,
      isDefaultTheme,
      isLoading,
      loadThemeFromUrl,
      mergeThemeConfig,
      particlePreset,
      particlesEnabled,
      reduceMotion,
      resetTheme,
      setParticlesEnabled,
      shaderSource,
      theme,
      warnings,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (ctx === null) {
    throw new Error("useTheme must be used within a <ThemeProvider>.");
  }
  return ctx;
}

export function useOptionalTheme(): ThemeContextValue | null {
  return useContext(ThemeContext);
}
