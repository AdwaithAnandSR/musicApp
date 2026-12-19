import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { BlurTargetView } from "expo-blur";
import {
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";

import { SeasonalSkiaBackground } from "@components/SeasonalSkiaBackground";
import Controllers from "@components/fullView/ControllersContainer.jsx";
import CoverArtwork from "@components/fullView/CoverArtwork.jsx";
import Footer from "@components/fullView/Footer.jsx";
import NavBar from "@components/fullView/NavBar.jsx";
import OptionsContainer from "@components/fullView/OptionsContainer.jsx";
import PlaylistBottomSheet from "@components/fullView/PlaylistBottomSheet.jsx";
import SideSpeedZone from "@components/fullView/SideSpeedZone.jsx";
import SliderContainer from "@components/fullView/SliderContainer.jsx";
import SwipeUnderlayCard from "@components/fullView/SwipeUnderlayCard.jsx";
import TrackTitle from "@components/fullView/TrackTitle.jsx";
import VideoBackground from "@components/fullView/VideoBackground.jsx";
import { GlassCard } from "@components/kinetic/GlassCard";
import { useOptionalTheme } from "@context/ThemeContext";
import { useFullViewGestures } from "@hooks/fullView/useFullViewGestures.js";
import { useTrackTheme } from "@hooks/fullView/useTrackTheme.js";
import { getTrackId } from "@services/trackColorsService.js";
import { useStatus } from "@store/appState.store.js";
import { usePlayer } from "@store/player";

import { getFrontCardMotion } from "@components/fullView/cardSwipeMotion.js";

import {
  CARD_BORDER_RADIUS,
  VIEWPORT_HEIGHT as vh,
  VIEWPORT_WIDTH as vw,
} from "@components/fullView/fullViewLayout.js";

const TrackControllerFullView = () => {
  const theme = useOptionalTheme();
  const [showVideo, setShowVideo] = useState(false);
  const [skipCoverTransition, setSkipCoverTransition] = useState(false);
  const [playlistSheetVisible, setPlaylistSheetVisible] = useState(false);

  const trackId = usePlayer((state) => getTrackId(state.currentTrack));
  const coverUrl = usePlayer(
    (state) => state.currentTrack?.cover || state.currentTrack?.artwork,
  );
  const videoUrl = usePlayer((state) => state.currentTrack?.videoUrl);
  const defaultDuration = usePlayer((state) => state.currentTrack?.duration);
  const showLyrics = useStatus(
    (state) => state.showLyrics1 || state.showLyrics2,
  );

  const { topColor, lightColor, dominantColor } = useTrackTheme(
    trackId,
    coverUrl,
  );

  const translateY = useSharedValue(0);
  const isPlaylistOpenSV = useSharedValue(false);
  const cardSizeSV = useSharedValue({ width: vw, height: vh });
  const cardAngle = useSharedValue(0);
  const isCommittingSwipe = useSharedValue(false);
  const isDraggingHorizontalSV = useSharedValue(false);
  const isSpeedActiveSV = useSharedValue(false);
  const isLyricsGestureActiveSV = useSharedValue(false);
  const lyricsProgress = useSharedValue(0);
  const heartScale = useSharedValue(0);
  const heartOpacity = useSharedValue(0);

  const commitPreviewRef = useRef(null);
  const resetPreviewRef = useRef(null);
  const bgBlurTargetRef = useRef(null);

  useEffect(() => {
    if (!trackId && router.canGoBack()) {
      router.back();
    }
  }, [trackId]);

  useEffect(() => {
    isPlaylistOpenSV.set(playlistSheetVisible);
  }, [playlistSheetVisible, isPlaylistOpenSV]);

  useEffect(() => {
    useStatus.getState().setFullViewOpen(true);
    return () => {
      useStatus.getState().setFullViewOpen(false);
      useStatus.getState().resetShowLyrics();
    };
  }, []);

  const handleRevealLyrics = () => {
    const track = usePlayer.getState().currentTrack;
    const status = useStatus.getState();
    if (!track || status.showLyrics1 || status.showLyrics2) return;

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (track.lyrics?.length) {
      status.setShowLyrics1();
      if (track.synced && !status.showSyncedLyric) {
        status.setShowSyncedLyric();
      }
    } else if (track.lyricsAsText?.length) {
      status.setShowLyrics2();
    }
  };

  const handleHideLyrics = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    useStatus.getState().resetShowLyrics();
  };

  const { rootPanGesture, artworkGesture } = useFullViewGestures({
    trackId,
    videoUrl,
    showLyrics,
    translateY,
    isPlaylistOpenSV,
    onOpenPlaylistSheet: () => setPlaylistSheetVisible(true),
    cardSizeSV,
    cardAngle,
    isCommittingSwipe,
    isDraggingHorizontalSV,
    isSpeedActiveSV,
    isLyricsGestureActiveSV,
    heartScale,
    heartOpacity,
    onToggleVideo: () => setShowVideo((prev) => !prev),
    onGoBack: () => router.back(),
    commitPreviewRef,
    resetPreviewRef,
    setSkipCoverTransition,
  });

  const handleCardLayout = (e) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      cardSizeSV.set({ width, height });
    }
  };

  const registerPreviewHandlers = (capture, clear) => {
    commitPreviewRef.current = capture;
    resetPreviewRef.current = clear;
  };

  const animatedStyle = useAnimatedStyle(() => {
    "worklet";
    const deg = cardAngle.get();
    const ty = translateY.get();
    const absDeg = Math.abs(deg);

    if (absDeg < 0.01) {
      return {
        opacity: 1,
        transform: [{ translateY: ty }],
      };
    }

    const motion = getFrontCardMotion(deg, cardSizeSV.get().height || vh);

    return {
      opacity: interpolate(absDeg, [0, 72, 89], [1, 1, 0], Extrapolation.CLAMP),
      transform: [
        { translateY: ty },
        { translateX: motion.translateX },
        { rotateZ: `${motion.rotateZ}deg` },
      ],
    };
  });

  if (!trackId) return null;

  const blendedAccent = lightColor || theme?.colors.accent || dominantColor;

  return (
    <GestureHandlerRootView
      style={styles.gestureRoot}
      unstable_forceActive
    >
      <View collapsable={false} style={styles.rootStage}>
        <GestureDetector gesture={rootPanGesture}>
          <Animated.View
            collapsable={false}
            onLayout={handleCardLayout}
            style={styles.cardStage}
          >
            <SwipeUnderlayCard
              cardAngle={cardAngle}
              isCommittingSwipe={isCommittingSwipe}
              isDraggingHorizontalSV={isDraggingHorizontalSV}
              registerPreviewHandlers={registerPreviewHandlers}
            />

            <Animated.View
              collapsable={false}
              style={[styles.frontCard, animatedStyle]}
            >
              <View style={styles.container}>
                {/* Blurred backdrop target: seasonal SkSL shader + track color glaze */}
                <BlurTargetView
                  ref={bgBlurTargetRef}
                  style={styles.backdropTarget}
                >
                  <SeasonalSkiaBackground
                    particleCountOverride={44}
                    style={styles.seasonalBackdrop}
                  />
                  <LinearGradient
                    pointerEvents="none"
                    colors={[
                      topColor || theme?.colors.background || "#0B0E14",
                      "rgba(6, 9, 16, 0.58)",
                      "rgba(4, 6, 12, 0.88)",
                    ]}
                    locations={[0, 0.48, 1]}
                    style={StyleSheet.absoluteFill}
                  />
                  <VideoBackground videoUrl={videoUrl} showVideo={showVideo} />
                </BlurTargetView>

                <View style={styles.foregroundColumn} pointerEvents="box-none">
                  <NavBar />
                  <TrackTitle />
                  <OptionsContainer key={trackId} lightVibrant={lightColor} />

                  <CoverArtwork
                    lightColor={lightColor}
                    dominantColor={dominantColor}
                    showVideo={showVideo}
                    videoUrl={videoUrl}
                    heartScale={heartScale}
                    heartOpacity={heartOpacity}
                    transitionDuration={skipCoverTransition ? 0 : 1000}
                    artworkGesture={artworkGesture}
                    lyricsProgress={lyricsProgress}
                    isLyricsGestureActiveSV={isLyricsGestureActiveSV}
                    onRevealLyrics={handleRevealLyrics}
                    onHideLyrics={handleHideLyrics}
                  />

                  <View style={styles.transportDock}>
                    <GlassCard
                      elevation="floating"
                      borderRadius={28}
                      active={false}
                      accentColor={blendedAccent}
                      blurTarget={bgBlurTargetRef}
                      interactive={false}
                      style={styles.transportCard}
                      contentStyle={styles.transportCardContent}
                    >
                      <SliderContainer
                        defaultDuration={defaultDuration}
                        lightVibrant={lightColor}
                      />
                      <Controllers accentColor={blendedAccent} />
                      <Footer lightColor={lightColor} />
                    </GlassCard>
                  </View>
                </View>

                <SideSpeedZone
                  isSpeedActiveSV={isSpeedActiveSV}
                  isPlaylistOpenSV={isPlaylistOpenSV}
                  translateY={translateY}
                  cardAngle={cardAngle}
                  isCommittingSwipe={isCommittingSwipe}
                  accentColor={blendedAccent}
                  showLyrics={showLyrics}
                />
              </View>
            </Animated.View>
            <PlaylistBottomSheet
              visible={playlistSheetVisible && Boolean(trackId)}
              onClose={() => setPlaylistSheetVisible(false)}
            />
          </Animated.View>
        </GestureDetector>
      </View>
    </GestureHandlerRootView>
  );
};

const styles = StyleSheet.create({
  gestureRoot: {
    flex: 1,
    backgroundColor: "transparent",
  },
  rootStage: {
    flex: 1,
    backgroundColor: "transparent",
  },
  cardStage: {
    flex: 1,
    borderRadius: CARD_BORDER_RADIUS,
    backgroundColor: "transparent",
    overflow: "visible",
  },
  frontCard: {
    flex: 1,
    zIndex: 1,
    borderRadius: CARD_BORDER_RADIUS,
    overflow: "hidden",
  },
  container: {
    flex: 1,
    borderRadius: CARD_BORDER_RADIUS,
    overflow: "hidden",
    backgroundColor: "#0B0E14",
  },
  backdropTarget: {
    ...StyleSheet.absoluteFill,
  },
  seasonalBackdrop: {
    opacity: 0.72,
  },
  foregroundColumn: {
    flex: 1,
  },
  transportDock: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 10,
    paddingBottom: 14,
  },
  transportCard: {
    width: "100%",
  },
  transportCardContent: {
    paddingTop: 10,
    paddingBottom: 12,
    paddingHorizontal: 0,
  },
});

export default TrackControllerFullView;
