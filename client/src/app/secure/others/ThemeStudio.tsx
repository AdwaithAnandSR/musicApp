import { Activity, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Slider from "@react-native-community/slider";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import * as Haptics from "expo-haptics";
import { Canvas, Group, Rect } from "@shopify/react-native-skia";

import { SeasonalSkiaBackground } from "@components/SeasonalSkiaBackground";
import {
  ALLOWED_SPRITE_SIZES,
  ATLAS_BLEND_MODES,
  ATLAS_TINT_MODES,
  DEFAULT_FADE_CONFIG,
  DEFAULT_MOTION_CONFIG,
  MOTION_MODES,
  TWINKLE_CURVES,
  type AllowedSpriteSize,
} from "@constants/particleSchema";
import { SPRITE_SIZE, type SpriteMeta } from "@constants/particleSprites";
import {
  SEASONAL_PARTICLES,
  SEASONAL_THEMES,
  type ParticleFadeConfig,
  type ParticleMotionConfig,
  type SeasonalParticleConfig,
} from "@constants/seasonalParticles";
import Toast from "@services/Toast.js";
import {
  DEFAULT_DISPATCH_EVENT_TYPE,
  HEADER_GRADIENT_LIMITS,
  PARTICLE_LIMITS,
  formatSeasonalParticlesTs,
  hexToRgbTuple,
  isValidHexColor,
  publishParticlesToGitHub,
  rgbTupleToHex,
  sanitizeHeaderGradient,
  sanitizeParticleConfig,
  type GitHubPublishResult,
  type PublishMode,
} from "@services/githubThemePublisher";
import { storage } from "@services/storage.js";
import { useAppStatus } from "@store/appState.store.js";
import {
  DEFAULT_SPRITE_CELLS,
  SPRITE_TEMPLATES,
  buildPreviewSpriteSheet,
  buildThemeAiPrompt,
  formatParticleSpritesTsx,
  validateRawParticleSpritesTsx,
  validateRawSeasonalParticlesTs,
  type SpriteCellDraft,
} from "@utils/spritePreviewParser";

const REPO_PREFS_STORAGE_KEY = "theme_studio_github_repo_v1";

type StudioTab = "animate" | "sprites";
type SpriteEditorMode = "sandbox" | "full_files";

type NumericParticleKey = Exclude<
  keyof SeasonalParticleConfig,
  | "primaryColor"
  | "secondaryColor"
  | "accentColor"
  | "motion"
  | "fade"
  | "spriteSize"
  | "tintMode"
  | "blendMode"
>;

interface RepoPrefs {
  owner: string;
  repo: string;
  eventType: string;
  baseBranch: string;
}

interface ColorDrafts {
  primary: string;
  secondary: string;
  accent: string;
}

interface TuningPreset {
  id: string;
  label: string;
  dotColor: string;
  config: SeasonalParticleConfig;
  gradient: string[];
}

const cloneMotion = (m?: ParticleMotionConfig): ParticleMotionConfig => {
  const src = m ?? DEFAULT_MOTION_CONFIG;
  return {
    ...src,
    swayAmpRange: [src.swayAmpRange[0], src.swayAmpRange[1]],
    swayFreqRange: [src.swayFreqRange[0], src.swayFreqRange[1]],
    depthRange: [src.depthRange[0], src.depthRange[1]],
    sizeFactorRange: [src.sizeFactorRange[0], src.sizeFactorRange[1]],
    rotSpeedRange: [src.rotSpeedRange[0], src.rotSpeedRange[1]],
  };
};

const cloneFade = (f?: ParticleFadeConfig): ParticleFadeConfig => {
  const src = f ?? DEFAULT_FADE_CONFIG;
  return {
    ...src,
    top: [src.top[0], src.top[1]],
    bottom: [src.bottom[0], src.bottom[1]],
    horizontal: src.horizontal
      ? [src.horizontal[0], src.horizontal[1]]
      : [DEFAULT_FADE_CONFIG.horizontal[0], DEFAULT_FADE_CONFIG.horizontal[1]],
  };
};

const cloneConfig = (cfg: SeasonalParticleConfig): SeasonalParticleConfig => ({
  ...cfg,
  primaryColor: [cfg.primaryColor[0], cfg.primaryColor[1], cfg.primaryColor[2]],
  secondaryColor: [
    cfg.secondaryColor[0],
    cfg.secondaryColor[1],
    cfg.secondaryColor[2],
  ],
  accentColor: [cfg.accentColor[0], cfg.accentColor[1], cfg.accentColor[2]],
  motion: cloneMotion(cfg.motion),
  fade: cloneFade(cfg.fade),
  spriteSize: cfg.spriteSize ?? SPRITE_SIZE,
  particleMargin: cfg.particleMargin ?? 48,
  seed: cfg.seed ?? 202612,
  tintMode: cfg.tintMode ?? "modulate",
  blendMode: cfg.blendMode ?? "srcOver",
});

const cloneSpriteCells = (cells: SpriteCellDraft[]): SpriteCellDraft[] =>
  cells.map((cell) => ({ ...cell }));

const makeSpriteId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const INITIAL_GRADIENT = sanitizeHeaderGradient(SEASONAL_THEMES.gradient);
const INITIAL_CONFIG = cloneConfig(SEASONAL_PARTICLES);

const PRESETS: TuningPreset[] = [
  {
    id: "default",
    label: "Default",
    dotColor: rgbTupleToHex(INITIAL_CONFIG.accentColor),
    config: INITIAL_CONFIG,
    gradient: INITIAL_GRADIENT,
  },
  {
    id: "calm",
    label: "Calm Drift",
    dotColor: "#93C5FD",
    config: {
      ...INITIAL_CONFIG,
      count: 60,
      speed: 0.35,
      swayFrequency: 0.7,
      baseSpeedPx: 32,
      driftXPx: 6,
      baseScale: 0.14,
      scaleRange: 0.36,
      baseAlpha: 0.18,
      alphaRange: 0.56,
      primaryColor: [0.94, 0.97, 1.0],
      secondaryColor: [0.72, 0.84, 1.0],
      accentColor: [0.58, 0.77, 0.99],
      accentMix: 0.28,
      rotateFactor: 0.25,
      motion: { ...cloneMotion(), mode: "drift" },
      fade: { ...cloneFade(), twinkleCurve: "sine" },
    },
    gradient: ["#C4B5FD", "#F9F8FF", "#93C5FD"],
  },
  {
    id: "blizzard",
    label: "Blizzard",
    dotColor: "#E0F2FE",
    config: {
      ...INITIAL_CONFIG,
      count: 145,
      speed: 1.45,
      swayFrequency: 1.5,
      baseSpeedPx: 74,
      driftXPx: 42,
      baseScale: 0.12,
      scaleRange: 0.38,
      baseAlpha: 0.28,
      alphaRange: 0.66,
      primaryColor: [0.98, 0.99, 1.0],
      secondaryColor: [0.78, 0.92, 1.0],
      accentColor: [0.22, 0.74, 0.97],
      accentMix: 0.25,
      rotateFactor: 0.9,
      motion: { ...cloneMotion(), mode: "drift", windGustAmp: 46, windGustFreq: 0.65 },
      fade: { ...cloneFade(), twinkleCurve: "sparkle" },
    },
    gradient: ["#BAE6FD", "#FFFFFF", "#7DD3FC"],
  },
  {
    id: "sakura",
    label: "Rose Flutter",
    dotColor: "#FF8EC7",
    config: {
      ...INITIAL_CONFIG,
      count: 72,
      speed: 0.55,
      swayFrequency: 1.15,
      baseSpeedPx: 38,
      driftXPx: 24,
      baseScale: 0.16,
      scaleRange: 0.36,
      baseAlpha: 0.24,
      alphaRange: 0.62,
      primaryColor: [1.0, 0.93, 0.97],
      secondaryColor: [1.0, 0.76, 0.88],
      accentColor: [1.0, 0.56, 0.78],
      accentMix: 0.42,
      rotateFactor: 0.55,
      motion: { ...cloneMotion(), mode: "flutter", verticalBobAmp: 12 },
      fade: { ...cloneFade(), twinkleCurve: "pulse" },
    },
    gradient: ["#F9A8D4", "#FFF1F7", "#C4B5FD"],
  },
  {
    id: "embers",
    label: "Rising Sparks",
    dotColor: "#FF8A3D",
    config: {
      ...INITIAL_CONFIG,
      count: 88,
      speed: 0.75,
      swayFrequency: 1.25,
      baseSpeedPx: -46,
      driftXPx: 8,
      baseScale: 0.1,
      scaleRange: 0.26,
      baseAlpha: 0.24,
      alphaRange: 0.7,
      primaryColor: [1.0, 0.88, 0.62],
      secondaryColor: [1.0, 0.52, 0.24],
      accentColor: [1.0, 0.54, 0.24],
      accentMix: 0.45,
      rotateFactor: 0.2,
      blendMode: "plus",
      motion: { ...cloneMotion(), mode: "rise", scalePulseAmp: 0.16, scalePulseFreq: 2.2 },
      fade: { ...cloneFade(), twinkleCurve: "flicker", twinkleBase: 0.65, twinkleAmp: 0.35 },
    },
    gradient: ["#FDBA74", "#FFF7ED", "#FB923C"],
  },
  {
    id: "lanterns",
    label: "Lantern Glow",
    dotColor: "#FBBF24",
    config: {
      ...INITIAL_CONFIG,
      count: 42,
      speed: 0.45,
      swayFrequency: 0.65,
      baseSpeedPx: -34,
      driftXPx: 4,
      baseScale: 0.36,
      scaleRange: 0.34,
      baseAlpha: 0.4,
      alphaRange: 0.55,
      primaryColor: [1.0, 0.9, 0.62],
      secondaryColor: [1.0, 0.66, 0.24],
      accentColor: [0.98, 0.36, 0.2],
      accentMix: 0.3,
      rotateFactor: 0,
      blendMode: "screen",
      motion: { ...cloneMotion(), mode: "pendulum", swayAmpRange: [10, 26], verticalBobAmp: 8 },
      fade: { ...cloneFade(), twinkleCurve: "flicker", twinkleBase: 0.75, twinkleAmp: 0.25 },
    },
    gradient: ["#F59E0B", "#FEF3C7", "#EF4444"],
  },
];

const ACCENT_SWATCHES = [
  "#00E5FF",
  "#C4B5FD",
  "#FF8EC7",
  "#22F97E",
  "#F5A65B",
  "#FF8A3D",
  "#F60787",
] as const;

const createColorDrafts = (cfg: SeasonalParticleConfig): ColorDrafts => ({
  primary: rgbTupleToHex(cfg.primaryColor),
  secondary: rgbTupleToHex(cfg.secondaryColor),
  accent: rgbTupleToHex(cfg.accentColor),
});

const readRepoPrefs = (): RepoPrefs => {
  const envOwner = process.env.EXPO_PUBLIC_GITHUB_OWNER ?? "";
  const envRepo = process.env.EXPO_PUBLIC_GITHUB_REPO ?? "";
  try {
    const raw = storage.getString(REPO_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RepoPrefs>;
      return {
        owner: typeof parsed.owner === "string" ? parsed.owner : envOwner,
        repo: typeof parsed.repo === "string" ? parsed.repo : envRepo,
        eventType:
          typeof parsed.eventType === "string" && parsed.eventType.trim()
            ? parsed.eventType
            : DEFAULT_DISPATCH_EVENT_TYPE,
        baseBranch:
          typeof parsed.baseBranch === "string" && parsed.baseBranch.trim()
            ? parsed.baseBranch
            : "main",
      };
    }
  } catch {
    // Ignore malformed preferences.
  }
  return {
    owner: envOwner,
    repo: envRepo,
    eventType: DEFAULT_DISPATCH_EVENT_TYPE,
    baseBranch: "main",
  };
};

const writeRepoPrefs = (prefs: RepoPrefs): void => {
  try {
    storage.set(REPO_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage write failures.
  }
};

interface SliderRowProps {
  label: string;
  value: number;
  displayValue: string;
  minimumValue: number;
  maximumValue: number;
  step: number;
  accentColor: string;
  onValueChange: (next: number) => void;
}

function SliderRow({
  label,
  value,
  displayValue,
  minimumValue,
  maximumValue,
  step,
  accentColor,
  onValueChange,
}: SliderRowProps) {
  return (
    <View style={styles.sliderRow}>
      <View style={styles.sliderLabelRow}>
        <Text style={styles.controlLabel}>{label}</Text>
        <View style={styles.valuePill}>
          <Text style={[styles.valuePillText, { color: accentColor }]}>
            {displayValue}
          </Text>
        </View>
      </View>
      <Slider
        style={styles.slider}
        value={value}
        minimumValue={minimumValue}
        maximumValue={maximumValue}
        step={step}
        minimumTrackTintColor={accentColor}
        maximumTrackTintColor="rgba(255,255,255,0.18)"
        thumbTintColor="#FFFFFF"
        onValueChange={onValueChange}
      />
    </View>
  );
}

interface HexColorFieldProps {
  label: string;
  value: string;
  previewColor: string;
  onChangeText: (text: string) => void;
}

function HexColorField({
  label,
  value,
  previewColor,
  onChangeText,
}: HexColorFieldProps) {
  const isValid = isValidHexColor(value);
  return (
    <View style={styles.colorFieldWrap}>
      <Text style={styles.inputLabel}>{label}</Text>
      <View style={[styles.colorInputRow, !isValid && styles.inputInvalid]}>
        <View style={[styles.colorSwatch, { backgroundColor: previewColor }]} />
        <TextInput
          style={styles.colorTextInput}
          value={value}
          onChangeText={onChangeText}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={7}
          placeholder="#00E5FF"
          placeholderTextColor="#64748b"
        />
      </View>
      {!isValid && <Text style={styles.fieldError}>Use 6-digit hex (#RRGGBB)</Text>}
    </View>
  );
}

interface ChipSelectorProps<T extends string | number> {
  label: string;
  options: readonly T[];
  value: T;
  accentColor: string;
  onSelect: (next: T) => void;
  formatLabel?: (item: T) => string;
}

function ChipSelector<T extends string | number>({
  label,
  options,
  value,
  accentColor,
  onSelect,
  formatLabel,
}: ChipSelectorProps<T>) {
  return (
    <View style={styles.chipSection}>
      <Text style={styles.inputLabel}>{label}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
      >
        {options.map((opt) => {
          const active = opt === value;
          return (
            <TouchableOpacity
              key={String(opt)}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onSelect(opt);
              }}
              style={[
                styles.optionChip,
                active && {
                  borderColor: accentColor,
                  backgroundColor: "rgba(255,255,255,0.09)",
                },
              ]}
            >
              <Text
                style={[
                  styles.optionChipText,
                  active && { color: accentColor, fontWeight: "700" },
                ]}
              >
                {formatLabel ? formatLabel(opt) : String(opt)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const ThemeStudio = () => {
  const isAdmin = useAppStatus((state) => state.user?.role === "admin");

  const [activeTab, setActiveTab] = useState<StudioTab>("animate");
  const [spriteEditorMode, setSpriteEditorMode] =
    useState<SpriteEditorMode>("sandbox");
  const [showAdvancedPhysics, setShowAdvancedPhysics] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [tintThumbPreview, setTintThumbPreview] = useState(false);

  const [draft, setDraft] = useState<SeasonalParticleConfig>(() =>
    cloneConfig(INITIAL_CONFIG),
  );
  const [headerGradient, setHeaderGradient] = useState<string[]>(() => [
    ...INITIAL_GRADIENT,
  ]);
  const [gradientDrafts, setGradientDrafts] = useState<string[]>(() => [
    ...INITIAL_GRADIENT,
  ]);
  const [colorDrafts, setColorDrafts] = useState<ColorDrafts>(() =>
    createColorDrafts(INITIAL_CONFIG),
  );
  const [activePresetId, setActivePresetId] = useState<string>("default");
  const [showCode, setShowCode] = useState(false);

  // GitHub publish state
  const [repoPrefs, setRepoPrefs] = useState<RepoPrefs>(() => readRepoPrefs());
  const [githubToken, setGithubToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [releaseLabel, setReleaseLabel] = useState("Solstice Winter");
  const [releaseNotes, setReleaseNotes] = useState("");
  const [includeSpritesInPublish, setIncludeSpritesInPublish] = useState(true);
  const [createPr, setCreatePr] = useState(false);
  const [useDirectGitApi, setUseDirectGitApi] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishResult, setPublishResult] =
    useState<GitHubPublishResult | null>(null);

  // Sandbox sprite cells
  const [spriteCells, setSpriteCells] = useState<SpriteCellDraft[]>(() =>
    cloneSpriteCells(DEFAULT_SPRITE_CELLS),
  );
  const [selectedSpriteId, setSelectedSpriteId] = useState<string>(
    () => DEFAULT_SPRITE_CELLS[0]?.id ?? "",
  );

  // Full-file AI paste drafts
  const [rawParticlesInput, setRawParticlesInput] = useState("");
  const [rawSpritesInput, setRawSpritesInput] = useState("");

  const resolvedSpriteSize: AllowedSpriteSize = draft.spriteSize ?? SPRITE_SIZE;
  const currentMotion = draft.motion ?? DEFAULT_MOTION_CONFIG;
  const currentFade = draft.fade ?? DEFAULT_FADE_CONFIG;

  const spriteParse = useMemo(
    () =>
      buildPreviewSpriteSheet(
        spriteCells,
        draft.haloBlur,
        draft.crystalBlur,
        resolvedSpriteSize,
      ),
    [spriteCells, draft.haloBlur, draft.crystalBlur, resolvedSpriteSize],
  );

  const liveSpriteMeta = useMemo<SpriteMeta[]>(
    () =>
      spriteCells
        .filter((c) => c.enabled)
        .map((c) => ({
          name: c.name,
          weight: c.weight ?? 1,
          scaleMult: c.scaleMult ?? 1,
          rotateMult: c.rotateMult ?? 1,
        })),
    [spriteCells],
  );

  const spriteDraftKey = useMemo(
    () =>
      `${resolvedSpriteSize}|${draft.haloBlur}|${draft.crystalBlur}|${spriteCells
        .map((c) => `${c.id}:${c.enabled ? 1 : 0}:${c.code}`)
        .join("||")}`,
    [resolvedSpriteSize, draft.haloBlur, draft.crystalBlur, spriteCells],
  );

  const [liveSprites, setLiveSprites] = useState(() => ({
    sheet: spriteParse.sheet,
    count: spriteParse.activeCount,
    key: spriteDraftKey,
    size: resolvedSpriteSize,
  }));

  useEffect(() => {
    const enabledCount = spriteCells.filter((c) => c.enabled).length;
    if (enabledCount === 0) {
      setLiveSprites({
        sheet: spriteParse.sheet,
        count: 0,
        key: spriteDraftKey,
        size: resolvedSpriteSize,
      });
      return;
    }
    if (!spriteParse.hasErrors && spriteParse.activeCount > 0) {
      setLiveSprites({
        sheet: spriteParse.sheet,
        count: spriteParse.activeCount,
        key: spriteDraftKey,
        size: resolvedSpriteSize,
      });
    }
  }, [spriteCells, spriteParse, spriteDraftKey, resolvedSpriteSize]);

  const rawParticlesValidation = useMemo(
    () =>
      rawParticlesInput.trim()
        ? validateRawSeasonalParticlesTs(rawParticlesInput)
        : null,
    [rawParticlesInput],
  );

  const rawSpritesValidation = useMemo(
    () =>
      rawSpritesInput.trim()
        ? validateRawParticleSpritesTsx(rawSpritesInput)
        : null,
    [rawSpritesInput],
  );

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/secure/(tabs)/AdminPanel");
    }
  };

  if (!isAdmin) {
    return (
      <SafeAreaView style={styles.accessContainer}>
        <Text style={styles.accessTitle}>Admin access required</Text>
        <TouchableOpacity onPress={handleBack} style={styles.accessBackBtn}>
          <Text style={styles.accessBackText}>{"< Back"}</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const accentHex = rgbTupleToHex(draft.accentColor);
  const primaryHex = rgbTupleToHex(draft.primaryColor);
  const secondaryHex = rgbTupleToHex(draft.secondaryColor);
  const generatedCode = formatSeasonalParticlesTs(draft, headerGradient);
  const enabledSpriteCount = spriteCells.filter((c) => c.enabled).length;
  const activePublishMode: PublishMode =
    spriteEditorMode === "full_files" ? "raw_files" : "cells";

  const updateNumberField = (
    key: NumericParticleKey,
    value: number,
    decimals = 2,
  ) => {
    const rounded =
      decimals === 0 ? Math.round(value) : Number(value.toFixed(decimals));
    setActivePresetId("");
    setDraft((prev) => ({ ...prev, [key]: rounded }));
  };

  const updateMotionField = <K extends keyof ParticleMotionConfig>(
    key: K,
    value: ParticleMotionConfig[K],
  ) => {
    setActivePresetId("");
    setDraft((prev) => ({
      ...prev,
      motion: { ...cloneMotion(prev.motion), [key]: value },
    }));
  };

  const updateFadeField = <K extends keyof ParticleFadeConfig>(
    key: K,
    value: ParticleFadeConfig[K],
  ) => {
    setActivePresetId("");
    setDraft((prev) => ({
      ...prev,
      fade: { ...cloneFade(prev.fade), [key]: value },
    }));
  };

  const updateColorField = (field: keyof ColorDrafts, rawText: string) => {
    setColorDrafts((prev) => ({ ...prev, [field]: rawText }));
    const trimmed = rawText.trim();
    if (!isValidHexColor(trimmed)) return;
    setActivePresetId("");
    const rgb = hexToRgbTuple(trimmed);
    if (!rgb) return;
    if (field === "primary") {
      setDraft((prev) => ({ ...prev, primaryColor: rgb }));
    } else if (field === "secondary") {
      setDraft((prev) => ({ ...prev, secondaryColor: rgb }));
    } else {
      setDraft((prev) => ({ ...prev, accentColor: rgb }));
    }
  };

  const updateGradientStop = (index: number, rawText: string) => {
    setGradientDrafts((prev) =>
      prev.map((val, i) => (i === index ? rawText : val)),
    );
    const trimmed = rawText.trim();
    if (!isValidHexColor(trimmed)) return;
    setActivePresetId("");
    setHeaderGradient((prev) =>
      prev.map((val, i) => (i === index ? trimmed : val)),
    );
  };

  const addGradientStop = () => {
    if (headerGradient.length >= HEADER_GRADIENT_LIMITS.maxStops) {
      Toast.show(`Maximum ${HEADER_GRADIENT_LIMITS.maxStops} stops`, "info");
      return;
    }
    Haptics.selectionAsync().catch(() => {});
    const fallbackColor =
      headerGradient[headerGradient.length - 1] ?? "#FFFFFF";
    setActivePresetId("");
    setHeaderGradient((prev) => [...prev, fallbackColor]);
    setGradientDrafts((prev) => [...prev, fallbackColor]);
  };

  const removeGradientStop = (index: number) => {
    if (headerGradient.length <= HEADER_GRADIENT_LIMITS.minStops) {
      Toast.show(`Keep at least ${HEADER_GRADIENT_LIMITS.minStops} stops`, "info");
      return;
    }
    Haptics.selectionAsync().catch(() => {});
    setActivePresetId("");
    setHeaderGradient((prev) => prev.filter((_, i) => i !== index));
    setGradientDrafts((prev) => prev.filter((_, i) => i !== index));
  };

  const moveGradientStop = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= headerGradient.length) return;
    Haptics.selectionAsync().catch(() => {});
    setActivePresetId("");
    const reorder = (list: string[]) => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(targetIdx, 0, item);
      return next;
    };
    setHeaderGradient(reorder);
    setGradientDrafts(reorder);
  };

  const applyAccentSwatch = (hex: string) => {
    const rgb = hexToRgbTuple(hex);
    if (!rgb) return;
    Haptics.selectionAsync().catch(() => {});
    setActivePresetId("");
    setColorDrafts((prev) => ({ ...prev, accent: hex }));
    setDraft((prev) => ({ ...prev, accentColor: rgb }));
  };

  const selectPreset = (preset: TuningPreset) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const nextConfig = cloneConfig(preset.config);
    const nextGradient = [...preset.gradient];
    setDraft(nextConfig);
    setHeaderGradient(nextGradient);
    setGradientDrafts(nextGradient);
    setColorDrafts(createColorDrafts(nextConfig));
    setActivePresetId(preset.id);
    setReleaseLabel(preset.label);
    setPublishResult(null);
  };

  const selectedSpriteIndex = Math.max(
    0,
    spriteCells.findIndex((c) => c.id === selectedSpriteId),
  );
  const selectedSprite = spriteCells[selectedSpriteIndex] ?? null;
  const selectedParsedSprite = selectedSprite
    ? spriteParse.cells.find((c) => c.id === selectedSprite.id) ?? null
    : null;

  const updateSelectedSprite = (patch: Partial<SpriteCellDraft>) => {
    if (!selectedSprite) return;
    setSpriteCells((prev) =>
      prev.map((cell) =>
        cell.id === selectedSprite.id ? { ...cell, ...patch } : cell,
      ),
    );
  };

  const addSpriteCell = (name: string, code: string) => {
    Haptics.selectionAsync().catch(() => {});
    const newCell: SpriteCellDraft = {
      id: makeSpriteId("sprite"),
      name,
      enabled: true,
      code,
      weight: 1,
      scaleMult: 1,
      rotateMult: 1,
    };
    setSpriteCells((prev) => [...prev, newCell]);
    setSelectedSpriteId(newCell.id);
  };

  const duplicateSelectedSprite = () => {
    if (!selectedSprite) return;
    Haptics.selectionAsync().catch(() => {});
    const copy: SpriteCellDraft = {
      ...selectedSprite,
      id: makeSpriteId("sprite"),
      name: `${selectedSprite.name} Copy`,
    };
    setSpriteCells((prev) => {
      const idx = prev.findIndex((c) => c.id === selectedSprite.id);
      if (idx === -1) return [...prev, copy];
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    setSelectedSpriteId(copy.id);
  };

  const removeSelectedSprite = () => {
    if (!selectedSprite) return;
    if (spriteCells.length <= 1) {
      Toast.show("Keep at least one sprite cell", "info");
      return;
    }
    Haptics.selectionAsync().catch(() => {});
    const remaining = spriteCells.filter((c) => c.id !== selectedSprite.id);
    const nextIdx = Math.min(selectedSpriteIndex, remaining.length - 1);
    setSpriteCells(remaining);
    setSelectedSpriteId(remaining[nextIdx]?.id ?? "");
  };

  const moveSelectedSprite = (direction: -1 | 1) => {
    if (!selectedSprite) return;
    const targetIdx = selectedSpriteIndex + direction;
    if (targetIdx < 0 || targetIdx >= spriteCells.length) return;
    Haptics.selectionAsync().catch(() => {});
    setSpriteCells((prev) => {
      const next = [...prev];
      const [item] = next.splice(selectedSpriteIndex, 1);
      next.splice(targetIdx, 0, item);
      return next;
    });
  };

  const handleCopyAiPrompt = (mode: "sandbox" | "full_files") => {
    const prompt = buildThemeAiPrompt({
      mode,
      label: releaseLabel.trim() || "Seasonal Theme",
      spriteSize: resolvedSpriteSize,
      config: draft,
      headerGradient,
      activeCellCount: enabledSpriteCount,
    });
    Clipboard.setString(prompt);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {},
    );
    Toast.show(
      mode === "sandbox"
        ? "Copied Sandbox AI Prompt"
        : "Copied Full-File AI Prompt",
      "success",
    );
  };

  const handleLoadCurrentIntoRaw = () => {
    setRawParticlesInput(generatedCode);
    setRawSpritesInput(
      formatParticleSpritesTsx(spriteCells, resolvedSpriteSize),
    );
    Toast.show("Seeded current files into editor", "info");
  };

  const handleCopySpriteCell = () => {
    if (!selectedSprite) return;
    Clipboard.setString(selectedSprite.code);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {},
    );
    Toast.show(`Copied "${selectedSprite.name}"`, "success");
  };

  const handleCopySpritesFile = () => {
    Clipboard.setString(
      formatParticleSpritesTsx(spriteCells, resolvedSpriteSize),
    );
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {},
    );
    Toast.show("Copied particleSprites.tsx", "success");
  };

  const handleResetSprites = () => {
    Alert.alert(
      "Reset Sprites",
      "Restore the default 3 sprite cells in the live preview?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset",
          style: "destructive",
          onPress: () => {
            const defaults = cloneSpriteCells(DEFAULT_SPRITE_CELLS);
            setSpriteCells(defaults);
            setSelectedSpriteId(defaults[0]?.id ?? "");
            Toast.show("Sprites reset", "info");
          },
        },
      ],
    );
  };

  const handleCopyCode = () => {
    Clipboard.setString(generatedCode);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {},
    );
    Toast.show("Copied seasonalParticles.ts", "success");
  };

  const handleReset = () => {
    Alert.alert("Reset Controls", "Restore the bundled particle constants?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Reset",
        style: "destructive",
        onPress: () => {
          const nextConfig = cloneConfig(INITIAL_CONFIG);
          const nextGradient = [...INITIAL_GRADIENT];
          setDraft(nextConfig);
          setHeaderGradient(nextGradient);
          setGradientDrafts(nextGradient);
          setColorDrafts(createColorDrafts(nextConfig));
          setActivePresetId("default");
          setPublishResult(null);
          Toast.show("Reset to current constants", "info");
        },
      },
    ]);
  };

  const updateRepoField = (key: keyof RepoPrefs, value: string) => {
    setRepoPrefs((prev) => {
      const next = { ...prev, [key]: value };
      writeRepoPrefs(next);
      return next;
    });
  };

  const executePublish = async () => {
    setIsPublishing(true);
    setPublishResult(null);
    writeRepoPrefs(repoPrefs);

    const sanitized = sanitizeParticleConfig(draft);
    const spriteCellsPayload =
      activePublishMode === "cells" && includeSpritesInPublish
        ? spriteCells
            .filter((cell) => cell.enabled)
            .map(({ name, code, weight, scaleMult, rotateMult }) => ({
              name,
              code,
              weight,
              scaleMult,
              rotateMult,
            }))
        : undefined;

    const result = await publishParticlesToGitHub({
      owner: repoPrefs.owner,
      repo: repoPrefs.repo,
      token: githubToken,
      eventType: repoPrefs.eventType,
      baseBranch: repoPrefs.baseBranch,
      label: releaseLabel,
      notes: releaseNotes,
      config: sanitized,
      headerGradient,
      spriteCells: spriteCellsPayload,
      publishMode: activePublishMode,
      rawSeasonalParticlesTs:
        activePublishMode === "raw_files" ? rawParticlesInput : undefined,
      rawParticleSpritesTsx:
        activePublishMode === "raw_files" ? rawSpritesInput : undefined,
      createPr,
      useDirectGitApi: activePublishMode === "raw_files" && useDirectGitApi,
    });

    setPublishResult(result);
    setIsPublishing(false);

    if (result.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      Toast.show(
        result.prUrl ? "PR opened on GitHub!" : "Published to GitHub!",
        "success",
      );
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => {},
      );
      Toast.show("Publish failed", "error");
    }
  };

  const handlePublishPress = () => {
    const cleanOwner = repoPrefs.owner.trim();
    const cleanRepo = repoPrefs.repo.trim();
    if (!cleanOwner || !cleanRepo || !githubToken.trim()) {
      setPublishResult({
        ok: false,
        status: 0,
        message: "Fill in GitHub owner, repository, and access token first.",
      });
      return;
    }

    if (activePublishMode === "raw_files") {
      if (!rawParticlesInput.trim() && !rawSpritesInput.trim()) {
        setPublishResult({
          ok: false,
          status: 0,
          message: "Paste at least one AI-generated file in Sprites → Full File.",
        });
        return;
      }
      if (rawParticlesValidation && !rawParticlesValidation.valid) {
        setPublishResult({
          ok: false,
          status: 0,
          message: `seasonalParticles.ts error: ${rawParticlesValidation.errors[0]}`,
        });
        return;
      }
      if (rawSpritesValidation && !rawSpritesValidation.valid) {
        setPublishResult({
          ok: false,
          status: 0,
          message: `particleSprites.tsx error: ${rawSpritesValidation.errors[0]}`,
        });
        return;
      }
    } else if (includeSpritesInPublish) {
      if (enabledSpriteCount === 0) {
        setPublishResult({
          ok: false,
          status: 0,
          message: "Enable at least one sprite cell before publishing sprites.",
        });
        return;
      }
      if (spriteParse.hasErrors) {
        setPublishResult({
          ok: false,
          status: 0,
          message: "Fix sprite JSX errors before publishing sprites.",
        });
        return;
      }
    }

    const targets =
      activePublishMode === "raw_files"
        ? [
            rawParticlesInput.trim() ? "seasonalParticles.ts" : null,
            rawSpritesInput.trim() ? "particleSprites.tsx" : null,
          ]
            .filter(Boolean)
            .join(" + ")
        : includeSpritesInPublish
          ? "seasonalParticles.ts + particleSprites.tsx"
          : "seasonalParticles.ts";

    const actionLabel = createPr ? "Open PR for" : "Push";
    Alert.alert(
      createPr ? "Create Pull Request" : "Publish to Production",
      `${actionLabel} "${releaseLabel.trim() || "Seasonal Particles"}" (${targets}) on ${cleanOwner}/${cleanRepo}@${repoPrefs.baseBranch || "main"}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: createPr ? "Open PR" : "Publish",
          onPress: () => {
            void executePublish();
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" />

      {/* Top Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity
          onPress={handleBack}
          style={styles.iconCircleBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.topTitleWrap}>
          <Text style={styles.screenTitle}>Theme Studio</Text>
          <Text style={styles.screenSubtitle}>
            {activePublishMode === "raw_files"
              ? "Full-file AI rewrite mode"
              : `${currentMotion.mode} · ${draft.tintMode ?? "modulate"} · ${resolvedSpriteSize}px`}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() =>
            handleCopyAiPrompt(
              spriteEditorMode === "full_files" ? "full_files" : "sandbox",
            )
          }
          style={styles.iconCircleBtn}
          accessibilityRole="button"
          accessibilityLabel="Copy AI prompt"
        >
          <Ionicons name="sparkles-outline" size={18} color={accentHex} />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setShowPublishModal(true)}
          style={[styles.copyTopBtn, { backgroundColor: accentHex }]}
          accessibilityRole="button"
          accessibilityLabel="Open publish drawer"
        >
          <Text style={styles.copyTopBtnText}>Publish</Text>
        </TouchableOpacity>
      </View>

      {/* Pinned Live Particle Preview Stage (stays mounted across Activity tabs) */}
      <View style={[styles.previewStage, { borderColor: accentHex }]}>
        <SeasonalSkiaBackground
          config={draft}
          spriteSheet={liveSprites.sheet}
          spriteCount={liveSprites.count}
          spriteMeta={liveSpriteMeta}
          spriteSize={liveSprites.size}
          spriteKey={liveSprites.key}
        />

        <View style={styles.previewTopRow} pointerEvents="none">
          <View style={styles.badge}>
            <View style={[styles.liveDot, { backgroundColor: accentHex }]} />
            <Text style={styles.badgeText}>LIVE PREVIEW</Text>
          </View>
          <View style={styles.badge}>
            <Text style={styles.metaBadgeText}>
              {draft.count} · {draft.speed.toFixed(2)}× · {liveSprites.count} cell
              {liveSprites.count === 1 ? "" : "s"}
            </Text>
          </View>
        </View>

        <View style={styles.previewFooterCard} pointerEvents="none">
          <View
            style={[styles.previewAccentBar, { backgroundColor: accentHex }]}
          />
          <View style={styles.flex}>
            <Text numberOfLines={1} style={styles.previewTitle}>
              {releaseLabel.trim() || "Seasonal Particles"}
            </Text>
            <Text numberOfLines={1} style={styles.previewMeta}>
              {currentMotion.mode} · fall {draft.baseSpeedPx} · drift{" "}
              {draft.driftXPx} · twinkle {currentFade.twinkleCurve}
            </Text>
          </View>
        </View>
      </View>

      {/* 2-Tab Segmented Switcher */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setActiveTab("animate");
          }}
          style={[
            styles.tabBtn,
            activeTab === "animate" && [
              styles.tabBtnActive,
              { borderColor: accentHex },
            ],
          ]}
        >
          <Ionicons
            name="options-outline"
            size={15}
            color={activeTab === "animate" ? accentHex : "#94a3b8"}
          />
          <Text
            style={[
              styles.tabBtnText,
              activeTab === "animate" && { color: "#FFFFFF" },
            ]}
          >
            Animate
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setActiveTab("sprites");
          }}
          style={[
            styles.tabBtn,
            activeTab === "sprites" && [
              styles.tabBtnActive,
              { borderColor: accentHex },
            ],
          ]}
        >
          <Ionicons
            name="shapes-outline"
            size={15}
            color={activeTab === "sprites" ? accentHex : "#94a3b8"}
          />
          <Text
            style={[
              styles.tabBtnText,
              activeTab === "sprites" && { color: "#FFFFFF" },
            ]}
          >
            Sprites
          </Text>
          {spriteParse.hasErrors && spriteEditorMode === "sandbox" && (
            <View style={styles.errorDot} />
          )}
        </TouchableOpacity>
      </View>

      {/* Tab Content preserved via React 19 <Activity> */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Activity mode={activeTab === "animate" ? "visible" : "hidden"}>
          <View style={styles.flex}>
            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Presets */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.presetRow}
              >
                {PRESETS.map((preset, idx) => {
                  const selected = activePresetId === preset.id;
                  return (
                    <TouchableOpacity
                      key={`${preset.id}-${idx}`}
                      onPress={() => selectPreset(preset)}
                      style={[
                        styles.presetChip,
                        selected && { borderColor: preset.dotColor },
                      ]}
                    >
                      <View
                        style={[
                          styles.presetDot,
                          { backgroundColor: preset.dotColor },
                        ]}
                      />
                      <Text style={styles.presetChipText}>{preset.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Motion & Blending Modes */}
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Behavior & Blending</Text>
                <ChipSelector
                  label="Motion Mode"
                  options={MOTION_MODES}
                  value={currentMotion.mode}
                  accentColor={accentHex}
                  onSelect={(mode) => updateMotionField("mode", mode)}
                />
                <ChipSelector
                  label="Twinkle Curve"
                  options={TWINKLE_CURVES}
                  value={currentFade.twinkleCurve}
                  accentColor={accentHex}
                  onSelect={(twinkleCurve) =>
                    updateFadeField("twinkleCurve", twinkleCurve)
                  }
                />
                <ChipSelector
                  label="Tint Mode"
                  options={ATLAS_TINT_MODES}
                  value={draft.tintMode ?? "modulate"}
                  accentColor={accentHex}
                  onSelect={(tintMode) => {
                    setActivePresetId("");
                    setDraft((prev) => ({ ...prev, tintMode }));
                  }}
                />
                <ChipSelector
                  label="Atlas Blend Mode"
                  options={ATLAS_BLEND_MODES}
                  value={draft.blendMode ?? "srcOver"}
                  accentColor={accentHex}
                  onSelect={(blendMode) => {
                    setActivePresetId("");
                    setDraft((prev) => ({ ...prev, blendMode }));
                  }}
                />
              </View>

              {/* Motion & Density */}
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Motion & Density</Text>
                <SliderRow
                  label="Count"
                  value={draft.count}
                  displayValue={String(draft.count)}
                  minimumValue={PARTICLE_LIMITS.count.min}
                  maximumValue={PARTICLE_LIMITS.count.max}
                  step={PARTICLE_LIMITS.count.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("count", v, 0)}
                />
                <SliderRow
                  label="Speed"
                  value={draft.speed}
                  displayValue={`${draft.speed.toFixed(2)}×`}
                  minimumValue={PARTICLE_LIMITS.speed.min}
                  maximumValue={PARTICLE_LIMITS.speed.max}
                  step={PARTICLE_LIMITS.speed.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("speed", v, 2)}
                />
                <SliderRow
                  label="Base Fall Speed (negative rises)"
                  value={draft.baseSpeedPx}
                  displayValue={`${draft.baseSpeedPx} px/s`}
                  minimumValue={PARTICLE_LIMITS.baseSpeedPx.min}
                  maximumValue={PARTICLE_LIMITS.baseSpeedPx.max}
                  step={PARTICLE_LIMITS.baseSpeedPx.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("baseSpeedPx", v, 0)}
                />
                <SliderRow
                  label="Wind Drift (X)"
                  value={draft.driftXPx}
                  displayValue={`${draft.driftXPx} px/s`}
                  minimumValue={PARTICLE_LIMITS.driftXPx.min}
                  maximumValue={PARTICLE_LIMITS.driftXPx.max}
                  step={PARTICLE_LIMITS.driftXPx.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("driftXPx", v, 0)}
                />
                <SliderRow
                  label="Sway Frequency"
                  value={draft.swayFrequency}
                  displayValue={draft.swayFrequency.toFixed(2)}
                  minimumValue={PARTICLE_LIMITS.swayFrequency.min}
                  maximumValue={PARTICLE_LIMITS.swayFrequency.max}
                  step={PARTICLE_LIMITS.swayFrequency.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("swayFrequency", v, 2)}
                />
                <SliderRow
                  label="Spin Factor"
                  value={draft.rotateFactor}
                  displayValue={draft.rotateFactor.toFixed(2)}
                  minimumValue={PARTICLE_LIMITS.rotateFactor.min}
                  maximumValue={PARTICLE_LIMITS.rotateFactor.max}
                  step={PARTICLE_LIMITS.rotateFactor.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("rotateFactor", v, 2)}
                />
              </View>

              {/* Scale, Opacity & Blur */}
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Scale, Opacity & Blur</Text>
                <SliderRow
                  label="Base Scale"
                  value={draft.baseScale}
                  displayValue={draft.baseScale.toFixed(2)}
                  minimumValue={PARTICLE_LIMITS.baseScale.min}
                  maximumValue={PARTICLE_LIMITS.baseScale.max}
                  step={PARTICLE_LIMITS.baseScale.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("baseScale", v, 2)}
                />
                <SliderRow
                  label="Scale Range"
                  value={draft.scaleRange}
                  displayValue={draft.scaleRange.toFixed(2)}
                  minimumValue={PARTICLE_LIMITS.scaleRange.min}
                  maximumValue={PARTICLE_LIMITS.scaleRange.max}
                  step={PARTICLE_LIMITS.scaleRange.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("scaleRange", v, 2)}
                />
                <SliderRow
                  label="Base Alpha"
                  value={draft.baseAlpha}
                  displayValue={draft.baseAlpha.toFixed(2)}
                  minimumValue={PARTICLE_LIMITS.baseAlpha.min}
                  maximumValue={PARTICLE_LIMITS.baseAlpha.max}
                  step={PARTICLE_LIMITS.baseAlpha.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("baseAlpha", v, 2)}
                />
                <SliderRow
                  label="Alpha Range"
                  value={draft.alphaRange}
                  displayValue={draft.alphaRange.toFixed(2)}
                  minimumValue={PARTICLE_LIMITS.alphaRange.min}
                  maximumValue={PARTICLE_LIMITS.alphaRange.max}
                  step={PARTICLE_LIMITS.alphaRange.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("alphaRange", v, 2)}
                />
                <SliderRow
                  label="Halo Blur"
                  value={draft.haloBlur}
                  displayValue={`${draft.haloBlur.toFixed(1)}px`}
                  minimumValue={PARTICLE_LIMITS.haloBlur.min}
                  maximumValue={PARTICLE_LIMITS.haloBlur.max}
                  step={PARTICLE_LIMITS.haloBlur.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("haloBlur", v, 1)}
                />
                <SliderRow
                  label="Crystal Blur"
                  value={draft.crystalBlur}
                  displayValue={`${draft.crystalBlur.toFixed(2)}px`}
                  minimumValue={PARTICLE_LIMITS.crystalBlur.min}
                  maximumValue={PARTICLE_LIMITS.crystalBlur.max}
                  step={PARTICLE_LIMITS.crystalBlur.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("crystalBlur", v, 2)}
                />
              </View>

              {/* Collapsible Advanced Physics (previously hardcoded constants) */}
              <View style={styles.card}>
                <TouchableOpacity
                  onPress={() => setShowAdvancedPhysics((p) => !p)}
                  style={styles.spriteHeaderRow}
                >
                  <Text style={styles.sectionTitle}>Advanced Physics</Text>
                  <Ionicons
                    name={showAdvancedPhysics ? "chevron-up" : "chevron-down"}
                    size={18}
                    color="#94a3b8"
                  />
                </TouchableOpacity>
                <Text style={styles.helperNote}>
                  Full control over margin, wind gusts, breathing pulse, sway
                  ranges, bobbing, and twinkle envelope.
                </Text>

                {showAdvancedPhysics && (
                  <View style={styles.advancedBody}>
                    <SliderRow
                      label="Screen Margin"
                      value={draft.particleMargin ?? 48}
                      displayValue={`${Math.round(draft.particleMargin ?? 48)}px`}
                      minimumValue={PARTICLE_LIMITS.particleMargin.min}
                      maximumValue={PARTICLE_LIMITS.particleMargin.max}
                      step={PARTICLE_LIMITS.particleMargin.step}
                      accentColor={accentHex}
                      onValueChange={(v) =>
                        updateNumberField("particleMargin", v, 0)
                      }
                    />
                    <SliderRow
                      label="Max Sway Amplitude"
                      value={currentMotion.swayAmpRange[1]}
                      displayValue={`${Math.round(currentMotion.swayAmpRange[1])}px`}
                      minimumValue={PARTICLE_LIMITS.swayAmp.min}
                      maximumValue={PARTICLE_LIMITS.swayAmp.max}
                      step={PARTICLE_LIMITS.swayAmp.step}
                      accentColor={accentHex}
                      onValueChange={(v) =>
                        updateMotionField("swayAmpRange", [
                          Math.min(currentMotion.swayAmpRange[0], v),
                          Math.round(v),
                        ])
                      }
                    />
                    <SliderRow
                      label="Vertical Bob Amp"
                      value={currentMotion.verticalBobAmp}
                      displayValue={`${Math.round(currentMotion.verticalBobAmp)}px`}
                      minimumValue={PARTICLE_LIMITS.verticalBobAmp.min}
                      maximumValue={PARTICLE_LIMITS.verticalBobAmp.max}
                      step={PARTICLE_LIMITS.verticalBobAmp.step}
                      accentColor={accentHex}
                      onValueChange={(v) =>
                        updateMotionField("verticalBobAmp", Math.round(v))
                      }
                    />
                    <SliderRow
                      label="Wind Gust Strength"
                      value={currentMotion.windGustAmp}
                      displayValue={`${Math.round(currentMotion.windGustAmp)} px/s`}
                      minimumValue={PARTICLE_LIMITS.windGustAmp.min}
                      maximumValue={PARTICLE_LIMITS.windGustAmp.max}
                      step={PARTICLE_LIMITS.windGustAmp.step}
                      accentColor={accentHex}
                      onValueChange={(v) =>
                        updateMotionField("windGustAmp", Math.round(v))
                      }
                    />
                    <SliderRow
                      label="Wind Gust Freq"
                      value={currentMotion.windGustFreq}
                      displayValue={currentMotion.windGustFreq.toFixed(2)}
                      minimumValue={PARTICLE_LIMITS.windGustFreq.min}
                      maximumValue={PARTICLE_LIMITS.windGustFreq.max}
                      step={PARTICLE_LIMITS.windGustFreq.step}
                      accentColor={accentHex}
                      onValueChange={(v) =>
                        updateMotionField("windGustFreq", Number(v.toFixed(2)))
                      }
                    />
                    <SliderRow
                      label="Scale Pulse Amp"
                      value={currentMotion.scalePulseAmp}
                      displayValue={currentMotion.scalePulseAmp.toFixed(2)}
                      minimumValue={PARTICLE_LIMITS.scalePulseAmp.min}
                      maximumValue={PARTICLE_LIMITS.scalePulseAmp.max}
                      step={PARTICLE_LIMITS.scalePulseAmp.step}
                      accentColor={accentHex}
                      onValueChange={(v) =>
                        updateMotionField("scalePulseAmp", Number(v.toFixed(2)))
                      }
                    />
                    <SliderRow
                      label="Scale Pulse Freq"
                      value={currentMotion.scalePulseFreq}
                      displayValue={currentMotion.scalePulseFreq.toFixed(1)}
                      minimumValue={PARTICLE_LIMITS.scalePulseFreq.min}
                      maximumValue={PARTICLE_LIMITS.scalePulseFreq.max}
                      step={PARTICLE_LIMITS.scalePulseFreq.step}
                      accentColor={accentHex}
                      onValueChange={(v) =>
                        updateMotionField("scalePulseFreq", Number(v.toFixed(1)))
                      }
                    />
                    <SliderRow
                      label="Twinkle Base"
                      value={currentFade.twinkleBase}
                      displayValue={currentFade.twinkleBase.toFixed(2)}
                      minimumValue={PARTICLE_LIMITS.twinkleBase.min}
                      maximumValue={PARTICLE_LIMITS.twinkleBase.max}
                      step={PARTICLE_LIMITS.twinkleBase.step}
                      accentColor={accentHex}
                      onValueChange={(v) =>
                        updateFadeField("twinkleBase", Number(v.toFixed(2)))
                      }
                    />
                    <SliderRow
                      label="Twinkle Amplitude"
                      value={currentFade.twinkleAmp}
                      displayValue={currentFade.twinkleAmp.toFixed(2)}
                      minimumValue={PARTICLE_LIMITS.twinkleAmp.min}
                      maximumValue={PARTICLE_LIMITS.twinkleAmp.max}
                      step={PARTICLE_LIMITS.twinkleAmp.step}
                      accentColor={accentHex}
                      onValueChange={(v) =>
                        updateFadeField("twinkleAmp", Number(v.toFixed(2)))
                      }
                    />
                    <SliderRow
                      label="Twinkle Frequency"
                      value={currentFade.twinkleFreq}
                      displayValue={currentFade.twinkleFreq.toFixed(1)}
                      minimumValue={PARTICLE_LIMITS.twinkleFreq.min}
                      maximumValue={PARTICLE_LIMITS.twinkleFreq.max}
                      step={PARTICLE_LIMITS.twinkleFreq.step}
                      accentColor={accentHex}
                      onValueChange={(v) =>
                        updateFadeField("twinkleFreq", Number(v.toFixed(1)))
                      }
                    />
                  </View>
                )}
              </View>

              {/* Particle Colors */}
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Particle Colors</Text>
                <View style={styles.swatchRow}>
                  {ACCENT_SWATCHES.map((swatch) => (
                    <TouchableOpacity
                      key={swatch}
                      onPress={() => applyAccentSwatch(swatch)}
                      style={[
                        styles.quickSwatch,
                        { backgroundColor: swatch },
                        accentHex.toLowerCase() === swatch.toLowerCase() &&
                          styles.quickSwatchSelected,
                      ]}
                      accessibilityLabel={`Set accent color ${swatch}`}
                    />
                  ))}
                </View>

                <HexColorField
                  label="Primary Color"
                  value={colorDrafts.primary}
                  previewColor={primaryHex}
                  onChangeText={(text) => updateColorField("primary", text)}
                />
                <HexColorField
                  label="Secondary Color"
                  value={colorDrafts.secondary}
                  previewColor={secondaryHex}
                  onChangeText={(text) => updateColorField("secondary", text)}
                />
                <HexColorField
                  label="Accent Color"
                  value={colorDrafts.accent}
                  previewColor={accentHex}
                  onChangeText={(text) => updateColorField("accent", text)}
                />
                <SliderRow
                  label="Accent Mix"
                  value={draft.accentMix}
                  displayValue={draft.accentMix.toFixed(2)}
                  minimumValue={PARTICLE_LIMITS.accentMix.min}
                  maximumValue={PARTICLE_LIMITS.accentMix.max}
                  step={PARTICLE_LIMITS.accentMix.step}
                  accentColor={accentHex}
                  onValueChange={(v) => updateNumberField("accentMix", v, 2)}
                />
              </View>

              {/* Header Gradient */}
              <View style={styles.card}>
                <View style={styles.spriteHeaderRow}>
                  <View style={styles.spriteHeaderLeft}>
                    <Text style={styles.sectionTitle}>Header Gradient</Text>
                    <View style={styles.valuePill}>
                      <Text style={[styles.valuePillText, { color: accentHex }]}>
                        {headerGradient.length} stops
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={addGradientStop}
                    disabled={
                      headerGradient.length >= HEADER_GRADIENT_LIMITS.maxStops
                    }
                    style={[
                      styles.spriteSmallBtn,
                      { borderColor: accentHex },
                      headerGradient.length >= HEADER_GRADIENT_LIMITS.maxStops &&
                        styles.spriteSmallBtnDisabled,
                    ]}
                  >
                    <Ionicons name="add" size={14} color={accentHex} />
                    <Text
                      style={[styles.spriteSmallBtnText, { color: accentHex }]}
                    >
                      Add Stop
                    </Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.gradientPreviewBar}>
                  <LinearGradient
                    colors={headerGradient as [string, string, ...string[]]}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={StyleSheet.absoluteFill}
                  />
                </View>
                {headerGradient.map((stopColor, idx) => (
                  <View
                    key={`grad-stop-${idx}`}
                    style={styles.gradientStopRow}
                  >
                    <View style={styles.flex}>
                      <HexColorField
                        label={`Stop ${idx + 1}`}
                        value={gradientDrafts[idx] ?? stopColor}
                        previewColor={stopColor}
                        onChangeText={(text) => updateGradientStop(idx, text)}
                      />
                    </View>
                    <View style={styles.gradientStopActions}>
                      <TouchableOpacity
                        onPress={() => moveGradientStop(idx, -1)}
                        disabled={idx === 0}
                        style={[
                          styles.gradientIconBtn,
                          idx === 0 && styles.spriteSmallBtnDisabled,
                        ]}
                      >
                        <Ionicons name="arrow-up" size={14} color="#cbd5e1" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => moveGradientStop(idx, 1)}
                        disabled={idx === headerGradient.length - 1}
                        style={[
                          styles.gradientIconBtn,
                          idx === headerGradient.length - 1 &&
                            styles.spriteSmallBtnDisabled,
                        ]}
                      >
                        <Ionicons name="arrow-down" size={14} color="#cbd5e1" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => removeGradientStop(idx)}
                        disabled={
                          headerGradient.length <=
                          HEADER_GRADIENT_LIMITS.minStops
                        }
                        style={[
                          styles.gradientIconBtn,
                          styles.spriteDeleteBtn,
                          headerGradient.length <=
                            HEADER_GRADIENT_LIMITS.minStops &&
                            styles.spriteSmallBtnDisabled,
                        ]}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={14}
                          color="#fca5a5"
                        />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>

              {/* Export Constants */}
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Export Constants</Text>
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={handleCopyCode}
                    style={[
                      styles.secondaryActionBtn,
                      { borderColor: accentHex },
                    ]}
                  >
                    <Ionicons name="copy-outline" size={16} color={accentHex} />
                    <Text
                      style={[styles.secondaryActionText, { color: accentHex }]}
                    >
                      Copy TS
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleReset} style={styles.resetBtn}>
                    <Ionicons name="refresh-outline" size={16} color="#cbd5e1" />
                    <Text style={styles.resetBtnText}>Reset</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity
                  onPress={() => setShowCode((prev) => !prev)}
                  style={styles.codeToggleBtn}
                >
                  <Text style={styles.codeToggleText}>
                    {showCode
                      ? "Hide seasonalParticles.ts"
                      : "Inspect seasonalParticles.ts"}
                  </Text>
                  <Ionicons
                    name={showCode ? "chevron-up" : "chevron-down"}
                    size={16}
                    color="#94a3b8"
                  />
                </TouchableOpacity>
                {showCode && (
                  <View style={styles.codeBox}>
                    <Text selectable style={styles.codeText}>
                      {generatedCode}
                    </Text>
                  </View>
                )}
              </View>
            </ScrollView>
          </View>
        </Activity>

        <Activity mode={activeTab === "sprites" ? "visible" : "hidden"}>
          <View style={styles.flex}>
            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Mode Switcher: Sandbox vs Full-File AI Rewrite */}
              <View style={styles.card}>
                <View style={styles.subModeRow}>
                  <TouchableOpacity
                    onPress={() => setSpriteEditorMode("sandbox")}
                    style={[
                      styles.subModeBtn,
                      spriteEditorMode === "sandbox" && {
                        borderColor: accentHex,
                        backgroundColor: "rgba(255,255,255,0.08)",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.subModeText,
                        spriteEditorMode === "sandbox" && { color: "#FFFFFF" },
                      ]}
                    >
                      Sandbox Cells
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setSpriteEditorMode("full_files")}
                    style={[
                      styles.subModeBtn,
                      spriteEditorMode === "full_files" && {
                        borderColor: accentHex,
                        backgroundColor: "rgba(255,255,255,0.08)",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.subModeText,
                        spriteEditorMode === "full_files" && {
                          color: "#FFFFFF",
                        },
                      ]}
                    >
                      AI Full-File Rewrite
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={() => handleCopyAiPrompt("sandbox")}
                    style={styles.resetBtn}
                  >
                    <Ionicons
                      name="sparkles-outline"
                      size={14}
                      color="#cbd5e1"
                    />
                    <Text style={styles.resetBtnText}>Cell Prompt</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleCopyAiPrompt("full_files")}
                    style={[
                      styles.secondaryActionBtn,
                      { borderColor: accentHex },
                    ]}
                  >
                    <Ionicons
                      name="sparkles-outline"
                      size={14}
                      color={accentHex}
                    />
                    <Text
                      style={[styles.secondaryActionText, { color: accentHex }]}
                    >
                      Full-File Prompt
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {spriteEditorMode === "sandbox" ? (
                <View style={styles.card}>
                  <View style={styles.spriteHeaderRow}>
                    <View style={styles.spriteHeaderLeft}>
                      <Text style={styles.sectionTitle}>Sprite Cells</Text>
                      <View style={styles.valuePill}>
                        <Text
                          style={[styles.valuePillText, { color: accentHex }]}
                        >
                          {enabledSpriteCount} active
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      onPress={() => setTintThumbPreview((p) => !p)}
                      style={[
                        styles.spriteSmallBtn,
                        tintThumbPreview && { borderColor: accentHex },
                      ]}
                    >
                      <Ionicons
                        name="color-palette-outline"
                        size={14}
                        color={tintThumbPreview ? accentHex : "#94a3b8"}
                      />
                      <Text
                        style={[
                          styles.spriteSmallBtnText,
                          tintThumbPreview && { color: accentHex },
                        ]}
                      >
                        Tint
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <ChipSelector
                    label="Cell Resolution"
                    options={ALLOWED_SPRITE_SIZES}
                    value={resolvedSpriteSize}
                    accentColor={accentHex}
                    formatLabel={(s) => `${s}×${s}`}
                    onSelect={(spriteSize) => {
                      setActivePresetId("");
                      setDraft((prev) => ({ ...prev, spriteSize }));
                    }}
                  />

                  {/* Zoomed cell strip */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.spriteStrip}
                  >
                    {spriteCells.map((cell, idx) => {
                      const parsed = spriteParse.cells[idx];
                      const selected = cell.id === selectedSprite?.id;
                      const hasError = Boolean(parsed?.error);
                      const thumbScale = 64 / resolvedSpriteSize;
                      return (
                        <TouchableOpacity
                          key={cell.id}
                          onPress={() => setSelectedSpriteId(cell.id)}
                          style={[
                            styles.spriteThumbCard,
                            selected && { borderColor: accentHex },
                            hasError && styles.spriteThumbError,
                            !cell.enabled && styles.spriteThumbDisabled,
                          ]}
                        >
                          <View style={styles.spriteThumbCanvasWrap}>
                            {parsed?.element ? (
                              <Canvas style={{ width: 64, height: 64 }}>
                                <Group transform={[{ scale: thumbScale }]}>
                                  {parsed.element}
                                  {tintThumbPreview &&
                                    draft.tintMode !== "preserveColor" && (
                                      <Rect
                                        x={0}
                                        y={0}
                                        width={resolvedSpriteSize}
                                        height={resolvedSpriteSize}
                                        color={accentHex}
                                        blendMode="modulate"
                                      />
                                    )}
                                </Group>
                              </Canvas>
                            ) : (
                              <Ionicons
                                name="alert-circle-outline"
                                size={24}
                                color="#f87171"
                              />
                            )}
                          </View>
                          <Text numberOfLines={1} style={styles.spriteThumbName}>
                            {cell.name.trim() || `Cell ${idx}`}
                          </Text>
                          <Text style={styles.spriteThumbMeta}>
                            {!cell.enabled
                              ? "Hidden"
                              : hasError
                                ? "Error"
                                : `w${cell.weight ?? 1} · Cell ${idx}`}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>

                  {/* Template chips */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.presetRow}
                  >
                    {SPRITE_TEMPLATES.map((tpl) => (
                      <TouchableOpacity
                        key={tpl.id}
                        onPress={() => addSpriteCell(tpl.name, tpl.code)}
                        style={styles.spriteChip}
                      >
                        <Text style={styles.spriteChipText}>{tpl.label}</Text>
                      </TouchableOpacity>
                    ))}
                    <TouchableOpacity
                      onPress={() =>
                        addSpriteCell(
                          `Custom ${spriteCells.length + 1}`,
                          `<Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={10} color="#FFFFFF" />`,
                        )
                      }
                      style={styles.spriteChip}
                    >
                      <Text style={styles.spriteChipText}>+ Blank</Text>
                    </TouchableOpacity>
                  </ScrollView>

                  {selectedSprite && (
                    <View style={styles.spriteEditorBox}>
                      <View style={styles.spriteMetaRow}>
                        <TextInput
                          style={[styles.textInput, styles.flex]}
                          value={selectedSprite.name}
                          onChangeText={(name) => updateSelectedSprite({ name })}
                          placeholder="Sprite name"
                          placeholderTextColor="#64748b"
                        />
                        <TouchableOpacity
                          onPress={() =>
                            updateSelectedSprite({
                              enabled: !selectedSprite.enabled,
                            })
                          }
                          style={[
                            styles.spriteIconBtn,
                            selectedSprite.enabled && {
                              borderColor: accentHex,
                            },
                          ]}
                        >
                          <Ionicons
                            name={
                              selectedSprite.enabled
                                ? "eye-outline"
                                : "eye-off-outline"
                            }
                            size={16}
                            color={
                              selectedSprite.enabled ? accentHex : "#64748b"
                            }
                          />
                        </TouchableOpacity>
                      </View>

                      <View style={styles.spriteToolRow}>
                        <TouchableOpacity
                          onPress={() => moveSelectedSprite(-1)}
                          disabled={selectedSpriteIndex <= 0}
                          style={[
                            styles.spriteSmallBtn,
                            selectedSpriteIndex <= 0 &&
                              styles.spriteSmallBtnDisabled,
                          ]}
                        >
                          <Ionicons
                            name="arrow-back"
                            size={14}
                            color="#cbd5e1"
                          />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => moveSelectedSprite(1)}
                          disabled={
                            selectedSpriteIndex >= spriteCells.length - 1
                          }
                          style={[
                            styles.spriteSmallBtn,
                            selectedSpriteIndex >= spriteCells.length - 1 &&
                              styles.spriteSmallBtnDisabled,
                          ]}
                        >
                          <Ionicons
                            name="arrow-forward"
                            size={14}
                            color="#cbd5e1"
                          />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={duplicateSelectedSprite}
                          style={styles.spriteSmallBtn}
                        >
                          <Ionicons
                            name="duplicate-outline"
                            size={14}
                            color="#cbd5e1"
                          />
                          <Text style={styles.spriteSmallBtnText}>
                            Duplicate
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={removeSelectedSprite}
                          style={[
                            styles.spriteSmallBtn,
                            styles.spriteDeleteBtn,
                          ]}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={14}
                            color="#fca5a5"
                          />
                          <Text style={styles.spriteDeleteBtnText}>Remove</Text>
                        </TouchableOpacity>
                      </View>

                      {/* Per-cell spawn weight / scale / spin multipliers */}
                      <SliderRow
                        label="Spawn Weight"
                        value={selectedSprite.weight ?? 1}
                        displayValue={(selectedSprite.weight ?? 1).toFixed(1)}
                        minimumValue={0.1}
                        maximumValue={10}
                        step={0.1}
                        accentColor={accentHex}
                        onValueChange={(v) =>
                          updateSelectedSprite({ weight: Number(v.toFixed(1)) })
                        }
                      />
                      <SliderRow
                        label="Cell Scale Multiplier"
                        value={selectedSprite.scaleMult ?? 1}
                        displayValue={`${(selectedSprite.scaleMult ?? 1).toFixed(2)}×`}
                        minimumValue={0.2}
                        maximumValue={2.5}
                        step={0.05}
                        accentColor={accentHex}
                        onValueChange={(v) =>
                          updateSelectedSprite({
                            scaleMult: Number(v.toFixed(2)),
                          })
                        }
                      />
                      <SliderRow
                        label="Cell Spin Multiplier (0 = upright)"
                        value={selectedSprite.rotateMult ?? 1}
                        displayValue={(selectedSprite.rotateMult ?? 1).toFixed(2)}
                        minimumValue={-2}
                        maximumValue={2}
                        step={0.1}
                        accentColor={accentHex}
                        onValueChange={(v) =>
                          updateSelectedSprite({
                            rotateMult: Number(v.toFixed(2)),
                          })
                        }
                      />

                      <Text style={styles.inputLabel}>
                        Cell {selectedSpriteIndex} Skia JSX (
                        {resolvedSpriteSize}×{resolvedSpriteSize})
                      </Text>
                      <TextInput
                        style={styles.spriteCodeInput}
                        value={selectedSprite.code}
                        onChangeText={(code) => updateSelectedSprite({ code })}
                        multiline
                        autoCapitalize="none"
                        autoCorrect={false}
                        spellCheck={false}
                        textAlignVertical="top"
                        placeholder='<Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={10} color="#FFFFFF" />'
                        placeholderTextColor="#64748b"
                      />

                      {selectedParsedSprite?.error ? (
                        <View style={[styles.statusBanner, styles.statusError]}>
                          <Ionicons
                            name="alert-circle-outline"
                            size={16}
                            color="#f87171"
                          />
                          <Text
                            style={[
                              styles.statusText,
                              styles.flex,
                              { color: "#fca5a5" },
                            ]}
                          >
                            {selectedParsedSprite.error} (keeping last valid
                            preview)
                          </Text>
                        </View>
                      ) : null}

                      <Text style={styles.helperNote}>
                        Supports: Group, Paint, Circle, Oval, Path, Rect,
                        RoundedRect, Line, Radial/Linear/Sweep/ConicalGradient,
                        BlurMask, Shadow, Dash/Corner/DiscretePathEffect. Vars:
                        SPRITE_SIZE, SPRITE_HALF, haloBlur, crystalBlur,
                        vec(x,y), polar(cx,cy,r,deg), Math.*.
                      </Text>
                    </View>
                  )}

                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      onPress={handleCopySpriteCell}
                      style={styles.resetBtn}
                    >
                      <Ionicons name="copy-outline" size={15} color="#cbd5e1" />
                      <Text style={styles.resetBtnText}>Copy Cell</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={handleCopySpritesFile}
                      style={[
                        styles.secondaryActionBtn,
                        { borderColor: accentHex },
                      ]}
                    >
                      <Ionicons
                        name="code-slash-outline"
                        size={15}
                        color={accentHex}
                      />
                      <Text
                        style={[
                          styles.secondaryActionText,
                          { color: accentHex },
                        ]}
                      >
                        Copy Sprites TSX
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    onPress={handleResetSprites}
                    style={styles.spriteResetLink}
                  >
                    <Ionicons
                      name="refresh-outline"
                      size={14}
                      color="#94a3b8"
                    />
                    <Text style={styles.spriteResetLinkText}>
                      Reset preview sprites to defaults
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.card}>
                  <View style={styles.spriteHeaderRow}>
                    <Text style={styles.sectionTitle}>
                      Full-File AI Rewrite
                    </Text>
                    <TouchableOpacity
                      onPress={handleLoadCurrentIntoRaw}
                      style={styles.spriteSmallBtn}
                    >
                      <Ionicons
                        name="download-outline"
                        size={14}
                        color="#cbd5e1"
                      />
                      <Text style={styles.spriteSmallBtnText}>
                        Seed Current
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.helperNote}>
                    Paste complete TypeScript generated from the Full-File
                    Prompt. Files are validated client-side and in CI (import
                    allowlist, required exports, tsc --noEmit) before pushing or
                    opening a PR.
                  </Text>

                  <Text style={styles.inputLabel}>
                    client/src/constants/seasonalParticles.ts
                  </Text>
                  <TextInput
                    style={styles.rawFileInput}
                    value={rawParticlesInput}
                    onChangeText={setRawParticlesInput}
                    multiline
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    textAlignVertical="top"
                    placeholder="Paste full seasonalParticles.ts (leave empty to skip)"
                    placeholderTextColor="#64748b"
                  />
                  {rawParticlesValidation && (
                    <View
                      style={[
                        styles.statusBanner,
                        rawParticlesValidation.valid
                          ? styles.statusSuccess
                          : styles.statusError,
                      ]}
                    >
                      <Ionicons
                        name={
                          rawParticlesValidation.valid
                            ? "checkmark-circle-outline"
                            : "alert-circle-outline"
                        }
                        size={16}
                        color={
                          rawParticlesValidation.valid ? "#4ade80" : "#f87171"
                        }
                      />
                      <Text
                        style={[
                          styles.statusText,
                          styles.flex,
                          {
                            color: rawParticlesValidation.valid
                              ? "#86efac"
                              : "#fca5a5",
                          },
                        ]}
                      >
                        {rawParticlesValidation.valid
                          ? `Valid (${rawParticlesInput.length} chars)`
                          : rawParticlesValidation.errors.join("\n")}
                      </Text>
                    </View>
                  )}

                  <Text style={styles.inputLabel}>
                    client/src/constants/particleSprites.tsx
                  </Text>
                  <TextInput
                    style={styles.rawFileInput}
                    value={rawSpritesInput}
                    onChangeText={setRawSpritesInput}
                    multiline
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    textAlignVertical="top"
                    placeholder="Paste full particleSprites.tsx (leave empty to skip)"
                    placeholderTextColor="#64748b"
                  />
                  {rawSpritesValidation && (
                    <View
                      style={[
                        styles.statusBanner,
                        rawSpritesValidation.valid
                          ? styles.statusSuccess
                          : styles.statusError,
                      ]}
                    >
                      <Ionicons
                        name={
                          rawSpritesValidation.valid
                            ? "checkmark-circle-outline"
                            : "alert-circle-outline"
                        }
                        size={16}
                        color={
                          rawSpritesValidation.valid ? "#4ade80" : "#f87171"
                        }
                      />
                      <Text
                        style={[
                          styles.statusText,
                          styles.flex,
                          {
                            color: rawSpritesValidation.valid
                              ? "#86efac"
                              : "#fca5a5",
                          },
                        ]}
                      >
                        {rawSpritesValidation.valid
                          ? `Valid (${rawSpritesInput.length} chars)${rawSpritesValidation.warnings.length ? `\n${rawSpritesValidation.warnings.join("\n")}` : ""}`
                          : rawSpritesValidation.errors.join("\n")}
                      </Text>
                    </View>
                  )}

                  <TouchableOpacity
                    onPress={() => setShowPublishModal(true)}
                    style={[styles.publishBtn, { backgroundColor: accentHex }]}
                  >
                    <Ionicons name="logo-github" size={18} color="#05080F" />
                    <Text style={styles.publishBtnText}>
                      Review & Rewrite on GitHub
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
          </View>
        </Activity>
      </KeyboardAvoidingView>

      {/* GitHub Publish Modal */}
      <Modal
        visible={showPublishModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowPublishModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View style={styles.publishHeaderRow}>
                <Ionicons name="logo-github" size={20} color="#FFFFFF" />
                <Text style={styles.sectionTitle}>Publish to GitHub</Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowPublishModal(false)}
                style={styles.iconCircleBtn}
              >
                <Ionicons name="close" size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalBody}
            >
              <Text style={styles.helperNote}>
                Active mode:{" "}
                <Text style={{ color: accentHex, fontWeight: "700" }}>
                  {activePublishMode === "raw_files"
                    ? "Full-File AI Rewrite"
                    : "Sandbox Config + Cells"}
                </Text>
              </Text>

              <View style={styles.rowGap}>
                <View style={styles.flex}>
                  <Text style={styles.inputLabel}>Owner</Text>
                  <TextInput
                    style={styles.textInput}
                    value={repoPrefs.owner}
                    onChangeText={(v) => updateRepoField("owner", v)}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="octocat"
                    placeholderTextColor="#64748b"
                  />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.inputLabel}>Repository</Text>
                  <TextInput
                    style={styles.textInput}
                    value={repoPrefs.repo}
                    onChangeText={(v) => updateRepoField("repo", v)}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="musicApp"
                    placeholderTextColor="#64748b"
                  />
                </View>
              </View>

              <View style={styles.rowGap}>
                <View style={styles.flex}>
                  <Text style={styles.inputLabel}>Base Branch</Text>
                  <TextInput
                    style={styles.textInput}
                    value={repoPrefs.baseBranch}
                    onChangeText={(v) => updateRepoField("baseBranch", v)}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="main"
                    placeholderTextColor="#64748b"
                  />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.inputLabel}>Event Type</Text>
                  <TextInput
                    style={styles.textInput}
                    value={repoPrefs.eventType}
                    onChangeText={(v) => updateRepoField("eventType", v)}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder={DEFAULT_DISPATCH_EVENT_TYPE}
                    placeholderTextColor="#64748b"
                  />
                </View>
              </View>

              <Text style={styles.inputLabel}>
                GitHub Access Token (memory-only)
              </Text>
              <View style={styles.tokenRow}>
                <TextInput
                  style={[styles.textInput, styles.flex]}
                  value={githubToken}
                  onChangeText={setGithubToken}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry={!showToken}
                  placeholder="ghp_... or github_pat_..."
                  placeholderTextColor="#64748b"
                />
                <TouchableOpacity
                  onPress={() => setShowToken((prev) => !prev)}
                  style={styles.eyeBtn}
                >
                  <Ionicons
                    name={showToken ? "eye-off-outline" : "eye-outline"}
                    size={18}
                    color="#cbd5e1"
                  />
                </TouchableOpacity>
              </View>

              <Text style={styles.inputLabel}>Label</Text>
              <TextInput
                style={styles.textInput}
                value={releaseLabel}
                onChangeText={setReleaseLabel}
                placeholder="Solstice Winter"
                placeholderTextColor="#64748b"
              />

              <Text style={styles.inputLabel}>Release Note (optional)</Text>
              <TextInput
                style={styles.textInput}
                value={releaseNotes}
                onChangeText={setReleaseNotes}
                placeholder="Slower frost drift"
                placeholderTextColor="#64748b"
              />

              {activePublishMode === "cells" && (
                <View style={styles.switchRow}>
                  <View style={styles.flex}>
                    <Text style={styles.controlLabel}>
                      Include Sprite Cells ({enabledSpriteCount} active)
                    </Text>
                    <Text style={styles.helperNote}>
                      Also update client/src/constants/particleSprites.tsx
                    </Text>
                  </View>
                  <Switch
                    value={includeSpritesInPublish}
                    onValueChange={setIncludeSpritesInPublish}
                    trackColor={{
                      false: "rgba(255,255,255,0.18)",
                      true: accentHex,
                    }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              )}

              <View style={styles.switchRow}>
                <View style={styles.flex}>
                  <Text style={styles.controlLabel}>Open Pull Request</Text>
                  <Text style={styles.helperNote}>
                    Review diffs safely before merging & deploying to EAS.
                  </Text>
                </View>
                <Switch
                  value={createPr}
                  onValueChange={setCreatePr}
                  trackColor={{
                    false: "rgba(255,255,255,0.18)",
                    true: accentHex,
                  }}
                  thumbColor="#FFFFFF"
                />
              </View>

              {activePublishMode === "raw_files" && (
                <View style={styles.switchRow}>
                  <View style={styles.flex}>
                    <Text style={styles.controlLabel}>
                      Direct Git Data API
                    </Text>
                    <Text style={styles.helperNote}>
                      Atomic commit bypassing the 65 KB dispatch limit (auto-on
                      for large files).
                    </Text>
                  </View>
                  <Switch
                    value={useDirectGitApi}
                    onValueChange={setUseDirectGitApi}
                    trackColor={{
                      false: "rgba(255,255,255,0.18)",
                      true: accentHex,
                    }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              )}

              {publishResult && (
                <View
                  style={[
                    styles.statusBanner,
                    publishResult.ok ? styles.statusSuccess : styles.statusError,
                  ]}
                >
                  <Ionicons
                    name={
                      publishResult.ok
                        ? "checkmark-circle-outline"
                        : "alert-circle-outline"
                    }
                    size={18}
                    color={publishResult.ok ? "#4ade80" : "#f87171"}
                  />
                  <View style={styles.flex}>
                    <Text
                      style={[
                        styles.statusText,
                        { color: publishResult.ok ? "#86efac" : "#fca5a5" },
                      ]}
                    >
                      {publishResult.message}
                    </Text>
                    {publishResult.prUrl ? (
                      <TouchableOpacity
                        onPress={() => {
                          Clipboard.setString(publishResult.prUrl ?? "");
                          Toast.show("Copied PR URL", "success");
                        }}
                      >
                        <Text
                          style={[styles.statusSubText, { color: accentHex }]}
                        >
                          {publishResult.prUrl} (tap to copy)
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                    {publishResult.publishedAt && (
                      <Text style={styles.statusSubText}>
                        HTTP {publishResult.status} ·{" "}
                        {publishResult.method ?? "dispatch"} ·{" "}
                        {publishResult.publishedAt}
                      </Text>
                    )}
                  </View>
                </View>
              )}

              <TouchableOpacity
                onPress={handlePublishPress}
                disabled={isPublishing}
                activeOpacity={0.85}
                style={[
                  styles.publishBtn,
                  { backgroundColor: accentHex },
                  isPublishing && styles.publishBtnDisabled,
                ]}
              >
                {isPublishing ? (
                  <ActivityIndicator color="#05080F" size="small" />
                ) : (
                  <>
                    <Ionicons
                      name={createPr ? "git-pull-request-outline" : "rocket-outline"}
                      size={18}
                      color="#05080F"
                    />
                    <Text style={styles.publishBtnText}>
                      {createPr ? "Create Pull Request" : "Publish to Production"}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#000000",
  },
  accessContainer: {
    flex: 1,
    backgroundColor: "#000000",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  accessTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "600",
  },
  accessBackBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  accessBackText: {
    color: "#f9c1e9",
    fontSize: 16,
  },
  flex: {
    flex: 1,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 8,
    gap: 8,
  },
  iconCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  topTitleWrap: {
    flex: 1,
  },
  screenTitle: {
    color: "#FFFFFF",
    fontSize: 19,
    fontWeight: "800",
  },
  screenSubtitle: {
    color: "#94a3b8",
    fontSize: 11,
    marginTop: 1,
  },
  copyTopBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  copyTopBtnText: {
    color: "#05080F",
    fontSize: 13,
    fontWeight: "800",
  },
  previewStage: {
    height: 176,
    marginHorizontal: 14,
    marginBottom: 8,
    borderRadius: 22,
    overflow: "hidden",
    backgroundColor: "#06080D",
    borderWidth: 1,
    justifyContent: "space-between",
    padding: 12,
  },
  previewTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(0,0,0,0.62)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  badgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.7,
  },
  metaBadgeText: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 10.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  previewFooterCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(10,12,18,0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    borderRadius: 14,
    padding: 10,
  },
  previewAccentBar: {
    width: 4,
    height: 28,
    borderRadius: 2,
  },
  previewTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  previewMeta: {
    color: "#94a3b8",
    fontSize: 11,
    marginTop: 2,
  },
  tabBar: {
    flexDirection: "row",
    marginHorizontal: 14,
    marginBottom: 8,
    gap: 8,
  },
  tabBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    backgroundColor: "#0E1015",
  },
  tabBtnActive: {
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  tabBtnText: {
    color: "#94a3b8",
    fontSize: 13.5,
    fontWeight: "700",
  },
  errorDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#f87171",
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 2,
    paddingBottom: 42,
    gap: 12,
  },
  presetRow: {
    gap: 8,
    paddingVertical: 2,
  },
  presetChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "#111318",
  },
  presetDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  presetChipText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontWeight: "600",
  },
  chipSection: {
    gap: 4,
  },
  chipRow: {
    gap: 6,
    paddingVertical: 2,
  },
  optionChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "#07090D",
  },
  optionChipText: {
    color: "#cbd5e1",
    fontSize: 12,
    fontWeight: "600",
  },
  card: {
    backgroundColor: "#0E1015",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    padding: 14,
    gap: 8,
  },
  sectionTitle: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontWeight: "800",
  },
  advancedBody: {
    gap: 4,
    marginTop: 4,
  },
  publishHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  helperNote: {
    color: "#7c8899",
    fontSize: 11.5,
    lineHeight: 16,
  },
  sliderRow: {
    gap: 2,
    marginTop: 2,
  },
  sliderLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  controlLabel: {
    color: "#e2e8f0",
    fontSize: 13,
    fontWeight: "600",
  },
  valuePill: {
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  valuePillText: {
    fontSize: 11.5,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  slider: {
    width: "100%",
    height: 34,
  },
  swatchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
  },
  quickSwatch: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.22)",
  },
  quickSwatchSelected: {
    borderColor: "#FFFFFF",
    transform: [{ scale: 1.12 }],
  },
  gradientPreviewBar: {
    height: 18,
    borderRadius: 9,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
  },
  gradientStopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  gradientStopActions: {
    flexDirection: "row",
    gap: 5,
    paddingTop: 24,
  },
  gradientIconBtn: {
    width: 34,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "#07090D",
    alignItems: "center",
    justifyContent: "center",
  },
  colorFieldWrap: {
    gap: 2,
  },
  colorInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#07090D",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  inputInvalid: {
    borderColor: "#f87171",
  },
  colorSwatch: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
  },
  colorTextInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 13.5,
    paddingVertical: 0,
  },
  fieldError: {
    color: "#fca5a5",
    fontSize: 11,
    marginTop: 2,
  },
  inputLabel: {
    color: "#94a3b8",
    fontSize: 11,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.55,
    marginTop: 4,
    marginBottom: 3,
  },
  rowGap: {
    flexDirection: "row",
    gap: 10,
  },
  textInput: {
    backgroundColor: "#07090D",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    borderRadius: 12,
    color: "#FFFFFF",
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13.5,
  },
  actionRow: {
    flexDirection: "row",
    gap: 8,
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 13,
    borderWidth: 1,
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  secondaryActionText: {
    fontSize: 13,
    fontWeight: "700",
  },
  resetBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "rgba(255,255,255,0.04)",
  },
  resetBtnText: {
    color: "#cbd5e1",
    fontSize: 13,
    fontWeight: "700",
  },
  codeToggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  codeToggleText: {
    color: "#cbd5e1",
    fontSize: 13,
    fontWeight: "600",
  },
  codeBox: {
    backgroundColor: "#06080D",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    padding: 12,
  },
  codeText: {
    color: "#a5f3fc",
    fontSize: 11,
    lineHeight: 15.5,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
  },
  subModeRow: {
    flexDirection: "row",
    gap: 8,
  },
  subModeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "#07090D",
    alignItems: "center",
  },
  subModeText: {
    color: "#94a3b8",
    fontSize: 12.5,
    fontWeight: "700",
  },
  tokenRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  eyeBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "#07090D",
    alignItems: "center",
    justifyContent: "center",
  },
  statusBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    marginTop: 4,
  },
  statusSuccess: {
    backgroundColor: "rgba(20, 83, 45, 0.35)",
    borderColor: "rgba(74, 222, 128, 0.45)",
  },
  statusError: {
    backgroundColor: "rgba(127, 29, 29, 0.35)",
    borderColor: "rgba(248, 113, 113, 0.45)",
  },
  statusText: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 16.5,
  },
  statusSubText: {
    color: "#94a3b8",
    fontSize: 11,
    marginTop: 2,
  },
  publishBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 13,
    borderRadius: 15,
    marginTop: 6,
  },
  publishBtnDisabled: {
    opacity: 0.65,
  },
  publishBtnText: {
    color: "#05080F",
    fontSize: 14.5,
    fontWeight: "800",
  },
  spriteHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  spriteHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  spriteStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  spriteThumbCard: {
    width: 86,
    alignItems: "center",
    padding: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "#07090D",
    gap: 3,
  },
  spriteThumbError: {
    borderColor: "#f87171",
  },
  spriteThumbDisabled: {
    opacity: 0.45,
  },
  spriteThumbCanvasWrap: {
    width: 66,
    height: 66,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    backgroundColor: "#030508",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  spriteThumbName: {
    color: "#e2e8f0",
    fontSize: 11,
    fontWeight: "700",
    maxWidth: "100%",
  },
  spriteThumbMeta: {
    color: "#64748b",
    fontSize: 9.5,
    fontWeight: "600",
  },
  spriteChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "#141821",
  },
  spriteChipText: {
    color: "#e2e8f0",
    fontSize: 12,
    fontWeight: "600",
  },
  spriteEditorBox: {
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    backgroundColor: "#07090D",
  },
  spriteMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  spriteIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "#0E1015",
    alignItems: "center",
    justifyContent: "center",
  },
  spriteToolRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  spriteSmallBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "#0E1015",
  },
  spriteSmallBtnDisabled: {
    opacity: 0.35,
  },
  spriteSmallBtnText: {
    color: "#cbd5e1",
    fontSize: 11.5,
    fontWeight: "600",
  },
  spriteDeleteBtn: {
    borderColor: "rgba(248, 113, 113, 0.35)",
    backgroundColor: "rgba(127, 29, 29, 0.25)",
  },
  spriteDeleteBtnText: {
    color: "#fca5a5",
    fontSize: 11.5,
    fontWeight: "600",
  },
  spriteCodeInput: {
    minHeight: 168,
    maxHeight: 280,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "#040609",
    color: "#a5f3fc",
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
  },
  rawFileInput: {
    minHeight: 150,
    maxHeight: 260,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "#040609",
    color: "#e2e8f0",
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 11,
    lineHeight: 15.5,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
  },
  spriteResetLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 4,
  },
  spriteResetLinkText: {
    color: "#94a3b8",
    fontSize: 12,
    fontWeight: "600",
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    backgroundColor: "#07090D",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    maxHeight: "88%",
    backgroundColor: "#0E1015",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 10,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalBody: {
    gap: 8,
    paddingBottom: 12,
  },
});

export default ThemeStudio;
