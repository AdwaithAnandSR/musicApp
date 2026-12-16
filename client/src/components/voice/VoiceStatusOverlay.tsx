import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Image } from "expo-image";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import { useVoiceUiState } from "@hooks/useVoiceCommandRunner";
import type {
  VoiceExecutionStage,
  VoiceIntentType,
} from "@utils/voiceCommandParser";

const INTENT_BADGE_LABELS: Record<VoiceIntentType, string> = {
  song: "Song Match",
  playlist: "Playlist",
  vibe: "Smart Vibe",
  random: "Shuffle Mix",
};

const STAGE_ORDER: VoiceExecutionStage[] = [
  "listening",
  "understanding",
  "searching",
  "starting",
];

const HEADLINE_ENTERING = FadeInDown.duration(200);
const CARD_ENTERING = FadeInDown.duration(240);
const SUBTITLE_ENTERING = FadeIn.duration(200);

function getStatusHeadline(
  stage: VoiceExecutionStage,
  intentType: VoiceIntentType,
  displayLabel: string,
): string {
  switch (stage) {
    case "listening":
      return "Listening...";
    case "understanding":
      return "Understanding request...";
    case "searching":
      if (intentType === "random" || !displayLabel) {
        return "Searching for music...";
      }
      return `Searching for ${displayLabel}...`;
    case "starting":
      return "Starting playback...";
  }
}

function VoiceIntentBadge() {
  const intentType = useVoiceUiState((s) => s.intentType);

  return (
    <View style={styles.topRow}>
      <View style={styles.geminiBadge}>
        <Ionicons name="sparkles" size={13} color="#7dd3fc" />
        <Text style={styles.geminiBadgeText}>
          {INTENT_BADGE_LABELS[intentType]}
        </Text>
      </View>
    </View>
  );
}

interface VoiceStageDotProps {
  active: boolean;
  completed: boolean;
}

function VoiceStageDot({ active, completed }: VoiceStageDotProps) {
  const widthSV = useSharedValue(active ? 18 : 6);

  useEffect(() => {
    widthSV.set(
      withTiming(active ? 18 : 6, {
        duration: 240,
        easing: Easing.out(Easing.cubic),
      }),
    );
  }, [active, widthSV]);

  const dotStyle = useAnimatedStyle(() => {
    "worklet";
    return {
      width: widthSV.get(),
    };
  });

  return (
    <Animated.View
      style={[
        styles.stageDot,
        active
          ? styles.stageDotActive
          : completed
            ? styles.stageDotCompleted
            : styles.stageDotPending,
        dotStyle,
      ]}
    />
  );
}

function VoiceStageSteps() {
  const stage = useVoiceUiState((s) => s.stage);
  const currentIdx = STAGE_ORDER.indexOf(stage);

  return (
    <View style={styles.stageDotsRow}>
      {STAGE_ORDER.map((step, index) => (
        <VoiceStageDot
          key={step}
          active={index === currentIdx}
          completed={index < currentIdx}
        />
      ))}
    </View>
  );
}

interface VoiceStatusHeadlineProps {
  pulseSV: SharedValue<number>;
}

function VoiceStatusHeadline({ pulseSV }: VoiceStatusHeadlineProps) {
  const stage = useVoiceUiState((s) => s.stage);
  const intentType = useVoiceUiState((s) => s.intentType);
  const displayLabel = useVoiceUiState((s) => s.displayLabel);

  const textPulseStyle = useAnimatedStyle(() => {
    "worklet";
    const pulse = pulseSV.get();
    return {
      opacity: 0.9 + pulse * 0.1,
      transform: [{ scale: 0.992 + pulse * 0.008 }],
    };
  });

  const headline = getStatusHeadline(stage, intentType, displayLabel);

  return (
    <Animated.View key={headline} entering={HEADLINE_ENTERING}>
      <Animated.Text style={[styles.statusHeadline, textPulseStyle]}>
        {headline}
      </Animated.Text>
    </Animated.View>
  );
}

