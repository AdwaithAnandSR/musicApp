import { useEffect, useRef, useState } from "react";
import {
  Dimensions,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { BottomSheetView } from "@expo/ui/community/bottom-sheet";
import { FlashList } from "@shopify/flash-list";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withSequence,
} from "react-native-reanimated";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

import ExpoBottomSheet from "@components/ExpoBottomSheet.jsx";
import Toast from "@services/Toast.js";
import { usePlayer } from "@store/player";
import { getTrackId } from "../../player/trackNormalizer.js";
import {
  RECOMMENDED_BAR_HEIGHT,
  buildRecommendedSheetRows,
  formatRecommendedArtist,
  pickHighlightedRecommendation,
} from "./fullViewLayout.js";

const EMPTY_ARRAY = [];
const DEFAULT_ARTWORK = require("@assets/images/images.jpeg");
const { height: vh } = Dimensions.get("window");

const RecommendationTrackRow = ({ item, rightElement, featured = false }) => {
  const cover = item?.cover || item?.artwork;
  const artist = formatRecommendedArtist(item);

  return (
    <View style={[styles.sheetRow, featured && styles.smartPickRow]}>
      <Image
        source={cover ? { uri: cover } : DEFAULT_ARTWORK}
        contentFit="cover"
        style={styles.rowThumb}
      />
      <View style={styles.rowInfo}>
        <Text numberOfLines={1} style={styles.rowTitle}>
          {item?.title || "Unknown Track"}
        </Text>
        {!!artist && (
          <Text numberOfLines={1} style={styles.rowArtist}>
            {artist}
          </Text>
        )}
      </View>
      {rightElement}
    </View>
  );
};

const PlayNextBadgeButton = ({ isQueued, onPress, accessibilityLabel }) => (
  <TouchableOpacity
    activeOpacity={0.75}
    disabled={isQueued}
    onPress={onPress}
    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    style={[styles.nextBtn, isQueued && styles.nextBtnQueued]}
  >
    {isQueued && <Ionicons name="checkmark" size={13} color="#22c55e" />}
    <Text style={[styles.nextBtnText, isQueued && styles.nextBtnTextQueued]}>
      {isQueued ? "Queued" : "+ Next"}
    </Text>
  </TouchableOpacity>
);

const SmartQueueSheetSubtitle = () => {
  const smartQueueEnabled = usePlayer((state) =>
    Boolean(state.smartQueueEnabled),
  );
  return (
    <Text style={styles.sheetSubtitle}>
      {smartQueueEnabled
        ? "Smart Queue active · Best match plays automatically next"
        : "Tap + Next to play right after current track"}
    </Text>
  );
};

