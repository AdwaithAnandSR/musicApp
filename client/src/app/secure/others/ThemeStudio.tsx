import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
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

import { SeasonalSkiaBackground } from "@components/SeasonalSkiaBackground";
import { GlassCard } from "@components/kinetic/GlassCard";
import { SkiaMicroVisualizer } from "@components/kinetic/SkiaMicroVisualizer";
import {
  DEFAULT_SEASONAL_THEME,
  PARTICLE_LIMITS,
  parseColorToRGBA,
} from "@constants/seasonalThemeSchema";
import type {
  BuiltInShaderType,
  SeasonalThemeConfig,
} from "@constants/seasonalThemeSchema";
import { useTheme } from "@context/ThemeContext";
import Toast from "@services/Toast.js";
import {
  DEFAULT_DISPATCH_EVENT_TYPE,
  publishThemeToGitHub,
} from "@services/githubThemePublisher";
import type { GitHubPublishResult } from "@services/githubThemePublisher";
import { storage } from "@services/storage.js";

const REPO_PREFS_STORAGE_KEY = "theme_studio_github_repo_v1";

interface RepoPrefs {
  owner: string;
  repo: string;
  eventType: string;
}

interface ColorDrafts {
  accent: string;
  accentGlow: string;
  background: string;
  surface: string;
  gradient0: string;
  gradient1: string;
  gradient2: string;
}

interface PresetOption {
  id: string;
  label: string;
  shaderType: BuiltInShaderType;
  theme: SeasonalThemeConfig;
}

const SEASONAL_PRESETS: PresetOption[] = [
  {
    id: "winter",
    label: "Winter",
    shaderType: "fluid_aurora_snow",
    theme: DEFAULT_SEASONAL_THEME,
  },
  {
    id: "spring",
    label: "Spring",
    shaderType: "spring_petals",
    theme: {
      themeName: "Sakura Bloom '27",
      version: "2.0.0",
      colors: {
        background: "#120B18",
        surface: "rgba(38, 20, 44, 0.72)",
        accent: "#FF8EC7",
        accentGlow: "#FF8EC744",
        textPrimary: "#FFFFFF",
        textSecondary: "#B7A6BE",
        gradient: ["#120B18", "#2B142E", "#190C24"],
      },
      skia: {
        shaderType: "spring_petals",
        particleCount: 96,
        particleSpeed: 0.45,
        waveFrequency: 0.85,
        blurAmount: 20,
        chromaticAberration: 0.22,
      },
      reanimated: {
        springConfig: { damping: 16, stiffness: 105, mass: 0.85 },
      },
    },
  },
  {
    id: "summer",
    label: "Summer",
    shaderType: "summer_ember",
    theme: {
      themeName: "Solar Dusk '26",
      version: "2.1.0",
      colors: {
        background: "#140A08",
        surface: "rgba(42, 20, 14, 0.72)",
        accent: "#FF8A3D",
        accentGlow: "#FF8A3D44",
        textPrimary: "#FFFFFF",
        textSecondary: "#C2A79A",
        gradient: ["#140A08", "#2A120C", "#1B090C"],
      },
      skia: {
        shaderType: "summer_ember",
        particleCount: 110,
        particleSpeed: 0.55,
        waveFrequency: 0.92,
        blurAmount: 28,
        chromaticAberration: 0.3,
      },
      reanimated: {
        springConfig: { damping: 14, stiffness: 125, mass: 0.75 },
      },
    },
  },
  {
    id: "autumn",
    label: "Autumn",
    shaderType: "autumn_drift",
    theme: {
      themeName: "Amber Drift '26",
      version: "2.2.0",
      colors: {
        background: "#120D0A",
        surface: "rgba(38, 26, 20, 0.72)",
        accent: "#F5A65B",
        accentGlow: "#F5A65B44",
        textPrimary: "#FFFFFF",
        textSecondary: "#B8A698",
        gradient: ["#120D0A", "#261812", "#170E0B"],
      },
      skia: {
        shaderType: "autumn_drift",
        particleCount: 84,
        particleSpeed: 0.5,
        waveFrequency: 0.76,
        blurAmount: 18,
        chromaticAberration: 0.18,
      },
      reanimated: {
        springConfig: { damping: 17, stiffness: 95, mass: 0.9 },
      },
    },
  },
];

