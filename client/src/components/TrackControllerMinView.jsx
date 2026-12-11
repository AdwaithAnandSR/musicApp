import React, { useState } from "react";
import {
  Animated,
  Dimensions,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { Image } from "expo-image";

import handleSwipe from "@controllers/handleMinViewSwipes.js";
import { useTrackTheme } from "@hooks/fullView/useTrackTheme.js";
import { getTrackId } from "@services/trackColorsService.js";
import { usePlayer, useProgress } from "@store/player";
import { useStatus } from "@store/appState.store.js";
import { formatTrackSubtitle } from "@utils/playlistUtils.js";
import Equalizer from "./Equalizer.jsx";

const { height: vh, width: vw } = Dimensions.get("window");

const IMG_SIZE = Math.max(42, vh * 0.056);
const IMG_RADIUS = 12;
const BASE_TAB_BAR_OFFSET = 82;

// Isolated leaf subscriber: only updates at 2Hz progress ticks.
const MiniProgressBar = ({ barColor }) => {
  const progress = useProgress((state) => state.progress || 0);
  const clamped = Math.max(0, Math.min(1, progress));

  return (
    <View pointerEvents="none" style={styles.progressTrack}>
      <View
        style={[
          styles.progressFill,
          { width: `${clamped * 100}%`, backgroundColor: barColor },
        ]}
      />
    </View>
  );
};

// Isolated leaf subscriber: shows queued Play Next count when non-empty.
const MiniPlayNextBadge = () => {
  const playNextCount = usePlayer(
    (state) => state.playNextQueue?.length || 0,
  );
  if (playNextCount <= 0) return null;

  return (
    <View style={styles.playNextPill}>
      <Text style={styles.playNextPillText}>{playNextCount} next</Text>
    </View>
  );
};

// Isolated leaf subscriber: only re-renders on play/pause changes.
const MiniTransportControls = () => {
  const isPlaying = usePlayer((state) => state.isPlaying);

  return (
    <View style={styles.controlsRow}>
      <TouchableOpacity
        onPress={() => usePlayer.getState().playPause()}
        activeOpacity={0.7}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? "Pause" : "Play"}
        style={styles.controlBtn}
      >
        <Ionicons
          name={isPlaying ? "pause" : "play"}
          size={20}
          color="#ffffff"
        />
      </TouchableOpacity>
      
    </View>
  );
};

const MiniPlayOverlay = ({ eqColor }) => {
  const isPlaying = usePlayer(
    (state) => state.isPlaying || state.isBuffering,
  );

  return (
    <View style={styles.anim}>
      <Equalizer isPlaying={isPlaying} color={eqColor} size={35} />
    </View>
  );
};