const QueueModalListBody = ({
  recommendations,
  playNextQueue,
  queuedIdSet,
  smartQueueEnabled,
  smartNextTrack,
  onPlayNext,
  onRemovePlayNext,
  onClearPlayNext,
  onPlaySmartPick,
  onJumpToQueueIndex,
}) => {
  const queue = usePlayer((state) => state.queue);
  const currentTrackIndex = usePlayer((state) => state.currentTrackIndex);

  const sheetRows = buildRecommendedSheetRows({
    playNextQueue,
    recommendations,
    queuedIdSet,
    queue,
    currentTrackIndex,
    smartQueueEnabled,
    smartNextTrack,
  });
  const listHeight = Math.min(
    Math.round(vh * 0.56),
    Math.max(160, sheetRows.length * 64 + 12),
  );

  const renderSheetRow = ({ item: row }) => {
    if (row.type === "smartPick") {
      return (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => onPlaySmartPick?.(row.item)}
          accessibilityRole="button"
          accessibilityLabel={`Play best pick ${row.item?.title || "track"} now`}
        >
          <RecommendationTrackRow
            featured={true}
            item={row.item}
            rightElement={
              <View style={styles.autoNextPill}>
                <Ionicons name="sparkles" size={12} color="#22c55e" />
                <Text style={styles.autoNextText}>Auto Next</Text>
              </View>
            }
          />
        </TouchableOpacity>
      );
    }

    if (row.type === "playNextHeader") {
      return (
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionLabel}>{row.title}</Text>
          <TouchableOpacity
            onPress={onClearPlayNext}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel="Clear Playing Next queue"
            style={styles.clearQueueBtn}
          >
            <Text style={styles.clearQueueText}>Clear</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (row.type === "header") {
      return <Text style={styles.sectionLabel}>{row.title}</Text>;
    }
    if (row.type === "playNext") {
      return (
        <RecommendationTrackRow
          item={row.item}
          rightElement={
            <View style={styles.playNextActions}>
              <View style={styles.queueOrderPill}>
                <Text style={styles.queueOrderText}>#{row.order}</Text>
              </View>
              <TouchableOpacity
                onPress={() => onRemovePlayNext(row.trackId)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${row.item?.title || "track"} from Playing Next`}
                style={styles.removeQueueBtn}
              >
                <Ionicons name="close" size={16} color="#94a3b8" />
              </TouchableOpacity>
            </View>
          }
        />
      );
    }
    if (row.type === "queue") {
      return (
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => onJumpToQueueIndex(row.queueIndex)}
          accessibilityRole="button"
          accessibilityLabel={`Play ${row.item?.title || "queued track"}`}
        >
          <RecommendationTrackRow
            item={row.item}
            rightElement={
              <Ionicons name="play-outline" size={16} color="#94a3b8" />
            }
          />
        </TouchableOpacity>
      );
    }
    return (
      <RecommendationTrackRow
        item={row.item}
        rightElement={
          <PlayNextBadgeButton
            isQueued={row.isQueued}
            onPress={(e) => onPlayNext(row.item, e)}
            accessibilityLabel={`Play ${row.item?.title || "track"} next`}
          />
        }
      />
    );
  };

  return (
    <View style={[styles.sheetListFrame, { height: listHeight }]}>
      <FlashList
        data={sheetRows}
        keyExtractor={(row) => row.key}
        getItemType={(row) => row.type}
        estimatedItemSize={64}
        renderItem={renderSheetRow}
        ListEmptyComponent={
          <View style={styles.emptySheetWrap}>
            <Ionicons
              name="musical-notes-outline"
              size={28}
              color="rgba(255,255,255,0.35)"
            />
            <Text style={styles.emptySheetText}>
              No upcoming songs or suggestions
            </Text>
          </View>
        }
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.sheetListContent}
      />
    </View>
  );
};

const RecommendationsModal = ({
  visible,
  onClose,
  recommendations,
  playNextQueue,
  queuedIdSet,
  smartQueueEnabled,
  smartNextTrack,
  sheetFeedback,
  onPlayNext,
  onRemovePlayNext,
  onClearPlayNext,
  onPlaySmartPick,
  onJumpToQueueIndex,
}) => {
  const sheetRef = useRef(null);

  return (
    <ExpoBottomSheet
      ref={sheetRef}
      visible={visible}
      onClose={onClose}
    >
      <BottomSheetView style={styles.sheetContainer}>
        <View style={styles.sheetHeader}>
          <View style={styles.sheetHeaderTextCol}>
            <Text style={styles.sheetTitle}>Recommended Next</Text>
            <SmartQueueSheetSubtitle />
          </View>
          <TouchableOpacity
            onPress={() => sheetRef.current?.close()}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Close recommendations and queue sheet"
            style={styles.closeBtn}
          >
            <Ionicons name="close" size={20} color="#cbd5e1" />
          </TouchableOpacity>
        </View>

        {!!sheetFeedback && (
          <View style={styles.sheetFeedbackPill}>
            <Ionicons name="checkmark-circle" size={15} color="#22c55e" />
            <Text numberOfLines={1} style={styles.sheetFeedbackText}>
              {sheetFeedback}
            </Text>
          </View>
        )}

        {visible && (
          <QueueModalListBody
            recommendations={recommendations}
            playNextQueue={playNextQueue}
            queuedIdSet={queuedIdSet}
            smartQueueEnabled={smartQueueEnabled}
            smartNextTrack={smartNextTrack}
            onPlayNext={onPlayNext}
            onRemovePlayNext={onRemovePlayNext}
            onClearPlayNext={onClearPlayNext}
            onPlaySmartPick={() => {
              sheetRef.current?.close(() => onPlaySmartPick?.());
            }}
            onJumpToQueueIndex={(idx) => {
              sheetRef.current?.close(() => onJumpToQueueIndex(idx));
            }}
          />
        )}
      </BottomSheetView>
    </ExpoBottomSheet>
  );
};

const RecommendedNextSection = ({ lightColor = null, openRequest = 0 }) => {
  const [sheetVisible, setSheetVisible] = useState(false);
  const [sheetFeedback, setSheetFeedback] = useState("");

  const feedbackTimerRef = useRef(null);
  const lastOpenReqRef = useRef(openRequest);

  const trackId = usePlayer((state) => getTrackId(state.currentTrack));
  const smartQueueEnabled = usePlayer((state) =>
    Boolean(state.smartQueueEnabled),
  );
  const rawSmartNextTrack = usePlayer((state) => state.smartNextTrack);
  const rawSuggestions = usePlayer((state) => state.smartSuggestions);
  const suggestionsSeedId = usePlayer((state) => state.smartSuggestionsSeedId);
  const playNextQueue = usePlayer(
    (state) => state.playNextQueue || EMPTY_ARRAY,
  );

  const recommendations =
    trackId && suggestionsSeedId === trackId && Array.isArray(rawSuggestions)
      ? rawSuggestions
      : EMPTY_ARRAY;
  const activeSmartNextTrack =
    smartQueueEnabled && trackId && suggestionsSeedId === trackId
      ? rawSmartNextTrack
      : null;

  useEffect(() => {
    if (openRequest !== lastOpenReqRef.current) {
      lastOpenReqRef.current = openRequest;
      if (openRequest > 0) {
        setSheetVisible(true);
      }
    }
  }, [openRequest]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!trackId) {
      setSheetVisible(false);
      return;
    }

    void usePlayer.getState().refreshSmartSuggestions();
  }, [trackId, smartQueueEnabled]);

  const { queuedIdSet, highlightedTrack, isHighlightedQueued } =
    pickHighlightedRecommendation(recommendations, playNextQueue);

  const barScale = useSharedValue(1);
  const badgeScale = useSharedValue(1);
  const entryScale = useSharedValue(0.35);

  const barAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: entryScale.value * barScale.value }],
  }));

  const badgeAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: badgeScale.value }],
  }));

  const handlePressIn = () => {
    barScale.value = withSpring(0.97, { damping: 15, stiffness: 300 });
  };

  const handlePressOut = () => {
    barScale.value = withSpring(1, { damping: 12, stiffness: 250 });
  };

  const hasHighlight = Boolean(highlightedTrack);
  const barTrack = smartQueueEnabled
    ? activeSmartNextTrack ||
      highlightedTrack ||
      (playNextQueue.length > 0 ? playNextQueue[0] : null)
    : highlightedTrack || (playNextQueue.length > 0 ? playNextQueue[0] : null);
  const isQueueFallbackBar =
    !activeSmartNextTrack && !highlightedTrack && Boolean(barTrack);
  const isSmartAutoBar = Boolean(smartQueueEnabled && activeSmartNextTrack);

  useEffect(() => {
    if (barTrack)
      entryScale.value = withSpring(1, { damping: 14, stiffness: 180 });
    else entryScale.value = 0.35;
  }, [barTrack, entryScale]);

  const showInlineSheetFeedback = (text) => {
    setSheetFeedback(text);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setSheetFeedback("");
    }, 1800);
  };

  const handleAddPlayNext = async (track, event) => {
    event?.stopPropagation?.();
    if (!track) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}

    const result = await usePlayer.getState().addToPlayNext(track);
    const title = track?.title || "Track";
    const msg = result?.added
      ? `Playing next: ${title}`
      : "Already queued next";
    if (result?.added) {
      badgeScale.value = withSequence(
        withSpring(1.3, { damping: 8, stiffness: 400 }),
        withSpring(1, { damping: 10, stiffness: 300 }),
      );
    }
    Toast.show(msg, result?.added ? "success" : "info");
    if (sheetVisible) {
      showInlineSheetFeedback(msg);
    }
  };

  const handleRemovePlayNext = (removeId) => {
    if (!removeId) return;
    const removed = usePlayer.getState().removeFromPlayNext(removeId);
    if (removed) {
      showInlineSheetFeedback("Removed from Playing Next");
    }
  };

  const handleClearPlayNext = () => {
    const cleared = usePlayer.getState().clearPlayNextQueue();
    if (cleared) {
      Toast.show("Cleared Playing Next", "info");
      showInlineSheetFeedback("Cleared Playing Next queue");
    }
  };

  const handlePlaySmartPick = () => {
    usePlayer.getState().next();
  };

  const handleJumpToQueueIndex = (queueIndex) => {
    if (typeof queueIndex !== "number" || queueIndex < 0) return;
    usePlayer.getState().playByIndex(queueIndex);
  };

  const accent = lightColor || "#22c55e";
  const highlightedCover = barTrack?.cover || barTrack?.artwork;
  const highlightedArtist = formatRecommendedArtist(barTrack);

  return (
    <>
      {barTrack ? (
        <AnimatedPressable
          onPress={() => setSheetVisible(true)}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          accessibilityRole="button"
          accessibilityLabel={
            isSmartAutoBar
              ? `Open Smart Queue sheet (Best pick: ${barTrack.title || "track"})`
              : isQueueFallbackBar
                ? `Open Up Next queue (${playNextQueue.length} queued)`
                : `Open Recommended Next (${barTrack.title || "track"})`
          }
          style={[styles.recommendedBar, barAnimatedStyle]}
        >
          <Image
            source={
              highlightedCover ? { uri: highlightedCover } : DEFAULT_ARTWORK
            }
            contentFit="cover"
            transition={150}
            style={styles.recThumb}
          />

          <View style={styles.recTextCol}>
            <View style={styles.recEyebrowRow}>
              <Text style={[styles.recEyebrow, { color: accent }]}>
                {isSmartAutoBar
                  ? "SMART NEXT"
                  : isQueueFallbackBar
                    ? "UP NEXT"
                    : "RECOMMENDED NEXT"}
              </Text>
              <Text style={styles.recCountText}>
                {playNextQueue.length > 0
                  ? `• ${playNextQueue.length} queued`
                  : `• ${recommendations.length}`}
              </Text>
              <Ionicons
                name="chevron-down"
                size={12}
                color="rgba(255,255,255,0.5)"
              />
            </View>

            <Text numberOfLines={1} style={styles.recTrackLine}>
              <Text style={styles.recTitle}>
                {barTrack.title || "Unknown Track"}
              </Text>
              {highlightedArtist ? (
                <Text style={styles.recArtist}>{` · ${highlightedArtist}`}</Text>
              ) : null}
            </Text>
          </View>

          {isSmartAutoBar ? (
            <View style={styles.autoNextPill}>
              <Ionicons name="sparkles" size={12} color="#22c55e" />
              <Text style={styles.autoNextText}>Auto</Text>
            </View>
          ) : !isQueueFallbackBar && hasHighlight ? (
            <Animated.View style={badgeAnimatedStyle}>
              <PlayNextBadgeButton
                isQueued={isHighlightedQueued}
                onPress={(e) => handleAddPlayNext(highlightedTrack, e)}
                accessibilityLabel={`Play ${highlightedTrack.title || "track"} next`}
              />
            </Animated.View>
          ) : null}
        </AnimatedPressable>
      ) : null}

      <RecommendationsModal
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        recommendations={recommendations}
        playNextQueue={playNextQueue}
        queuedIdSet={queuedIdSet}
        smartQueueEnabled={smartQueueEnabled}
        smartNextTrack={activeSmartNextTrack}
        sheetFeedback={sheetFeedback}
        onPlayNext={handleAddPlayNext}
        onRemovePlayNext={handleRemovePlayNext}
        onClearPlayNext={handleClearPlayNext}
        onPlaySmartPick={handlePlaySmartPick}
        onJumpToQueueIndex={handleJumpToQueueIndex}
      />
    </>
  );
};

const styles = StyleSheet.create({
  recommendedBar: {
    height: RECOMMENDED_BAR_HEIGHT,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  recThumb: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  recTextCol: {
    flex: 1,
    justifyContent: "center",
    gap: 2,
  },
  recEyebrowRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  recEyebrow: {
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 0.7,
  },
  recCountText: {
    fontSize: 10,
    fontWeight: "600",
    color: "rgba(255, 255, 255, 0.55)",
  },
  recTrackLine: {
    fontSize: 12.5,
  },
  recTitle: {
    color: "#ffffff",
    fontWeight: "700",
    fontSize: 12.5,
  },
  recArtist: {
    color: "#a1a1aa",
    fontWeight: "500",
    fontSize: 12,
  },
  nextBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  nextBtnQueued: {
    backgroundColor: "rgba(34, 197, 94, 0.16)",
    borderColor: "rgba(34, 197, 94, 0.45)",
  },
  nextBtnText: {
    color: "#ffffff",
    fontSize: 11.5,
    fontWeight: "700",
  },
  nextBtnTextQueued: {
    color: "#22c55e",
  },
  sheetContainer: {
    paddingTop: 4,
    paddingBottom: 20,
    paddingHorizontal: 18,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.12)",
  },
  sheetHeaderTextCol: {
    flex: 1,
    paddingRight: 12,
  },
  sheetTitle: {
    color: "#ffffff",
    fontSize: 18,
    fontWeight: "800",
  },
  sheetSubtitle: {
    color: "#94a3b8",
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  sheetFeedbackPill: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: "rgba(34, 197, 94, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(34, 197, 94, 0.35)",
  },
  sheetFeedbackText: {
    color: "#dcfce7",
    fontSize: 12.5,
    fontWeight: "700",
    flex: 1,
  },
  sheetListFrame: {
    marginTop: 10,
    width: "100%",
  },
  sheetListContent: {
    paddingBottom: 8,
  },
  sectionLabel: {
    color: "#94a3b8",
    fontSize: 11.5,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.7,
    marginTop: 8,
    marginBottom: 8,
  },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 6,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
  },
  rowThumb: {
    width: 44,
    height: 44,
    borderRadius: 9,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  rowInfo: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },
  rowArtist: {
    color: "#94a3b8",
    fontSize: 12,
    fontWeight: "500",
  },
  queueOrderPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: "rgba(255, 255, 255, 0.1)",
  },
  queueOrderText: {
    color: "#e2e8f0",
    fontSize: 11,
    fontWeight: "700",
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  clearQueueBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: "rgba(255, 107, 107, 0.12)",
  },
  clearQueueText: {
    color: "#ff6b6b",
    fontSize: 11,
    fontWeight: "700",
  },
  playNextActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  removeQueueBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  emptySheetWrap: {
    paddingVertical: 32,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  emptySheetText: {
    color: "#94a3b8",
    fontSize: 13,
    fontWeight: "600",
  },
  smartPickRow: {
    backgroundColor: "rgba(34, 197, 94, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(34, 197, 94, 0.35)",
  },
  autoNextPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: "rgba(34, 197, 94, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(34, 197, 94, 0.45)",
  },
  autoNextText: {
    color: "#22c55e",
    fontSize: 11,
    fontWeight: "700",
  },
});

export default RecommendedNextSection;
