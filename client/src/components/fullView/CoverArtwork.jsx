import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  GestureDetector,
  usePanGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Image } from "expo-image";
import Entypo from "@react-native-vector-icons/entypo/static";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import Lyrics from "@components/fullView/LyricsView.jsx";
import { useOptionalTheme } from "@context/ThemeContext";
import { useStatus } from "@store/appState.store.js";
import { usePlayer } from "@store/player";
import {
  ARTWORK_MARGIN_Y,
  ARTWORK_RADIUS,
  ARTWORK_SIZE,
  BLURHASH_PLACEHOLDER,
} from "./fullViewLayout.js";

const REVEAL_DISTANCE = Math.max(150, ARTWORK_SIZE * 0.56);

const CoverArtwork = ({
  lightColor,
  dominantColor,
  showVideo,
  videoUrl,
  heartScale,
  heartOpacity,
  transitionDuration = 1000,
  artworkGesture = null,
  lyricsProgress = null,
  isLyricsGestureActiveSV = null,
  onRevealLyrics = null,
  onHideLyrics = null,
}) => {
  const theme = useOptionalTheme();
  const coverUrl = usePlayer(
    (state) => state.currentTrack?.cover || state.currentTrack?.artwork,
  );
  const hasLyrics = usePlayer((state) =>
    Boolean(
      state.currentTrack?.lyrics?.length ||
        state.currentTrack?.lyricsAsText?.length,
    ),
  );
  const showLyrics = useStatus(
    (state) => state.showLyrics1 || state.showLyrics2,
  );

  const localLyricsProgress = useSharedValue(showLyrics ? 1 : 0);
  const progressSV = lyricsProgress || localLyricsProgress;

  const [isLyricsMounted, setIsLyricsMounted] = useState(showLyrics);
  const [prevShowLyrics, setPrevShowLyrics] = useState(showLyrics);
  if (showLyrics !== prevShowLyrics) {
    setPrevShowLyrics(showLyrics);
    if (showLyrics) {
      setIsLyricsMounted(true);
    }
  }

  const springConfig = theme?.springConfig ?? {
    damping: 16,
    stiffness: 150,
    mass: 0.85,
  };
  const accentColor = lightColor || theme?.colors.accent || "#00E5FF";
  const accentGlow = theme?.colors.accentGlow || "rgba(0, 229, 255, 0.25)";

  useEffect(() => {
    if (showLyrics) {
      progressSV.set(
        withSpring(1, {
          damping: Math.max(14, springConfig.damping),
          stiffness: Math.max(140, springConfig.stiffness * 1.2),
          mass: springConfig.mass,
        }),
      );
    } else {
      progressSV.set(
        withSpring(
          0,
          {
            damping: Math.max(15, springConfig.damping),
            stiffness: Math.max(150, springConfig.stiffness * 1.3),
            mass: springConfig.mass,
          },
          (finished) => {
            "worklet";
            if (finished) {
              scheduleOnRN(setIsLyricsMounted, false);
            }
          },
        ),
      );
    }
  }, [
    progressSV,
    showLyrics,
    springConfig.damping,
    springConfig.mass,
    springConfig.stiffness,
  ]);

  const handleMountPreview = () => {
    setIsLyricsMounted(true);
  };

  const handleRevealCommit = () => {
    setIsLyricsMounted(true);
    onRevealLyrics?.();
  };

  const handleHideCommit = () => {
    onHideLyrics?.();
  };

  const setLyricsGestureFlag = (active) => {
    "worklet";
    if (isLyricsGestureActiveSV) {
      isLyricsGestureActiveSV.set(active);
    }
  };

  const swipeUpRevealGesture = usePanGesture({
    enabled: hasLyrics && !showLyrics,
    activeOffsetY: [-14, 9999],
    failOffsetY: [-9999, 16],
    failOffsetX: [-18, 18],
    onActivate: () => {
      "worklet";
      setLyricsGestureFlag(true);
      scheduleOnRN(handleMountPreview);
    },
    onUpdate: (event) => {
      "worklet";
      const next = Math.max(
        0,
        Math.min(1, -event.translationY / REVEAL_DISTANCE),
      );
      progressSV.set(next);
    },
    onDeactivate: (event) => {
      "worklet";
      const shouldOpen =
        !event.canceled &&
        (progressSV.get() > 0.28 || event.velocityY < -420);

      if (shouldOpen) {
        progressSV.set(
          withSpring(1, {
            damping: Math.max(14, springConfig.damping),
            stiffness: Math.max(150, springConfig.stiffness * 1.25),
            mass: springConfig.mass,
          }),
        );
        scheduleOnRN(handleRevealCommit);
      } else {
        progressSV.set(
          withSpring(
            0,
            {
              damping: Math.max(15, springConfig.damping),
              stiffness: Math.max(160, springConfig.stiffness * 1.3),
              mass: springConfig.mass,
            },
            (finished) => {
              "worklet";
              if (finished) {
                scheduleOnRN(setIsLyricsMounted, false);
              }
            },
          ),
        );
      }
      setLyricsGestureFlag(false);
    },
    onFinalize: () => {
      "worklet";
      setLyricsGestureFlag(false);
    },
  });

  const swipeDownHideGesture = usePanGesture({
    enabled: showLyrics,
    activeOffsetY: [-9999, 12],
    failOffsetX: [-20, 20],
    onActivate: () => {
      "worklet";
      setLyricsGestureFlag(true);
    },
    onUpdate: (event) => {
      "worklet";
      const next = Math.max(
        0,
        Math.min(1, 1 - event.translationY / REVEAL_DISTANCE),
      );
      progressSV.set(next);
    },
    onDeactivate: (event) => {
      "worklet";
      const shouldClose =
        !event.canceled &&
        (progressSV.get() < 0.72 || event.velocityY > 420);

      if (shouldClose) {
        progressSV.set(
          withSpring(
            0,
            {
              damping: Math.max(15, springConfig.damping),
              stiffness: Math.max(160, springConfig.stiffness * 1.3),
              mass: springConfig.mass,
            },
            (finished) => {
              "worklet";
              if (finished) {
                scheduleOnRN(setIsLyricsMounted, false);
              }
            },
          ),
        );
        scheduleOnRN(handleHideCommit);
      } else {
        progressSV.set(
          withSpring(1, {
            damping: Math.max(14, springConfig.damping),
            stiffness: Math.max(150, springConfig.stiffness * 1.25),
            mass: springConfig.mass,
          }),
        );
      }
      setLyricsGestureFlag(false);
    },
    onFinalize: () => {
      "worklet";
      setLyricsGestureFlag(false);
    },
  });

  const noopTapGesture = useTapGesture({ enabled: false });
  const composedArtworkGesture = useSimultaneousGestures(
    artworkGesture ?? noopTapGesture,
    swipeUpRevealGesture,
  );

  const heartAnimatedStyle = useAnimatedStyle(() => {
    "worklet";
    return {
      transform: [{ scale: heartScale.get() }],
      opacity: heartOpacity.get(),
      position: "absolute",
      zIndex: 20,
    };
  });

  const artworkScaleStyle = useAnimatedStyle(() => {
    "worklet";
    const p = progressSV.get();
    return {
      transform: [
        { scale: interpolate(p, [0, 1], [1, 0.92], Extrapolation.CLAMP) },
      ],
      opacity: interpolate(p, [0, 1], [1, 0.36], Extrapolation.CLAMP),
    };
  });

  const lyricsSheetStyle = useAnimatedStyle(() => {
    "worklet";
    const p = progressSV.get();
    return {
      transform: [
        {
          translateY: interpolate(
            p,
            [0, 1],
            [ARTWORK_SIZE, 0],
            Extrapolation.CLAMP,
          ),
        },
      ],
      opacity: interpolate(p, [0, 0.25, 1], [0, 0.9, 1], Extrapolation.CLAMP),
    };
  });

  const cuePillStyle = useAnimatedStyle(() => {
    "worklet";
    const p = progressSV.get();
    return {
      opacity: interpolate(p, [0, 0.25], [1, 0], Extrapolation.CLAMP),
      transform: [
        { translateY: interpolate(p, [0, 0.4], [0, -10], Extrapolation.CLAMP) },
      ],
    };
  });

  const showLyricsOverlay = showLyrics || isLyricsMounted;

  return (
    <View
      style={[
        styles.imageContainer,
        {
          borderColor: showLyrics ? accentColor : "rgba(255, 255, 255, 0.14)",
          shadowColor: dominantColor || accentColor,
        },
      ]}
    >
      <GestureDetector gesture={composedArtworkGesture}>
        <Animated.View collapsable={false} style={styles.artworkTouchArea}>
          <Animated.View style={[styles.imageFill, artworkScaleStyle]}>
            <Image
              source={
                coverUrl
                  ? { uri: coverUrl }
                  : require("@assets/images/images.jpeg")
              }
              placeholder={BLURHASH_PLACEHOLDER}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={transitionDuration}
              filter="contrast(1.2) brightness(0.84)"
              style={[
                styles.imageFill,
                {
                  opacity: showVideo && videoUrl ? 0 : 1,
                },
              ]}
            />
          </Animated.View>

          {hasLyrics && !showLyrics && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.lyricsCuePill,
                {
                  borderColor: accentGlow,
                },
                cuePillStyle,
              ]}
            >
              <Ionicons name="chevron-up" size={14} color={accentColor} />
              <Text style={styles.lyricsCueText}>Swipe up for lyrics</Text>
            </Animated.View>
          )}
        </Animated.View>
      </GestureDetector>

      {showLyricsOverlay && (
        <Animated.View
          collapsable={false}
          pointerEvents={showLyrics ? "auto" : "none"}
          style={[
            styles.lyricsOverlay,
            {
              borderTopColor: accentGlow,
            },
            lyricsSheetStyle,
          ]}
        >
          {showLyrics && (
            <Lyrics showVideo={showVideo} lightVibrant={lightColor} />
          )}

          {!showLyrics && (
            <View style={styles.previewBackdrop}>
              <Text style={[styles.previewTitle, { color: accentColor }]}>
                Release to open lyrics
              </Text>
            </View>
          )}

          <GestureDetector gesture={swipeDownHideGesture}>
            <View
              collapsable={false}
              style={styles.dragHandleBar}
              accessibilityRole="button"
              accessibilityLabel="Swipe down to hide lyrics"
            >
              <View
                style={[
                  styles.dragHandlePill,
                  { backgroundColor: "rgba(255,255,255,0.48)" },
                ]}
              />
            </View>
          </GestureDetector>
        </Animated.View>
      )}

      <Animated.View
        pointerEvents="none"
        style={[heartAnimatedStyle, styles.heartContainer]}
      >
        <Entypo
          name="heart"
          size={150}
          color={dominantColor ?? accentColor}
        />
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  imageContainer: {
    width: ARTWORK_SIZE,
    height: ARTWORK_SIZE,
    borderRadius: ARTWORK_RADIUS,
    overflow: "hidden",
    alignSelf: "center",
    marginVertical: ARTWORK_MARGIN_Y,
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    backgroundColor: "rgba(10, 14, 22, 0.6)",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.42,
    shadowRadius: 22,
    elevation: 12,
  },
  artworkTouchArea: {
    flex: 1,
    width: "100%",
    height: "100%",
  },
  imageFill: {
    width: "100%",
    height: "100%",
  },
  lyricsCuePill: {
    position: "absolute",
    bottom: 14,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(10, 14, 22, 0.64)",
    borderWidth: 1,
  },
  lyricsCueText: {
    color: "rgba(255, 255, 255, 0.9)",
    fontSize: 11.5,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
  lyricsOverlay: {
    ...StyleSheet.absoluteFill,
    borderTopWidth: StyleSheet.hairlineWidth * 1.5,
    overflow: "hidden",
    zIndex: 12,
  },
  previewBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(8, 12, 20, 0.72)",
    alignItems: "center",
    justifyContent: "center",
  },
  previewTitle: {
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  dragHandleBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 36,
    zIndex: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  dragHandlePill: {
    width: 44,
    height: 5,
    borderRadius: 3,
  },
  heartContainer: {
    alignItems: "center",
    width: "100%",
  },
});

export default CoverArtwork;
