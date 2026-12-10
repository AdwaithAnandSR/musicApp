import { useEffect, useRef, useState } from "react";
import {
  Dimensions,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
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

import { fetchSuggestedNext } from "@controllers/song.controller.js";
import Toast from "@services/Toast.js";
import { usePlayer } from "@store/player";
import { getTrackId, normalizeTracks } from "../../player/trackNormalizer.js";
import {
  RECOMMENDED_BAR_HEIGHT,
  RECOMMENDED_BAR_MARGIN_TOP,
  RECOMMENDED_BAR_MARGIN_X,
  buildTrackExcludeIds,
  formatRecommendedArtist,
  pickHighlightedRecommendation,
} from "./fullViewLayout.js";

const DEFAULT_ARTWORK = require("@assets/images/images.jpeg");
const { height: vh } = Dimensions.get("window");

const RecommendationTrackRow = ({ item, rightElement }) => {
  const cover = item?.cover || item?.artwork;
  const artist = formatRecommendedArtist(item);

  return (
    <View style={styles.sheetRow}>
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

const buildSheetRows = (playNextQueue, recommendations, queuedIdSet) => {
  const rows = [];
  if (playNextQueue.length > 0) {
    rows.push({
      type: "header",
      key: "header-play-next",
      title: `Playing Next (${playNextQueue.length})`,
    });
    playNextQueue.forEach((item, idx) => {
      const id = getTrackId(item) || idx;
      rows.push({
        type: "playNext",
        key: `pn-${id}-${idx}`,
        item,
        order: idx + 1,
      });
    });
  }

  rows.push({
    type: "header",
    key: "header-suggestions",
    title:
      playNextQueue.length > 0 ? "More Suggestions" : "Up Next Suggestions",
  });

  recommendations.forEach((item, idx) => {
    const id = getTrackId(item) || idx;
    rows.push({
      type: "suggestion",
      key: `rec-${id}-${idx}`,
      item,
      isQueued: Boolean(id && queuedIdSet.has(id)),
    });
  });

  return rows;
};

const RecommendationsModal = ({
  visible,
  onClose,
  recommendations,
  playNextQueue,
  queuedIdSet,
  smartQueueEnabled,
  sheetFeedback,
  onPlayNext,
}) => {
  const sheetRows = visible
    ? buildSheetRows(playNextQueue, recommendations, queuedIdSet)
    : [];
  const listHeight = Math.min(
    Math.round(vh * 0.5),
    Math.max(160, sheetRows.length * 64 + 12),
  );

  const renderSheetRow = ({ item: row }) => {
    if (row.type === "header") {
      return <Text style={styles.sectionLabel}>{row.title}</Text>;
    }
    if (row.type === "playNext") {
      return (
        <RecommendationTrackRow
          item={row.item}
          rightElement={
            <View style={styles.queueOrderPill}>
              <Text style={styles.queueOrderText}>#{row.order}</Text>
            </View>
          }
        />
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
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.modalRoot}>
        <Pressable style={styles.sheetBackdrop} onPress={onClose} />
        <View style={styles.sheetContainer}>
          <View style={styles.sheetHandle} />

          <View style={styles.sheetHeader}>
            <View style={styles.sheetHeaderTextCol}>
              <Text style={styles.sheetTitle}>Recommended Next</Text>
              <Text style={styles.sheetSubtitle}>
                {smartQueueEnabled
                  ? "Smart Queue active · Tap + Next to prioritize"
                  : "Tap + Next to play right after current track"}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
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
            <View style={[styles.sheetListFrame, { height: listHeight }]}>
              <FlashList
                data={sheetRows}
                keyExtractor={(row) => row.key}
                getItemType={(row) => row.type}
                estimatedItemSize={64}
                renderItem={renderSheetRow}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.sheetListContent}
              />
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const RecommendedNextSection = ({ lightColor = null }) => {
  const [recommendations, setRecommendations] = useState([]);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [sheetFeedback, setSheetFeedback] = useState("");

  const recommendationsCacheRef = useRef(new Map());
  const feedbackTimerRef = useRef(null);

  const trackId = usePlayer((state) => getTrackId(state.currentTrack));
  const playNextQueue = usePlayer((state) => state.playNextQueue || []);
  const smartQueueEnabled = usePlayer((state) =>
    Boolean(state.smartQueueEnabled),
  );

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!trackId) {
      setRecommendations([]);
      setSheetVisible(false);
      return;
    }

    const cached = recommendationsCacheRef.current.get(trackId);
    if (cached !== undefined) {
      setRecommendations(cached);
      return;
    }

    let active = true;
    setRecommendations([]);

    const loadRecommendations = async () => {
      try {
        const { playNextQueue: currentPlayNext = [] } = usePlayer.getState();
        const excludeIds = buildTrackExcludeIds(trackId, currentPlayNext);

        const rawSongs = await fetchSuggestedNext(trackId, excludeIds);
        const normalized = await normalizeTracks(
          Array.isArray(rawSongs) ? rawSongs : [],
        );
        const validTracks = normalized.filter(
          (song) => song && getTrackId(song) && song.url,
        );

        if (recommendationsCacheRef.current.size >= 40) {
          const oldestKey = recommendationsCacheRef.current.keys().next().value;
          if (oldestKey !== undefined) {
            recommendationsCacheRef.current.delete(oldestKey);
          }
        }
        recommendationsCacheRef.current.set(trackId, validTracks);

        if (active) {
          setRecommendations(validTracks);
        }
      } catch (_) {
        if (active) {
          setRecommendations([]);
        }
      }
    };

    void loadRecommendations();

    return () => {
      active = false;
    };
  }, [trackId]);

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

  useEffect(() => {
    if (hasHighlight)
      entryScale.value = withSpring(1, { damping: 14, stiffness: 180 });
    else entryScale.value = 0.35;
  }, [hasHighlight, entryScale]);

  if (!highlightedTrack) return null;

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

  const accent = lightColor || "#22c55e";
  const highlightedCover = highlightedTrack?.cover || highlightedTrack?.artwork;
  const highlightedArtist = formatRecommendedArtist(highlightedTrack);

  return (
    <>
      <AnimatedPressable
        onPress={() => setSheetVisible(true)}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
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
              RECOMMENDED NEXT
            </Text>
            <Text style={styles.recCountText}>
              {playNextQueue.length > 0
                ? `• ${playNextQueue.length} queued`
                : `• ${recommendations.length}`}
            </Text>
            <Ionicons
              name="chevron-up"
              size={12}
              color="rgba(255,255,255,0.5)"
            />
          </View>

          <Text numberOfLines={1} style={styles.recTrackLine}>
            <Text style={styles.recTitle}>
              {highlightedTrack.title || "Unknown Track"}
            </Text>
            {highlightedArtist ? (
              <Text style={styles.recArtist}>{` · ${highlightedArtist}`}</Text>
            ) : null}
          </Text>
        </View>

        <Animated.View style={badgeAnimatedStyle}>
          <PlayNextBadgeButton
            isQueued={isHighlightedQueued}
            onPress={(e) => handleAddPlayNext(highlightedTrack, e)}
            accessibilityLabel={`Play ${highlightedTrack.title || "track"} next`}
          />
        </Animated.View>
      </AnimatedPressable>

      <RecommendationsModal
        visible={sheetVisible && recommendations.length > 0}
        onClose={() => setSheetVisible(false)}
        recommendations={recommendations}
        playNextQueue={playNextQueue}
        queuedIdSet={queuedIdSet}
        smartQueueEnabled={smartQueueEnabled}
        sheetFeedback={sheetFeedback}
        onPlayNext={handleAddPlayNext}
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
  modalRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheetBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
  },
  sheetContainer: {
    backgroundColor: "#111115",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.1)",
    maxHeight: vh * 0.68,
    paddingTop: 10,
    paddingBottom: 24,
    paddingHorizontal: 18,
  },
  sheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.22)",
    alignSelf: "center",
    marginBottom: 14,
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
});

export default RecommendedNextSection;