function VoiceParsedPills() {
  const hints = useVoiceUiState((s) => s.hints);

  const pills: string[] = [];
  if (hints.playlistName) pills.push(hints.playlistName);
  if (hints.artistHint) pills.push(hints.artistHint);
  if (hints.genreHint) pills.push(hints.genreHint);
  if (hints.shuffle) pills.push("Shuffle");
  if (hints.prefersLocal) pills.push("Offline");

  const visiblePills = pills.slice(0, 3);
  if (visiblePills.length === 0) return null;

  return (
    <View style={styles.pillsRow}>
      {visiblePills.map((pill, index) => (
        <View key={`${index}-${pill}`} style={styles.hintPill}>
          <Text numberOfLines={1} style={styles.hintPillText}>
            {pill}
          </Text>
        </View>
      ))}
    </View>
  );
}

interface VoiceStatusSubtextProps {
  rawQuery: string;
}

function VoiceStatusSubtext({ rawQuery }: VoiceStatusSubtextProps) {
  const matchedTrack = useVoiceUiState((s) => s.matchedTrack);
  const statusNote = useVoiceUiState((s) => s.statusNote);
  const isSlowSearch = useVoiceUiState((s) => s.isSlowSearch);

  if (matchedTrack) {
    return (
      <View style={styles.subtextStack}>
        <Animated.View entering={CARD_ENTERING} style={styles.trackCard}>
          {matchedTrack.artwork ? (
            <Image
              source={{ uri: matchedTrack.artwork }}
              contentFit="cover"
              transition={180}
              style={styles.trackArt}
            />
          ) : (
            <View style={styles.trackArtFallback}>
              <Ionicons name="musical-notes" size={20} color="#7dd3fc" />
            </View>
          )}

          <View style={styles.trackMeta}>
            <Text numberOfLines={1} style={styles.trackTitle}>
              {matchedTrack.title}
            </Text>
            {matchedTrack.subtitle ? (
              <Text numberOfLines={1} style={styles.trackSubtitle}>
                {matchedTrack.subtitle}
              </Text>
            ) : null}
          </View>

          {matchedTrack.queueLength > 1 ? (
            <View style={styles.queueBadge}>
              <Text style={styles.queueBadgeText}>
                {matchedTrack.queueLength} queued
              </Text>
            </View>
          ) : null}
        </Animated.View>

        {statusNote ? (
          <Animated.Text entering={SUBTITLE_ENTERING} style={styles.fallbackNotice}>
            {statusNote}
          </Animated.Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.subtextStack}>
      {rawQuery ? (
        <Text numberOfLines={2} style={styles.querySubtitle}>
          &ldquo;{rawQuery}&rdquo;
        </Text>
      ) : (
        <Text style={styles.querySubtitle}>
          Preparing your personalized queue
        </Text>
      )}

      {isSlowSearch ? (
        <Animated.Text entering={SUBTITLE_ENTERING} style={styles.slowHint}>
          Checking your library &amp; online catalog...
        </Animated.Text>
      ) : null}
    </View>
  );
}

interface VoiceCancelButtonProps {
  onCancel: () => void;
}

function VoiceCancelButton({ onCancel }: VoiceCancelButtonProps) {
  const scaleSV = useSharedValue(1);

  const pressStyle = useAnimatedStyle(() => {
    "worklet";
    return {
      transform: [{ scale: scaleSV.get() }],
    };
  });

  return (
    <Animated.View style={pressStyle}>
      <Pressable
        onPress={onCancel}
        onPressIn={() => {
          scaleSV.set(
            withTiming(0.95, {
              duration: 90,
              easing: Easing.out(Easing.quad),
            }),
          );
        }}
        onPressOut={() => {
          scaleSV.set(
            withTiming(1, {
              duration: 140,
              easing: Easing.out(Easing.cubic),
            }),
          );
        }}
        hitSlop={{ top: 12, bottom: 12, left: 16, right: 16 }}
        accessibilityRole="button"
        accessibilityLabel="Cancel voice request"
        style={({ pressed }) => [
          styles.cancelBtn,
          pressed && styles.cancelBtnPressed,
        ]}
      >
        <Ionicons name="close" size={16} color="#cbd5e1" />
        <Text style={styles.cancelText}>Cancel</Text>
      </Pressable>
    </Animated.View>
  );
}

interface VoiceStatusOverlayProps {
  pulseSV: SharedValue<number>;
  exitSV: SharedValue<number>;
  rawQuery: string;
  onCancel: () => void;
}

/** Foreground Gemini voice overlay with store-isolated leaf subscriptions to minimize re-renders. */
export function VoiceStatusOverlay({
  pulseSV,
  exitSV,
  rawQuery,
  onCancel,
}: VoiceStatusOverlayProps) {
  const exitFadeStyle = useAnimatedStyle(() => {
    "worklet";
    return {
      opacity: exitSV.get(),
    };
  });

  return (
    <SafeAreaView style={styles.overlay}>
      <Animated.View style={[styles.contentFrame, exitFadeStyle]}>
        <VoiceIntentBadge />

        <View style={styles.bottomCluster}>
          <View style={styles.statusBlock}>
            <VoiceStageSteps />
            <VoiceStatusHeadline pulseSV={pulseSV} />
            <VoiceParsedPills />
            <VoiceStatusSubtext rawQuery={rawQuery} />
          </View>

          <VoiceCancelButton onCancel={onCancel} />
        </View>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
  },
  contentFrame: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  topRow: {
    width: "100%",
    alignItems: "center",
    marginTop: 12,
  },
  geminiBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: "rgba(15, 23, 42, 0.65)",
    borderWidth: 1,
    borderColor: "rgba(125, 211, 252, 0.28)",
  },
  geminiBadgeText: {
    color: "#e0f2fe",
    fontSize: 12.5,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  bottomCluster: {
    width: "100%",
    alignItems: "center",
    gap: 24,
    marginBottom: 8,
  },
  statusBlock: {
    width: "100%",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 10,
  },
  stageDotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 2,
  },
  stageDot: {
    height: 6,
    borderRadius: 3,
  },
  stageDotActive: {
    backgroundColor: "#38bdf8",
  },
  stageDotCompleted: {
    backgroundColor: "rgba(125, 211, 252, 0.6)",
  },
  stageDotPending: {
    backgroundColor: "rgba(148, 163, 184, 0.28)",
  },
  statusHeadline: {
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "800",
    textAlign: "center",
    letterSpacing: -0.3,
  },
  pillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 6,
    marginTop: 2,
  },
  hintPill: {
    maxWidth: 150,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: "rgba(30, 41, 59, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(125, 211, 252, 0.2)",
  },
  hintPillText: {
    color: "#bae6fd",
    fontSize: 11.5,
    fontWeight: "600",
  },
  subtextStack: {
    alignItems: "center",
    gap: 6,
  },
  querySubtitle: {
    color: "rgba(203, 213, 225, 0.85)",
    fontSize: 14.5,
    fontWeight: "500",
    textAlign: "center",
    lineHeight: 20,
  },
  slowHint: {
    color: "rgba(148, 163, 184, 0.85)",
    fontSize: 12.5,
    fontWeight: "500",
    textAlign: "center",
  },
  fallbackNotice: {
    color: "#fbbf24",
    fontSize: 12.5,
    fontWeight: "600",
    textAlign: "center",
  },
  trackCard: {
    width: "100%",
    maxWidth: 340,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 10,
    marginTop: 4,
    borderRadius: 16,
    backgroundColor: "rgba(15, 23, 42, 0.78)",
    borderWidth: 1,
    borderColor: "rgba(125, 211, 252, 0.28)",
  },
  trackArt: {
    width: 44,
    height: 44,
    borderRadius: 10,
  },
  trackArtFallback: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(30, 58, 138, 0.45)",
  },
  trackMeta: {
    flex: 1,
    gap: 2,
  },
  trackTitle: {
    color: "#f8fafc",
    fontSize: 14.5,
    fontWeight: "700",
  },
  trackSubtitle: {
    color: "rgba(203, 213, 225, 0.78)",
    fontSize: 12.5,
    fontWeight: "500",
  },
  queueBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: "rgba(56, 189, 248, 0.16)",
  },
  queueBadgeText: {
    color: "#7dd3fc",
    fontSize: 11,
    fontWeight: "700",
  },
  cancelBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 22,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.25)",
    marginBottom: 12,
  },
  cancelBtnPressed: {
    backgroundColor: "rgba(30, 41, 59, 0.85)",
  },
  cancelText: {
    color: "#e2e8f0",
    fontSize: 14,
    fontWeight: "600",
  },
});