const TrackControllerMinView = () => {
  const isFullViewOpen = useStatus((state) => state.isFullViewOpen);
  const [dragY] = useState(() => new Animated.Value(0));
  const [panResponder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => !useStatus.getState().isFullViewOpen,
      onMoveShouldSetPanResponderCapture: (_evt, gs) =>
        !useStatus.getState().isFullViewOpen &&
        (Math.abs(gs.dx) > 8 || Math.abs(gs.dy) > 8),
      onMoveShouldSetPanResponder: (_evt, gs) =>
        !useStatus.getState().isFullViewOpen &&
        (Math.abs(gs.dx) > 8 || Math.abs(gs.dy) > 8),
      onPanResponderMove: (_evt, gs) => {
        if (gs.dy > 0) {
          dragY.setValue(Math.min(gs.dy, 72));
        } else {
          dragY.setValue(0);
        }
      },
      onPanResponderRelease: (_evt, gs) => {
        if (gs.dy > 45) {
          dragY.setValue(0);
          handleSwipe({ dx: gs.dx, dy: gs.dy });
          return;
        }
        Animated.spring(dragY, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
        handleSwipe({ dx: gs.dx, dy: gs.dy });
      },
      onPanResponderTerminate: (_evt, gs) => {
        Animated.spring(dragY, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
        if (gs.dy > 45 || Math.abs(gs.dx) > 90) {
          handleSwipe({ dx: gs.dx, dy: gs.dy });
        }
      },
    }),
  );
  const insets = useSafeAreaInsets();

  const trackId = usePlayer((state) => getTrackId(state.currentTrack));
  const coverUrl = usePlayer(
    (state) => state.currentTrack?.cover || state.currentTrack?.artwork,
  );
  const title = usePlayer((state) => state.currentTrack?.title);
  const subtitle = usePlayer((state) =>
    formatTrackSubtitle(state.currentTrack),
  );
  const hasUrl = usePlayer((state) => Boolean(state.currentTrack?.url));
  const isStopped = usePlayer((state) => state.isStopped);

  const { colors } = useTrackTheme(trackId, coverUrl, {
    prefetchAdjacent: false,
    fallback: "#712958",
  });

  if (!trackId || !hasUrl || isStopped) return null;

  const eqColor =  colors?.lightVibrant;
  const bgColor =
    colors?.darkVibrant || colors?.dominant || colors?.average || "#51847c";
  const bottomOffset = BASE_TAB_BAR_OFFSET + Math.max(insets.bottom, 14);

  return (
    <Animated.View
      pointerEvents={isFullViewOpen ? "none" : "auto"}
      {...panResponder.panHandlers}
      style={[
        styles.container,
        {
          bottom: bottomOffset,
          backgroundColor: bgColor,
          transform: [{ translateY: dragY }],
        },
      ]}
    >
      <TouchableOpacity
        style={styles.artworkBtn}
        onPress={() => usePlayer.getState().playPause()}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Toggle playback"
      >
        <Image
          source={
            coverUrl
              ? { uri: coverUrl }
              : require("../assets/images/images.jpeg")
          }
          style={styles.artworkImg}
          placeholder={{ blurhash: "LKO2?U%2Tw=w]~RBVZRi};RPxuwH" }}
          contentFit="cover"
          transition={200}
        />

        <MiniPlayOverlay eqColor={eqColor} />
      </TouchableOpacity>

      <View style={styles.textCol}>
        <Text numberOfLines={1} style={styles.title}>
          {title}
        </Text>
        <View style={styles.subtitleRow}>
          {subtitle ? (
            <Text numberOfLines={1} style={styles.subtitle}>
              {subtitle}
            </Text>
          ) : null}
          <MiniPlayNextBadge />
        </View>
      </View>

      <MiniTransportControls />
      <MiniProgressBar barColor={eqColor} />
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    left: 8,
    right: 8,
    height: Math.max(64, vh * 0.082),
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    overflow: "hidden",
    position: "absolute",
    zIndex: 99999,
    paddingHorizontal: 10,
    paddingBottom: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 10,
  },
  artworkBtn: {
    alignItems: "center",
    justifyContent: "center",
  },
  artworkImg: {
    width: IMG_SIZE,
    height: IMG_SIZE,
    borderRadius: IMG_RADIUS,
  },
  anim: {
    width: 35,
    height: 35,
    opacity: 0.8,
    position: "absolute",
  },
  textCol: {
    flex: 1,
    justifyContent: "center",
    gap: 2,
  },
  title: {
    fontWeight: "bold",
    fontFamily: "Sans",
    fontSize: Math.min(15.5, Math.max(13.5, vw * 0.038)),
    color: "#ffffff",
  },
  subtitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  subtitle: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 12,
    fontWeight: "500",
    flexShrink: 1,
  },
  playNextPill: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 8,
    backgroundColor: "rgba(0, 0, 0, 0.3)",
  },
  playNextPillText: {
    color: "#22f97e",
    fontSize: 10,
    fontWeight: "700",
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingRight: 2,
  },
  controlBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.18)",
  },
  progressTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 2.5,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  progressFill: {
    height: "100%",
  },
});

export default TrackControllerMinView;