const SHADER_OPTIONS: { id: BuiltInShaderType; label: string }[] = [
  { id: "fluid_aurora_snow", label: "Aurora" },
  { id: "spring_petals", label: "Petals" },
  { id: "summer_ember", label: "Ember" },
  { id: "autumn_drift", label: "Autumn" },
];

const ACCENT_SWATCHES = [
  "#00E5FF",
  "#FF8EC7",
  "#FF8A3D",
  "#F5A65B",
  "#22F97E",
  "#A78BFA",
  "#F60787",
] as const;

const createColorDrafts = (config: SeasonalThemeConfig): ColorDrafts => ({
  accent: config.colors.accent,
  accentGlow: config.colors.accentGlow,
  background: config.colors.background,
  surface: config.colors.surface,
  gradient0: config.colors.gradient[0],
  gradient1: config.colors.gradient[1],
  gradient2: config.colors.gradient[2],
});

const cloneTheme = (config: SeasonalThemeConfig): SeasonalThemeConfig => ({
  ...config,
  colors: {
    ...config.colors,
    gradient: [...config.colors.gradient] as [string, string, string, ...string[]],
  },
  skia: { ...config.skia },
  reanimated: {
    ...config.reanimated,
    springConfig: { ...config.reanimated.springConfig },
  },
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
      };
    }
  } catch {
    // Ignore malformed preferences.
  }
  return {
    owner: envOwner,
    repo: envRepo,
    eventType: DEFAULT_DISPATCH_EVENT_TYPE,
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

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  displayValue,
  minimumValue,
  maximumValue,
  step,
  accentColor,
  onValueChange,
}) => (
  <View style={styles.sliderRow}>
    <View style={styles.sliderLabelRow}>
      <Text style={styles.controlLabel}>{label}</Text>
      <View
        style={[
          styles.valuePill,
          { borderColor: "rgba(255,255,255,0.16)" },
        ]}
      >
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

interface ColorFieldProps {
  label: string;
  value: string;
  isValid: boolean;
  previewColor: string;
  onChangeText: (text: string) => void;
}

const ColorField: React.FC<ColorFieldProps> = ({
  label,
  value,
  isValid,
  previewColor,
  onChangeText,
}) => (
  <View style={styles.colorFieldWrap}>
    <Text style={styles.inputLabel}>{label}</Text>
    <View
      style={[
        styles.colorInputRow,
        !isValid && styles.inputInvalid,
      ]}
    >
      <View
        style={[
          styles.colorSwatch,
          { backgroundColor: previewColor },
        ]}
      />
      <TextInput
        style={styles.colorTextInput}
        value={value}
        onChangeText={onChangeText}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="#00E5FF"
        placeholderTextColor="#64748b"
      />
    </View>
    {!isValid && (
      <Text style={styles.fieldError}>Use hex (#RGB/#RRGGBB/#RRGGBBAA) or rgba()</Text>
    )}
  </View>
);

const ThemeStudio = () => {
  const { theme: activeTheme, applyThemeJson, resetTheme } = useTheme();

  const [draftTheme, setDraftTheme] = useState<SeasonalThemeConfig>(() =>
    cloneTheme(activeTheme),
  );
  const [colorDrafts, setColorDrafts] = useState<ColorDrafts>(() =>
    createColorDrafts(activeTheme),
  );
  const [showJson, setShowJson] = useState<boolean>(false);

  const [repoPrefs, setRepoPrefs] = useState<RepoPrefs>(() => readRepoPrefs());
  const [githubToken, setGithubToken] = useState<string>("");
  const [showToken, setShowToken] = useState<boolean>(false);
  const [releaseNotes, setReleaseNotes] = useState<string>("");
  const [isPublishing, setIsPublishing] = useState<boolean>(false);
  const [publishResult, setPublishResult] =
    useState<GitHubPublishResult | null>(null);

  const accent = draftTheme.colors.accent;
  const serializedJson = useMemo(
    () => JSON.stringify(draftTheme, null, 2),
    [draftTheme],
  );

  const updateColorField = (field: keyof ColorDrafts, rawText: string) => {
    setColorDrafts((prev) => ({ ...prev, [field]: rawText }));
    const trimmed = rawText.trim();
    if (parseColorToRGBA(trimmed) === null) return;

    setDraftTheme((prev) => {
      if (field === "gradient0" || field === "gradient1" || field === "gradient2") {
        const nextGradient = [...prev.colors.gradient] as [
          string,
          string,
          string,
          ...string[],
        ];
        const idx = field === "gradient0" ? 0 : field === "gradient1" ? 1 : 2;
        nextGradient[idx] = trimmed;
        return {
          ...prev,
          colors: { ...prev.colors, gradient: nextGradient },
        };
      }
      return {
        ...prev,
        colors: { ...prev.colors, [field]: trimmed },
      };
    });
  };

  const applyAccentSwatch = (hex: string) => {
    Haptics.selectionAsync().catch(() => {});
    const glowHex = `${hex}44`;
    setColorDrafts((prev) => ({
      ...prev,
      accent: hex,
      accentGlow: glowHex,
    }));
    setDraftTheme((prev) => ({
      ...prev,
      colors: {
        ...prev.colors,
        accent: hex,
        accentGlow: glowHex,
      },
    }));
  };

  const selectPreset = (preset: PresetOption) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const next = cloneTheme(preset.theme);
    setDraftTheme(next);
    setColorDrafts(createColorDrafts(next));
    setPublishResult(null);
  };

  const handleApplyLocally = () => {
    const result = applyThemeJson(
      draftTheme as unknown as Record<string, unknown>,
      { persist: true },
    );
    if (result.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      Toast.show("Theme applied locally", "success");
    } else {
      Toast.show(result.warnings[0] ?? "Invalid theme config", "error");
    }
  };

  const handleReset = () => {
    Alert.alert(
      "Reset Theme",
      "Revert to the bundled Solstice Winter default theme?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset",
          style: "destructive",
          onPress: () => {
            resetTheme();
            const next = cloneTheme(DEFAULT_SEASONAL_THEME);
            setDraftTheme(next);
            setColorDrafts(createColorDrafts(next));
            setPublishResult(null);
            Toast.show("Reset to default theme", "info");
          },
        },
      ],
    );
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

    const result = await publishThemeToGitHub({
      owner: repoPrefs.owner,
      repo: repoPrefs.repo,
      token: githubToken,
      eventType: repoPrefs.eventType,
      notes: releaseNotes,
      theme: draftTheme,
    });

    setPublishResult(result);
    setIsPublishing(false);

    if (result.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      Toast.show("Dispatched to GitHub!", "success");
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

    Alert.alert(
      "Publish to Production",
      `Dispatch "${draftTheme.themeName}" v${draftTheme.version} to ${cleanOwner}/${cleanRepo} (${repoPrefs.eventType || DEFAULT_DISPATCH_EVENT_TYPE})?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Publish",
          style: "default",
          onPress: () => {
            void executePublish();
          },
        },
      ],
    );
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/secure/(tabs)/AdminPanel");
    }
  };

  return (
    <SafeAreaView
      style={[
        styles.safeArea,
        { backgroundColor: draftTheme.colors.background },
      ]}
    >
      <StatusBar barStyle="light-content" />
      <SeasonalSkiaBackground
        themeOverride={draftTheme}
        particleCountOverride={Math.min(48, draftTheme.skia.particleCount)}
        style={styles.subtlePageBackdrop}
      />

      {/* Top Navigation Bar */}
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
            Live SkSL shader & GitHub dispatch
          </Text>
        </View>

        <TouchableOpacity
          onPress={handleApplyLocally}
          style={[
            styles.applyTopBtn,
            { backgroundColor: accent },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Apply theme locally"
        >
          <Text style={styles.applyTopBtnText}>Apply</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Live Canvas Preview Stage */}
          <View
            style={[
              styles.previewStage,
              {
                borderColor: accent,
                shadowColor: accent,
              },
            ]}
          >
            <SeasonalSkiaBackground
              themeOverride={draftTheme}
              particleCountOverride={draftTheme.skia.particleCount}
            />

            <View style={styles.previewTopRow} pointerEvents="none">
              <View style={styles.liveBadge}>
                <View style={[styles.liveDot, { backgroundColor: accent }]} />
                <Text style={styles.liveBadgeText}>LIVE CANVAS</Text>
              </View>
              <View style={styles.shaderBadge}>
                <Text style={styles.shaderBadgeText}>
                  {draftTheme.skia.shaderType}
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.previewMockCard,
                {
                  backgroundColor: draftTheme.colors.surface,
                  borderColor: "rgba(255,255,255,0.2)",
                },
              ]}
              pointerEvents="none"
            >
              <View
                style={[
                  styles.previewThumb,
                  { borderColor: accent },
                ]}
              >
                <LinearGradient
                  colors={[
                    draftTheme.colors.gradient[1],
                    draftTheme.colors.accentGlow,
                  ]}
                  style={StyleSheet.absoluteFill}
                />
                <SkiaMicroVisualizer
                  isPlaying={true}
                  variant="thumbnail"
                  color={accent}
                  width={26}
                  height={18}
                />
              </View>
              <View style={styles.previewMockText}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.previewThemeTitle,
                    { color: draftTheme.colors.textPrimary },
                  ]}
                >
                  {draftTheme.themeName}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.previewThemeMeta,
                    { color: draftTheme.colors.textSecondary },
                  ]}
                >
                  v{draftTheme.version} · {draftTheme.skia.particleCount}{" "}
                  particles · blur {Math.round(draftTheme.skia.blurAmount)}
                </Text>
              </View>
            </View>
          </View>

          {/* Quick Seasonal Presets */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.presetRow}
          >
            {SEASONAL_PRESETS.map((preset) => {
              const selected =
                draftTheme.skia.shaderType === preset.shaderType;
              return (
                <TouchableOpacity
                  key={preset.id}
                  onPress={() => selectPreset(preset)}
                  style={[
                    styles.presetChip,
                    selected && {
                      borderColor: preset.theme.colors.accent,
                      backgroundColor: preset.theme.colors.accentGlow,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.presetDot,
                      { backgroundColor: preset.theme.colors.accent },
                    ]}
                  />
                  <Text style={styles.presetChipText}>{preset.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Identity */}
          <GlassCard
            elevation="subtle"
            borderRadius={22}
            interactive={false}
            style={styles.sectionCard}
            contentStyle={styles.sectionContent}
          >
            <Text style={styles.sectionTitle}>Identity</Text>
            <View style={styles.rowGap}>
              <View style={styles.flex2}>
                <Text style={styles.inputLabel}>Theme Name</Text>
                <TextInput
                  style={styles.textInput}
                  value={draftTheme.themeName}
                  onChangeText={(themeName) =>
                    setDraftTheme((prev) => ({ ...prev, themeName }))
                  }
                  placeholder="Solstice Winter '26"
                  placeholderTextColor="#64748b"
                />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.inputLabel}>Version</Text>
                <TextInput
                  style={styles.textInput}
                  value={draftTheme.version}
                  onChangeText={(version) =>
                    setDraftTheme((prev) => ({ ...prev, version }))
                  }
                  placeholder="1.4.2"
                  placeholderTextColor="#64748b"
                  autoCapitalize="none"
                />
              </View>
            </View>
          </GlassCard>

          {/* Skia Shader Parameters */}
          <GlassCard
            elevation="subtle"
            borderRadius={22}
            interactive={false}
            style={styles.sectionCard}
            contentStyle={styles.sectionContent}
          >
            <Text style={styles.sectionTitle}>Skia Shader & Particles</Text>
            <View style={styles.chipWrap}>
              {SHADER_OPTIONS.map((opt) => {
                const isSelected = draftTheme.skia.shaderType === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    onPress={() =>
                      setDraftTheme((prev) => ({
                        ...prev,
                        skia: { ...prev.skia, shaderType: opt.id },
                      }))
                    }
                    style={[
                      styles.shaderChip,
                      isSelected && {
                        borderColor: accent,
                        backgroundColor: draftTheme.colors.accentGlow,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.shaderChipText,
                        isSelected && { color: "#FFFFFF" },
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <SliderRow
              label="Wave Frequency"
              value={draftTheme.skia.waveFrequency}
              displayValue={draftTheme.skia.waveFrequency.toFixed(2)}
              minimumValue={0}
              maximumValue={3}
              step={0.02}
              accentColor={accent}
              onValueChange={(waveFrequency) =>
                setDraftTheme((prev) => ({
                  ...prev,
                  skia: {
                    ...prev.skia,
                    waveFrequency: Number(waveFrequency.toFixed(2)),
                  },
                }))
              }
            />

            <SliderRow
              label="Particle Count"
              value={draftTheme.skia.particleCount}
              displayValue={String(Math.round(draftTheme.skia.particleCount))}
              minimumValue={PARTICLE_LIMITS.minCount}
              maximumValue={250}
              step={1}
              accentColor={accent}
              onValueChange={(particleCount) =>
                setDraftTheme((prev) => ({
                  ...prev,
                  skia: {
                    ...prev.skia,
                    particleCount: Math.round(particleCount),
                  },
                }))
              }
            />

            <SliderRow
              label="Particle Speed"
              value={draftTheme.skia.particleSpeed}
              displayValue={draftTheme.skia.particleSpeed.toFixed(2)}
              minimumValue={0}
              maximumValue={2.5}
              step={0.05}
              accentColor={accent}
              onValueChange={(particleSpeed) =>
                setDraftTheme((prev) => ({
                  ...prev,
                  skia: {
                    ...prev.skia,
                    particleSpeed: Number(particleSpeed.toFixed(2)),
                  },
                }))
              }
            />

            <SliderRow
              label="Blur Amount"
              value={draftTheme.skia.blurAmount}
              displayValue={`${Math.round(draftTheme.skia.blurAmount)}px`}
              minimumValue={PARTICLE_LIMITS.minBlurAmount}
              maximumValue={PARTICLE_LIMITS.maxBlurAmount}
              step={1}
              accentColor={accent}
              onValueChange={(blurAmount) =>
                setDraftTheme((prev) => ({
                  ...prev,
                  skia: { ...prev.skia, blurAmount: Math.round(blurAmount) },
                }))
              }
            />

            <SliderRow
              label="Chromatic Aberration"
              value={draftTheme.skia.chromaticAberration}
              displayValue={draftTheme.skia.chromaticAberration.toFixed(2)}
              minimumValue={0}
              maximumValue={1.5}
              step={0.02}
              accentColor={accent}
              onValueChange={(chromaticAberration) =>
                setDraftTheme((prev) => ({
                  ...prev,
                  skia: {
                    ...prev.skia,
                    chromaticAberration: Number(chromaticAberration.toFixed(2)),
                  },
                }))
              }
            />
          </GlassCard>

          {/* Dynamic Colors & Gradient Array */}
          <GlassCard
            elevation="subtle"
            borderRadius={22}
            interactive={false}
            style={styles.sectionCard}
            contentStyle={styles.sectionContent}
          >
            <Text style={styles.sectionTitle}>Colors & Gradient Array</Text>

            <View style={styles.gradientPreviewBar}>
              <LinearGradient
                colors={[
                  draftTheme.colors.gradient[0],
                  draftTheme.colors.gradient[1],
                  draftTheme.colors.gradient[2],
                ]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFill}
              />
            </View>

            <View style={styles.swatchRow}>
              {ACCENT_SWATCHES.map((swatch) => (
                <TouchableOpacity
                  key={swatch}
                  onPress={() => applyAccentSwatch(swatch)}
                  style={[
                    styles.quickSwatch,
                    { backgroundColor: swatch },
                    accent.toLowerCase() === swatch.toLowerCase() &&
                      styles.quickSwatchSelected,
                  ]}
                  accessibilityLabel={`Set accent ${swatch}`}
                />
              ))}
            </View>

            <View style={styles.colorGrid}>
              <ColorField
                label="Accent"
                value={colorDrafts.accent}
                isValid={parseColorToRGBA(colorDrafts.accent) !== null}
                previewColor={draftTheme.colors.accent}
                onChangeText={(text) => updateColorField("accent", text)}
              />
              <ColorField
                label="Accent Glow"
                value={colorDrafts.accentGlow}
                isValid={parseColorToRGBA(colorDrafts.accentGlow) !== null}
                previewColor={draftTheme.colors.accentGlow}
                onChangeText={(text) => updateColorField("accentGlow", text)}
              />
              <ColorField
                label="Background"
                value={colorDrafts.background}
                isValid={parseColorToRGBA(colorDrafts.background) !== null}
                previewColor={draftTheme.colors.background}
                onChangeText={(text) => updateColorField("background", text)}
              />
              <ColorField
                label="Surface"
                value={colorDrafts.surface}
                isValid={parseColorToRGBA(colorDrafts.surface) !== null}
                previewColor={draftTheme.colors.surface}
                onChangeText={(text) => updateColorField("surface", text)}
              />
              <ColorField
                label="Gradient Stop 1"
                value={colorDrafts.gradient0}
                isValid={parseColorToRGBA(colorDrafts.gradient0) !== null}
                previewColor={draftTheme.colors.gradient[0]}
                onChangeText={(text) => updateColorField("gradient0", text)}
              />
              <ColorField
                label="Gradient Stop 2"
                value={colorDrafts.gradient1}
                isValid={parseColorToRGBA(colorDrafts.gradient1) !== null}
                previewColor={draftTheme.colors.gradient[1]}
                onChangeText={(text) => updateColorField("gradient1", text)}
              />
              <ColorField
                label="Gradient Stop 3"
                value={colorDrafts.gradient2}
                isValid={parseColorToRGBA(colorDrafts.gradient2) !== null}
                previewColor={draftTheme.colors.gradient[2]}
                onChangeText={(text) => updateColorField("gradient2", text)}
              />
            </View>
          </GlassCard>

          {/* Reanimated Spring Config */}
          <GlassCard
            elevation="subtle"
            borderRadius={22}
            interactive={false}
            style={styles.sectionCard}
            contentStyle={styles.sectionContent}
          >
            <Text style={styles.sectionTitle}>Reanimated Spring Physics</Text>
            <SliderRow
              label="Damping"
              value={draftTheme.reanimated.springConfig.damping}
              displayValue={String(
                Math.round(draftTheme.reanimated.springConfig.damping),
              )}
              minimumValue={5}
              maximumValue={40}
              step={1}
              accentColor={accent}
              onValueChange={(damping) =>
                setDraftTheme((prev) => ({
                  ...prev,
                  reanimated: {
                    ...prev.reanimated,
                    springConfig: {
                      ...prev.reanimated.springConfig,
                      damping: Math.round(damping),
                    },
                  },
                }))
              }
            />
            <SliderRow
              label="Stiffness"
              value={draftTheme.reanimated.springConfig.stiffness}
              displayValue={String(
                Math.round(draftTheme.reanimated.springConfig.stiffness),
              )}
              minimumValue={40}
              maximumValue={320}
              step={5}
              accentColor={accent}
              onValueChange={(stiffness) =>
                setDraftTheme((prev) => ({
                  ...prev,
                  reanimated: {
                    ...prev.reanimated,
                    springConfig: {
                      ...prev.reanimated.springConfig,
                      stiffness: Math.round(stiffness),
                    },
                  },
                }))
              }
            />
            <SliderRow
              label="Mass"
              value={draftTheme.reanimated.springConfig.mass}
              displayValue={draftTheme.reanimated.springConfig.mass.toFixed(1)}
              minimumValue={0.3}
              maximumValue={3.0}
              step={0.1}
              accentColor={accent}
              onValueChange={(mass) =>
                setDraftTheme((prev) => ({
                  ...prev,
                  reanimated: {
                    ...prev.reanimated,
                    springConfig: {
                      ...prev.reanimated.springConfig,
                      mass: Number(mass.toFixed(1)),
                    },
                  },
                }))
              }
            />
          </GlassCard>

          {/* Local Actions & Payload Preview */}
          <GlassCard
            elevation="subtle"
            borderRadius={22}
            interactive={false}
            style={styles.sectionCard}
            contentStyle={styles.sectionContent}
          >
            <Text style={styles.sectionTitle}>Local Preview & JSON</Text>
            <View style={styles.actionRow}>
              <TouchableOpacity
                onPress={handleApplyLocally}
                style={[styles.secondaryActionBtn, { borderColor: accent }]}
              >
                <Ionicons name="checkmark-circle-outline" size={16} color={accent} />
                <Text style={[styles.secondaryActionText, { color: accent }]}>
                  Apply Locally
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleReset}
                style={styles.resetBtn}
              >
                <Ionicons name="refresh-outline" size={16} color="#cbd5e1" />
                <Text style={styles.resetBtnText}>Reset Default</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={() => setShowJson((prev) => !prev)}
              style={styles.jsonToggleBtn}
            >
              <Text style={styles.jsonToggleText}>
                {showJson ? "Hide JSON Payload" : "Inspect JSON Payload"}
              </Text>
              <Ionicons
                name={showJson ? "chevron-up" : "chevron-down"}
                size={16}
                color="#94a3b8"
              />
            </TouchableOpacity>

            {showJson && (
              <View style={styles.jsonBox}>
                <Text selectable style={styles.jsonCode}>
                  {serializedJson}
                </Text>
              </View>
            )}
          </GlassCard>

          {/* Publish Theme to Production (GitHub repository_dispatch) */}
          <GlassCard
            elevation="medium"
            borderRadius={24}
            active={Boolean(publishResult?.ok)}
            accentColor={accent}
            interactive={false}
            style={styles.sectionCard}
            contentStyle={styles.sectionContent}
          >
            <View style={styles.publishHeaderRow}>
              <Ionicons name="logo-github" size={20} color="#FFFFFF" />
              <Text style={styles.sectionTitle}>
                Publish Theme to Production
              </Text>
            </View>
            <Text style={styles.publishDesc}>
              Triggers an authenticated GitHub repository dispatch webhook with
              the validated theme JSON payload.
            </Text>

            <View style={styles.rowGap}>
              <View style={styles.flex1}>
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
              <View style={styles.flex1}>
                <Text style={styles.inputLabel}>Repository</Text>
                <TextInput
                  style={styles.textInput}
                  value={repoPrefs.repo}
                  onChangeText={(v) => updateRepoField("repo", v)}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="music-app-themes"
                  placeholderTextColor="#64748b"
                />
              </View>
            </View>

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

            <Text style={styles.inputLabel}>GitHub Access Token</Text>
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
                accessibilityLabel={showToken ? "Hide token" : "Show token"}
              >
                <Ionicons
                  name={showToken ? "eye-off-outline" : "eye-outline"}
                  size={18}
                  color="#cbd5e1"
                />
              </TouchableOpacity>
            </View>
            <Text style={styles.securityNote}>
              Kept in memory only (never stored on device). Needs repo dispatch
              permission.
            </Text>

            <Text style={styles.inputLabel}>Release Note (optional)</Text>
            <TextInput
              style={styles.textInput}
              value={releaseNotes}
              onChangeText={setReleaseNotes}
              placeholder="Holiday aurora refresh"
              placeholderTextColor="#64748b"
            />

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
                  {publishResult.publishedAt && (
                    <Text style={styles.statusSubText}>
                      HTTP {publishResult.status} · {publishResult.publishedAt}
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
                { backgroundColor: accent },
                isPublishing && styles.publishBtnDisabled,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Publish Theme to Production"
            >
              {isPublishing ? (
                <ActivityIndicator color="#05080F" size="small" />
              ) : (
                <>
                  <Ionicons name="rocket-outline" size={18} color="#05080F" />
                  <Text style={styles.publishBtnText}>
                    Publish Theme to Production
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </GlassCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#0B0E14",
  },
  subtlePageBackdrop: {
    opacity: 0.36,
  },
  flex: {
    flex: 1,
  },
  flex1: {
    flex: 1,
  },
  flex2: {
    flex: 2,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 12,
  },
  iconCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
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
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  screenSubtitle: {
    color: "#94a3b8",
    fontSize: 12,
    marginTop: 1,
  },
  applyTopBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  applyTopBtnText: {
    color: "#05080F",
    fontSize: 13,
    fontWeight: "800",
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingBottom: 42,
    gap: 14,
  },
  previewStage: {
    height: 224,
    borderRadius: 26,
    overflow: "hidden",
    borderWidth: 1,
    justifyContent: "space-between",
    padding: 14,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 10,
  },
  previewTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  liveBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(6, 10, 18, 0.62)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  liveBadgeText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.7,
  },
  shaderBadge: {
    backgroundColor: "rgba(6, 10, 18, 0.62)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  shaderBadgeText: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 11,
    fontWeight: "600",
  },
  previewMockCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 18,
    borderWidth: 1,
    padding: 12,
  },
  previewThumb: {
    width: 44,
    height: 44,
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  previewMockText: {
    flex: 1,
    gap: 2,
  },
  previewThemeTitle: {
    fontSize: 15,
    fontWeight: "800",
  },
  previewThemeMeta: {
    fontSize: 12,
    fontWeight: "500",
  },
  presetRow: {
    gap: 8,
    paddingVertical: 2,
  },
  presetChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "rgba(18, 22, 32, 0.65)",
  },
  presetDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  presetChipText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  sectionCard: {
    width: "100%",
  },
  sectionContent: {
    padding: 16,
    gap: 10,
  },
  sectionTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  publishHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  publishDesc: {
    color: "#94a3b8",
    fontSize: 12.5,
    lineHeight: 18,
  },
  rowGap: {
    flexDirection: "row",
    gap: 10,
  },
  inputLabel: {
    color: "#94a3b8",
    fontSize: 11.5,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 4,
    marginTop: 4,
  },
  textInput: {
    backgroundColor: "rgba(6, 10, 18, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    borderRadius: 12,
    color: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 4,
  },
  shaderChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "rgba(255,255,255,0.04)",
  },
  shaderChipText: {
    color: "#cbd5e1",
    fontSize: 12.5,
    fontWeight: "700",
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
    fontSize: 13.5,
    fontWeight: "600",
  },
  valuePill: {
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: "rgba(6, 10, 18, 0.6)",
  },
  valuePillText: {
    fontSize: 12,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  slider: {
    width: "100%",
    height: 36,
  },
  gradientPreviewBar: {
    height: 22,
    borderRadius: 11,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
  },
  swatchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
  },
  quickSwatch: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.22)",
  },
  quickSwatchSelected: {
    borderColor: "#FFFFFF",
    transform: [{ scale: 1.12 }],
  },
  colorGrid: {
    gap: 6,
  },
  colorFieldWrap: {
    gap: 2,
  },
  colorInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(6, 10, 18, 0.72)",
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
    width: 24,
    height: 24,
    borderRadius: 8,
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
  actionRow: {
    flexDirection: "row",
    gap: 10,
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  secondaryActionText: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  resetBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "rgba(255,255,255,0.04)",
  },
  resetBtnText: {
    color: "#cbd5e1",
    fontSize: 13.5,
    fontWeight: "700",
  },
  jsonToggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  jsonToggleText: {
    color: "#cbd5e1",
    fontSize: 13,
    fontWeight: "600",
  },
  jsonBox: {
    backgroundColor: "rgba(5, 8, 14, 0.85)",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    padding: 12,
  },
  jsonCode: {
    color: "#a5f3fc",
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
  },
  tokenRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  eyeBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "rgba(6, 10, 18, 0.72)",
    alignItems: "center",
    justifyContent: "center",
  },
  securityNote: {
    color: "#64748b",
    fontSize: 11.5,
    lineHeight: 16,
  },
  statusBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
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
    fontSize: 12.5,
    fontWeight: "600",
    lineHeight: 17,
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
    paddingVertical: 14,
    borderRadius: 16,
    marginTop: 6,
  },
  publishBtnDisabled: {
    opacity: 0.65,
  },
  publishBtnText: {
    color: "#05080F",
    fontSize: 15,
    fontWeight: "800",
  },
});

export default ThemeStudio;
