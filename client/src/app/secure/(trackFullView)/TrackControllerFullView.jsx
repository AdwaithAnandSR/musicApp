import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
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
import { useFullViewGestures } from "@hooks/fullView/useFullViewGestures.js";
import { useTrackTheme } from "@hooks/fullView/useTrackTheme.js";
import { getTrackId } from "@services/trackColorsService.js";
import { useStatus } from "@store/appState.store.js";
import { usePlayer } from "@store/player";

import { getFrontCardMotion } from "@components/fullView/cardSwipeMotion.js"

import {
  CARD_BORDER_RADIUS,
  VIEWPORT_HEIGHT as vh,
  VIEWPORT_WIDTH as vw,
} from "@components/fullView/fullViewLayout.js";

const TrackControllerFullView = () => {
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
    (state) => state.showLyrics1 || state.showLyrics2 || state.showSyncedLyric,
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
  const heartScale = useSharedValue(0);
  const heartOpacity = useSharedValue(0);

  const commitPreviewRef = useRef(null);
  const resetPreviewRef = useRef(null);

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
              <LinearGradient
                colors={[topColor, "#000000"]}
                style={styles.container}
              >
                <VideoBackground videoUrl={videoUrl} showVideo={showVideo} />
                <NavBar />
                <TrackTitle />
                <OptionsContainer key={trackId} lightVibrant={lightColor} />

                <GestureDetector gesture={artworkGesture}>
                  <Animated.View collapsable={false}>
                    <CoverArtwork
                      lightColor={lightColor}
                      dominantColor={dominantColor}
                      showVideo={showVideo}
                      videoUrl={videoUrl}
                      heartScale={heartScale}
                      heartOpacity={heartOpacity}
                      transitionDuration={skipCoverTransition ? 0 : 1000}
                    />
                  </Animated.View>
                </GestureDetector>

                <SliderContainer
                  defaultDuration={defaultDuration}
                  lightVibrant={lightColor}
                />
                <Controllers />
                <Footer lightColor={lightColor} />

                <SideSpeedZone
                  isSpeedActiveSV={isSpeedActiveSV}
                  isPlaylistOpenSV={isPlaylistOpenSV}
                  translateY={translateY}
                  cardAngle={cardAngle}
                  isCommittingSwipe={isCommittingSwipe}
                  accentColor={lightColor || dominantColor}
                  showLyrics={showLyrics}
                />
              </LinearGradient>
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
  },
});

export default TrackControllerFullView;
