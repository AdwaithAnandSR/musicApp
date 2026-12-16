import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, {
  type SharedValue,
  useAnimatedStyle,
} from "react-native-reanimated";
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
      opacity: 0.84 + pulse * 0.16,
      transform: [{ scale: 0.985 + pulse * 0.015 }],
    };
  });

  return (
    <Animated.Text style={[styles.statusHeadline, textPulseStyle]}>
      {getStatusHeadline(stage, intentType, displayLabel)}
    </Animated.Text>
  );
}

interface VoiceQuerySubtitleProps {
  rawQuery: string;
}

function VoiceQuerySubtitle({ rawQuery }: VoiceQuerySubtitleProps) {
  if (!rawQuery) {
    return (
      <Text style={styles.querySubtitle}>
        Preparing your personalized queue
      </Text>
    );
  }

  return (
    <Text numberOfLines={2} style={styles.querySubtitle}>
      &ldquo;{rawQuery}&rdquo;
    </Text>
  );
}

interface VoiceCancelButtonProps {
  onCancel: () => void;
}

function VoiceCancelButton({ onCancel }: VoiceCancelButtonProps) {
  return (
    <TouchableOpacity
      onPress={onCancel}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel="Cancel voice request"
      style={styles.cancelBtn}
    >
      <Ionicons name="close" size={16} color="#cbd5e1" />
      <Text style={styles.cancelText}>Cancel</Text>
    </TouchableOpacity>
  );
}

interface VoiceStatusOverlayProps {
  pulseSV: SharedValue<number>;
  rawQuery: string;
  onCancel: () => void;
}

/** Foreground Gemini voice overlay with store-isolated leaf subscriptions to minimize re-renders. */
export function VoiceStatusOverlay({
  pulseSV,
  rawQuery,
  onCancel,
}: VoiceStatusOverlayProps) {
  return (
    <SafeAreaView style={styles.overlay}>
      <VoiceIntentBadge />

      <View style={styles.bottomCluster}>
        <View style={styles.statusBlock}>
          <VoiceStatusHeadline pulseSV={pulseSV} />
          <VoiceQuerySubtitle rawQuery={rawQuery} />
        </View>

        <VoiceCancelButton onCancel={onCancel} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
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
    gap: 26,
    marginBottom: 8,
  },
  statusBlock: {
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 10,
  },
  statusHeadline: {
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "800",
    textAlign: "center",
    letterSpacing: -0.3,
  },
  querySubtitle: {
    color: "rgba(203, 213, 225, 0.85)",
    fontSize: 14.5,
    fontWeight: "500",
    textAlign: "center",
    lineHeight: 20,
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
  cancelText: {
    color: "#e2e8f0",
    fontSize: 14,
    fontWeight: "600",
  },
});
