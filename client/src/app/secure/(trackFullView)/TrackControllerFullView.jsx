import { useState, useEffect, useRef } from "react";
import { View, StyleSheet } from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withSequence,
  withDelay,
  interpolate,
  Extrapolation,
  Easing,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
  GestureDetector,
  GestureHandlerRootView,
  useCompetingGestures,
  useLongPressGesture,
  usePanGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import { getColors } from "react-native-image-colors";
import { Image } from "expo-image";
import { router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";

import { useStatus } from "@store/appState.store.js";
import { usePlayer } from "@store/player";

import VideoBackground from "@components/fullView/VideoBackground.jsx";
import CoverArtwork from "@components/fullView/CoverArtwork.jsx";
import TrackTitle from "@components/fullView/TrackTitle.jsx";
import Controllers from "@components/fullView/ControllersContainer.jsx";
import SliderContainer from "@components/fullView/SliderContainer.jsx";
import NavBar from "@components/fullView/NavBar.jsx";
import Footer from "@components/fullView/Footer.jsx";
import OptionsContainer from "@components/fullView/OptionsContainer.jsx";
import PlaylistBottomSheet from "@components/fullView/PlaylistBottomSheet.jsx";
import FullViewCardPreview from "@components/fullView/CardPreview.jsx";
import {
  CARD_BORDER_RADIUS,
  VIEWPORT_HEIGHT as vh,
  VIEWPORT_WIDTH as vw,
} from "@components/fullView/fullViewLayout.js";
import {
  getFrontCardMotion,
  MAX_DRAG_ANGLE,
} from "@components/fullView/cardSwipeMotion.js";
import SpeedControlOverlay from "@components/fullView/SpeedControlOverlay.jsx";
import { isDarkColor, makeLightColor } from "@services/colors";
import handleToggleFavourite from "../../../controllers/playlists/handleToggleFavourite.js";
import { updateCurrentTrackFavourite } from "../../../player/favouriteState.js";

const PLAYLIST_CLOSED_Y = vh * 0.7;
const SWIPE_THRESHOLD = vh * 0.15;
const PLAYLIST_MID = vh * 0.35;

const HORIZONTAL_SWIPE_THRESHOLD = vw * 0.24;
const HORIZONTAL_SWIPE_VELOCITY = 520;
const MAX_RUBBER_BAND_ANGLE = 10;

const MIN_SPEED = 0.5;
const MAX_SPEED = 2.0;
const SPEED_STEP = 0.25;
const SPEED_DRAG_RANGE = 210;
const SIDE_ZONE_WIDTH = vw * 0.22;
const LYRICS_SIDE_ZONE_WIDTH = vw * 0.075;
const getId = (item) => item?._id || item?.id;

function springBackHorizontal(cardAngle) {
  "worklet";
  cardAngle.set(withSpring(0, { damping: 20, stiffness: 260, mass: 0.9 }));
}

const TrackControllerFullView = () => {
  const [trackColorsMap, setTrackColorsMap] = useState({});
  const [showVideo, setShowVideo] = useState(false);

  // Swipe track-switch commit state
  const [committedPreview, setCommittedPreview] = useState(null);
  const [activeSwipeDir, setActiveSwipeDir] = useState("next");
  const [skipCoverTransition, setSkipCoverTransition] = useState(false);

  // Side long-press speed overlay state
  const [speedOverlayVisible, setSpeedOverlayVisible] = useState(false);
  const [speedSide, setSpeedSide] = useState(null);
  const [displaySpeed, setDisplaySpeed] = useState(1.0);

  const showLyrics = useStatus(
    (state) => state.showLyrics1 || state.showLyrics2,
  );

  // Subscribe only to identity/adjacent-track metadata (not position, play/pause, or unrelated queue updates)
  const track = usePlayer((state) => state.currentTrack);
  const repeatMode = usePlayer((state) => state.repeatMode);
  const nextTrack = usePlayer((state) => {
    if (state.repeatMode === "one") return null;
    if (
      state.currentTrackIndex >= 0 &&
      state.currentTrackIndex + 1 < state.queue.length
    ) {
      return state.queue[state.currentTrackIndex + 1] ?? null;
    }
    if (state.repeatMode === "queue" && state.queue.length > 1) {
      return state.queue[0] ?? null;
    }
    return null;
  });
  const prevTrack = usePlayer((state) => {
    if (state.repeatMode === "one") return null;
    if (state.currentTrackIndex - 1 >= 0) {
      return state.queue[state.currentTrackIndex - 1] ?? null;
    }
    if (state.repeatMode === "queue" && state.queue.length > 1) {
      return state.queue[state.queue.length - 1] ?? null;
    }
    return null;
  });
  const hasNextPage = usePlayer((state) =>
    Boolean(
      state.currentPlaylistId &&
      state.playlistControllers[state.currentPlaylistId]?.getHasNextPage?.(),
    ),
  );

  const trackId = getId(track);
  const coverUrl = track?.cover || track?.artwork;
  const videoUrl = track?.videoUrl;

  const canGoNext = Boolean(nextTrack) || (repeatMode !== "one" && hasNextPage);
  const canGoPrev = Boolean(prevTrack);

  const nextTrackId = getId(nextTrack);
  const nextCoverUrl = nextTrack?.cover || nextTrack?.artwork;
  const prevTrackId = getId(prevTrack);
  const prevCoverUrl = prevTrack?.cover || prevTrack?.artwork;

  const getTrackColors = (target) => {
    if (target?.colors && Object.keys(target.colors).length > 0) {
      return target.colors;
    }
    const id = getId(target);
    if (id && trackColorsMap[id]) {
      return trackColorsMap[id];
    }
    return null;
  };

  const colors = getTrackColors(track);

  // Refs for safe RN callbacks
  const nextTrackRef = useRef(nextTrack);
  const prevTrackRef = useRef(prevTrack);
  const trackColorsMapRef = useRef(trackColorsMap);
  const pendingSwipeActiveRef = useRef(false);
  const pendingTargetIdRef = useRef(null);
  const swipeFallbackTimerRef = useRef(null);
  const isSpeedHoldingRef = useRef(false);
  const activeSwipeDirRef = useRef("next");

  useEffect(() => {
    nextTrackRef.current = nextTrack;
    prevTrackRef.current = prevTrack;
    trackColorsMapRef.current = trackColorsMap;
  }, [nextTrack, prevTrack, trackColorsMap]);

  // Color extraction + adjacent artwork & color prefetching
  useEffect(() => {
    let isCurrent = true;

    if (!trackId && router.canGoBack()) {
      router.back();
      return () => {
        isCurrent = false;
      };
    }

    const syncCurrentTrackColors = (targetId, resolved) => {
      usePlayer.setState((state) => {
        if (!state.currentTrack) return state;
        const currentId = getId(state.currentTrack);
        if (currentId !== targetId) return state;
        if (
          state.currentTrack.colors &&
          Object.keys(state.currentTrack.colors).length > 0
        ) {
          return state;
        }
        return {
          currentTrack: { ...state.currentTrack, colors: resolved },
        };
      });
    };

    const resolveAndCacheColors = (
      targetId,
      targetUrl,
      existingColors,
      syncPlayerTrack,
    ) => {
      if (!targetId || !targetUrl) return;
      if (existingColors && Object.keys(existingColors).length > 0) {
        return;
      }

      const cachedColors = trackColorsMapRef.current[targetId];
      if (cachedColors) {
        if (syncPlayerTrack) {
          syncCurrentTrackColors(targetId, cachedColors);
        }
        return;
      }

      getColors(targetUrl, {
        fallback: "#fd47bd",
        cache: true,
        key: targetId || targetUrl,
      })
        .then((c) => {
          if (!isCurrent) return;
          setTrackColorsMap((prev) =>
            prev[targetId] ? prev : { ...prev, [targetId]: c },
          );
          if (syncPlayerTrack) {
            syncCurrentTrackColors(targetId, c);
          }
        })
        .catch(() => {});
    };

    resolveAndCacheColors(trackId, coverUrl, track?.colors, true);

    if (nextTrackId && nextCoverUrl) {
      Image.prefetch(nextCoverUrl, "memory-disk").catch(() => {});
      resolveAndCacheColors(
        nextTrackId,
        nextCoverUrl,
        nextTrack?.colors,
        false,
      );
    }
    if (prevTrackId && prevCoverUrl) {
      Image.prefetch(prevCoverUrl, "memory-disk").catch(() => {});
      resolveAndCacheColors(
        prevTrackId,
        prevCoverUrl,
        prevTrack?.colors,
        false,
      );
    }

    return () => {
      isCurrent = false;
    };
  }, [
    trackId,
    coverUrl,
    track?.colors,
    nextTrackId,
    nextCoverUrl,
    nextTrack?.colors,
    prevTrackId,
    prevCoverUrl,
    prevTrack?.colors,
  ]);

  useEffect(() => {
    useStatus.getState().setFullViewOpen(true);
    return () => {
      useStatus.getState().setFullViewOpen(false);
      useStatus.getState().resetShowLyrics();
    };
  }, []);

  // ── Shared values ──
  const translateY = useSharedValue(0);
  const playlistTranslateY = useSharedValue(PLAYLIST_CLOSED_Y);
  const context = useSharedValue({
    y: PLAYLIST_CLOSED_Y,
    startY: 0,
    target: null,
    initialized: false,
  });

  const cardSizeSV = useSharedValue({ width: vw, height: vh });
  const cardAngle = useSharedValue(0);
  const isCommittingSwipe = useSharedValue(false);
  const activeSwipeDirSV = useSharedValue("next");
  const canGoNextSV = useSharedValue(canGoNext);
  const canGoPrevSV = useSharedValue(canGoPrev);
  const showLyricsSV = useSharedValue(showLyrics);

  // Side speed shared values
  const isSpeedActiveSV = useSharedValue(false);
  const speedEnterSV = useSharedValue(0);
  const speedSideSV = useSharedValue(0);
  const rawSpeedSV = useSharedValue(1.0);
  const activeSpeedNotchSV = useSharedValue(1.0);
  const badgePulseSV = useSharedValue(1);

  // ── Heart animation shared values ──
  const heartScale = useSharedValue(0);
  const heartOpacity = useSharedValue(0);

  // Sync React flags to worklets
  useEffect(() => {
    canGoNextSV.set(canGoNext);
    canGoPrevSV.set(canGoPrev);
  }, [canGoNext, canGoPrev, canGoNextSV, canGoPrevSV]);

  useEffect(() => {
    showLyricsSV.set(showLyrics);
  }, [showLyrics, showLyricsSV]);

  const updateSwipeDirection = (direction) => {
    if (activeSwipeDirRef.current === direction) return;
    activeSwipeDirRef.current = direction;
    setActiveSwipeDir(direction);
  };

  const resetSwipeVisuals = () => {
    if (swipeFallbackTimerRef.current) {
      clearTimeout(swipeFallbackTimerRef.current);
      swipeFallbackTimerRef.current = null;
    }
    pendingSwipeActiveRef.current = false;
    pendingTargetIdRef.current = null;
    cardAngle.set(0);
    isCommittingSwipe.set(false);
    activeSwipeDirSV.set("next");
    setCommittedPreview(null);
    updateSwipeDirection("next");
    requestAnimationFrame(() => {
      setSkipCoverTransition(false);
    });
  };

  // Cleanup timers & playback rate on unmount
  useEffect(() => {
    return () => {
      if (swipeFallbackTimerRef.current) {
        clearTimeout(swipeFallbackTimerRef.current);
      }
      if (isSpeedHoldingRef.current) {
        usePlayer.getState().setRate(1.0);
        isSpeedHoldingRef.current = false;
      }
    };
  }, []);

  // Complete seamless handoff as soon as the new track renders onto the main card
  useEffect(() => {
    if (!pendingSwipeActiveRef.current) return;
    if (!pendingTargetIdRef.current || trackId === pendingTargetIdRef.current) {
      let raf1 = 0;
      let raf2 = 0;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          resetSwipeVisuals();
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
  }, [trackId]);

  const goBack = () => router.back();

  const toggleVideo = () => {
    setShowVideo((prev) => !prev);
  };

  const triggerHeavyHaptic = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    } catch {}
  };

  const triggerLightHaptic = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
  };

  const commitSwipeTrackChange = (dir) => {
    const targetTrack =
      dir === "next" ? nextTrackRef.current : prevTrackRef.current;
    const targetId = getId(targetTrack) || null;
    const targetColors =
      (targetTrack?.colors && Object.keys(targetTrack.colors).length > 0
        ? targetTrack.colors
        : null) ||
      (targetId ? trackColorsMapRef.current[targetId] : null) ||
      null;

    pendingSwipeActiveRef.current = true;
    pendingTargetIdRef.current = targetId;
    setCommittedPreview({ track: targetTrack, colors: targetColors });
    setSkipCoverTransition(true);

    if (swipeFallbackTimerRef.current) {
      clearTimeout(swipeFallbackTimerRef.current);
    }
    swipeFallbackTimerRef.current = setTimeout(() => {
      if (pendingSwipeActiveRef.current) {
        resetSwipeVisuals();
      }
    }, 700);

    if (dir === "next") {
      usePlayer.getState().next();
    } else {
      usePlayer.getState().prev();
    }
  };

  const startSideSpeed = (sideName, initialRate) => {
    isSpeedHoldingRef.current = true;
    setSpeedSide(sideName);
    setDisplaySpeed(initialRate);
    setSpeedOverlayVisible(true);
    usePlayer.getState().setRate(initialRate);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {}
  };

  const updateSideSpeed = (newRate) => {
    setDisplaySpeed(newRate);
    usePlayer.getState().setRate(newRate);
    try {
      Haptics.selectionAsync();
    } catch {}
  };

  const endSideSpeed = () => {
    if (isSpeedHoldingRef.current) {
      isSpeedHoldingRef.current = false;
      usePlayer.getState().setRate(1.0);
    }
  };

  const hideSpeedOverlay = () => {
    if (!isSpeedHoldingRef.current) {
      setSpeedOverlayVisible(false);
      setSpeedSide(null);
      setDisplaySpeed(1.0);
    }
  };

  const triggerHeartAnimation = () => {
    "worklet";
    heartScale.set(0);
    heartScale.set(
      withSequence(
        withSpring(1.5, { damping: 12, stiffness: 150 }),
        withSpring(1, { damping: 12, stiffness: 100 }),
      ),
    );
    heartOpacity.set(0);
    heartOpacity.set(
      withSequence(
        withTiming(1, { duration: 250 }),
        withDelay(700, withTiming(0, { duration: 400 })),
      ),
    );
  };

  const toggleFavourite = async () => {
    const currentTrack = usePlayer.getState().currentTrack;
    if (!currentTrack) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}

    const isFav = currentTrack.isFav || false;
    const currentTrackId = currentTrack._id || currentTrack.id;
    updateCurrentTrackFavourite(usePlayer.setState, currentTrackId, true);

    const newFavState = await handleToggleFavourite(currentTrackId);

    if (newFavState === null) {
      updateCurrentTrackFavourite(usePlayer.setState, currentTrackId, isFav);
    }
  };

  // ── Gestures (RNGH v3 hooks) ──
  const verticalPanConfig = {
    enabled: !showLyrics,
    activeOffsetY: [-20, 20],
    failOffsetX: [-18, 18],
    onActivate: () => {
      "worklet";
      context.set({
        y: PLAYLIST_CLOSED_Y,
        startY: 0,
        target: null,
        initialized: false,
      });
    },
    onUpdate: (event) => {
      "worklet";
      if (
        isCommittingSwipe.get() ||
        Math.abs(cardAngle.get()) > 0.5 ||
        isSpeedActiveSV.get()
      ) {
        return;
      }
      let currentContext = context.get();
      if (!currentContext.initialized) {
        currentContext = {
          y: playlistTranslateY.get(),
          startY: translateY.get(),
          target: null,
          initialized: true,
        };
        context.set(currentContext);
      }
      let target = currentContext.target;
      if (!target) {
        if (currentContext.y < PLAYLIST_CLOSED_Y) {
          target = "playlist";
        } else if (currentContext.startY > 0) {
          target = "fullView";
        } else if (event.translationY < 0) {
          target = "playlist";
        } else if (event.translationY > 0) {
          target = "fullView";
        }

        if (target) {
          currentContext = { ...currentContext, target };
          context.set(currentContext);
        }
      }

      if (target === "playlist") {
        let newY = currentContext.y + event.translationY;
        newY = Math.max(0, Math.min(newY, PLAYLIST_CLOSED_Y));
        playlistTranslateY.set(newY);
      } else if (target === "fullView") {
        const newY = currentContext.startY + event.translationY;
        translateY.set(newY > 0 ? newY : 0);
      }
    },
    onDeactivate: (event) => {
      "worklet";
      if (
        isCommittingSwipe.get() ||
        Math.abs(cardAngle.get()) > 0.5 ||
        isSpeedActiveSV.get()
      ) {
        return;
      }
      const target = context.get().target;
      if (target === "playlist") {
        if (event.velocityY > 500 || event.translationY > SWIPE_THRESHOLD) {
          playlistTranslateY.set(
            withTiming(PLAYLIST_CLOSED_Y, { duration: 250 }),
          );
        } else if (
          event.velocityY < -500 ||
          event.translationY < -SWIPE_THRESHOLD
        ) {
          playlistTranslateY.set(
            withSpring(0, {
              damping: 20,
              stiffness: 150,
              overshootClamping: true,
            }),
          );
        } else if (playlistTranslateY.get() > PLAYLIST_MID) {
          playlistTranslateY.set(
            withTiming(PLAYLIST_CLOSED_Y, { duration: 250 }),
          );
        } else {
          playlistTranslateY.set(
            withSpring(0, {
              damping: 20,
              stiffness: 150,
              overshootClamping: true,
            }),
          );
        }
      } else {
        if (
          !event.canceled &&
          ((event.translationY > SWIPE_THRESHOLD && event.velocityY >= 0) ||
            (event.velocityY > 500 && event.translationY > 30))
        ) {
          translateY.set(
            withTiming(vh, { duration: 200 }, (finished) => {
              "worklet";
              if (finished) {
                scheduleOnRN(goBack);
              }
            }),
          );
        } else {
          translateY.set(
            withSpring(0, {
              damping: 15,
              stiffness: 200,
              overshootClamping: true,
            }),
          );
        }
      }
    },
  };

  const verticalPanGesture = usePanGesture(verticalPanConfig);

  const horizontalPanGesture = usePanGesture({
    activeOffsetX: [-20, 20],
    failOffsetY: [-15, 15],
    onUpdate: (event) => {
      "worklet";
      if (
        playlistTranslateY.get() < PLAYLIST_CLOSED_Y - 10 ||
        translateY.get() > 5 ||
        isCommittingSwipe.get() ||
        isSpeedActiveSV.get()
      ) {
        return;
      }

      const h = cardSizeSV.get().height || vh;
      const tx = event.translationX;
      if (tx !== 0) {
        const dir = tx < 0 ? "next" : "prev";
        if (activeSwipeDirSV.get() !== dir) {
          activeSwipeDirSV.set(dir);
          scheduleOnRN(updateSwipeDirection, dir);
        }
      }
      const rawDeg = (tx / (h * 0.52)) * 57.2958;
      const hasTarget =
        tx < 0 ? canGoNextSV.get() : tx > 0 ? canGoPrevSV.get() : false;

      let deg = 0;
      if (tx < 0) {
        deg = hasTarget
          ? Math.max(-MAX_DRAG_ANGLE, rawDeg)
          : Math.max(-MAX_RUBBER_BAND_ANGLE, rawDeg * 0.28);
      } else if (tx > 0) {
        deg = hasTarget
          ? Math.min(MAX_DRAG_ANGLE, rawDeg)
          : Math.min(MAX_RUBBER_BAND_ANGLE, rawDeg * 0.28);
      }

      cardAngle.set(deg);
    },
    onDeactivate: (event) => {
      "worklet";
      if (isCommittingSwipe.get()) return;

      if (
        playlistTranslateY.get() < PLAYLIST_CLOSED_Y - 10 ||
        translateY.get() > 5 ||
        isSpeedActiveSV.get()
      ) {
        springBackHorizontal(cardAngle);
        return;
      }

      const tx = event.translationX;
      const vx = event.velocityX;

      const commitNext =
        canGoNextSV.get() &&
        !event.canceled &&
        ((tx < -HORIZONTAL_SWIPE_THRESHOLD && vx <= 120) ||
          (vx < -HORIZONTAL_SWIPE_VELOCITY && tx < -28));

      const commitPrev =
        canGoPrevSV.get() &&
        !event.canceled &&
        ((tx > HORIZONTAL_SWIPE_THRESHOLD && vx >= -120) ||
          (vx > HORIZONTAL_SWIPE_VELOCITY && tx > 28));

      if (commitNext || commitPrev) {
        const dir = commitNext ? "next" : "prev";
        const targetAngle = commitNext ? -90 : 90;
        const duration = Math.max(
          170,
          Math.min(240, 245 - Math.abs(vx) * 0.035),
        );
        const easing = Easing.out(Easing.cubic);

        if (activeSwipeDirSV.get() !== dir) {
          activeSwipeDirSV.set(dir);
          scheduleOnRN(updateSwipeDirection, dir);
        }
        isCommittingSwipe.set(true);
        scheduleOnRN(triggerLightHaptic);

        cardAngle.set(
          withTiming(targetAngle, { duration, easing }, (finished) => {
            "worklet";
            if (finished) {
              scheduleOnRN(commitSwipeTrackChange, dir);
            } else {
              isCommittingSwipe.set(false);
            }
          }),
        );
      } else {
        springBackHorizontal(cardAngle);
      }
    },
  });

  const rootPanGesture = useCompetingGestures(
    verticalPanGesture,
    horizontalPanGesture,
  );

  const handleDoubleTap = () => {
    const currentTrack = usePlayer.getState().currentTrack;
    if (!currentTrack?.isFav) {
      toggleFavourite();
    } else {
      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch {}
    }
  };

  const doubleTapConfig = {
    numberOfTaps: 2,
    onDeactivate: (event) => {
      "worklet";
      if (!event.canceled && !isSpeedActiveSV.get()) {
        triggerHeartAnimation();
        scheduleOnRN(handleDoubleTap);
      }
    },
  };

  const doubleTapGesture = useTapGesture(doubleTapConfig);

  const videoLongPressConfig = {
    minDuration: 500,
    onActivate: (event) => {
      "worklet";
      const sideWidth = showLyricsSV.get()
        ? LYRICS_SIDE_ZONE_WIDTH
        : SIDE_ZONE_WIDTH;
      if (
        isSpeedActiveSV.get() ||
        event.absoluteX <= sideWidth ||
        event.absoluteX >= vw - sideWidth
      ) {
        return;
      }
      if (videoUrl) {
        scheduleOnRN(toggleVideo);
        scheduleOnRN(triggerHeavyHaptic);
      }
    },
  };

  const longPressGesture = useLongPressGesture(videoLongPressConfig);

  const artworkGesture = useSimultaneousGestures(
    doubleTapGesture,
    longPressGesture,
  );

  const createSideSpeedConfig = (sideName, sideSign, initialRate) => ({
    activateAfterLongPress: 260,
    minDistance: 9999,
    shouldCancelWhenOutside: false,
    onActivate: () => {
      "worklet";
      if (
        playlistTranslateY.get() < PLAYLIST_CLOSED_Y - 10 ||
        translateY.get() > 5 ||
        Math.abs(cardAngle.get()) > 0.5 ||
        isCommittingSwipe.get()
      ) {
        return;
      }
      isSpeedActiveSV.set(true);
      speedSideSV.set(sideSign);
      rawSpeedSV.set(initialRate);
      activeSpeedNotchSV.set(initialRate);
      badgePulseSV.set(1);
      speedEnterSV.set(
        withSpring(1, {
          damping: 18,
          stiffness: 260,
          mass: 0.7,
        }),
      );
      scheduleOnRN(startSideSpeed, sideName, initialRate);
    },
    onUpdate: (event) => {
      "worklet";
      if (!isSpeedActiveSV.get() || speedSideSV.get() !== sideSign) {
        return;
      }

      const nextRaw = Math.max(
        MIN_SPEED,
        Math.min(
          MAX_SPEED,
          rawSpeedSV.get() -
            (event.changeY / SPEED_DRAG_RANGE) * (MAX_SPEED - MIN_SPEED),
        ),
      );
      rawSpeedSV.set(nextRaw);

      const snapped = Math.round(nextRaw / SPEED_STEP) * SPEED_STEP;
      const clampedSnapped = Math.max(
        MIN_SPEED,
        Math.min(MAX_SPEED, Math.round(snapped * 100) / 100),
      );

      if (clampedSnapped !== activeSpeedNotchSV.get()) {
        activeSpeedNotchSV.set(clampedSnapped);
        badgePulseSV.set(
          withSequence(
            withSpring(1.12, { damping: 14, stiffness: 360 }),
            withSpring(1, { damping: 16, stiffness: 260 }),
          ),
        );
        scheduleOnRN(updateSideSpeed, clampedSnapped);
      }
    },
    onFinalize: () => {
      "worklet";
      if (!isSpeedActiveSV.get() || speedSideSV.get() !== sideSign) {
        return;
      }
      isSpeedActiveSV.set(false);
      scheduleOnRN(endSideSpeed);
      speedEnterSV.set(
        withTiming(0, { duration: 170 }, (finished) => {
          "worklet";
          if (finished && !isSpeedActiveSV.get()) {
            speedSideSV.set(0);
            scheduleOnRN(hideSpeedOverlay);
          }
        }),
      );
    },
  });

  const leftSpeedGesture = usePanGesture(
    createSideSpeedConfig("left", -1, 0.5),
  );
  const rightSpeedGesture = usePanGesture(
    createSideSpeedConfig("right", 1, 2.0),
  );

  const handleCardLayout = (e) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      cardSizeSV.set({ width, height });
    }
  };

  // ── Animated styles ──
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

  const underlayAnimatedStyle = useAnimatedStyle(() => {
    "worklet";
    const showUnderlay =
      Math.abs(cardAngle.get()) > 0.01 || isCommittingSwipe.get();
    return {
      opacity: showUnderlay ? 1 : 0,
    };
  });

  if (!trackId) return null;

  const topColor =
    colors?.darkVibrant || colors?.dominant || colors?.average || "#111111";

  const lightColor = isDarkColor(colors?.lightVibrant)
    ? makeLightColor(colors?.lightVibrant)
    : colors?.lightVibrant;

  const sameAdjacentTrack = Boolean(
    nextTrack && prevTrack && nextTrackId === prevTrackId,
  );

  let activePreview = null;
  if (committedPreview) {
    activePreview = {
      key: getId(committedPreview.track) || "committed",
      track: committedPreview.track,
      colors: committedPreview.colors,
    };
  } else if (sameAdjacentTrack) {
    activePreview = {
      key: nextTrackId || "both",
      track: nextTrack,
      colors: getTrackColors(nextTrack),
    };
  } else if (activeSwipeDir === "next" && canGoNext) {
    activePreview = {
      key: nextTrackId || "next",
      track: nextTrack,
      colors: getTrackColors(nextTrack),
    };
  } else if (activeSwipeDir === "prev" && canGoPrev) {
    activePreview = {
      key: prevTrackId || "prev",
      track: prevTrack,
      colors: getTrackColors(prevTrack),
    };
  }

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
            <Animated.View
              pointerEvents="none"
              collapsable={false}
              style={[styles.underlayContainer, underlayAnimatedStyle]}
            >
              <View collapsable={false} style={styles.swipeBacking} />
              {activePreview && (
                <FullViewCardPreview
                  key={activePreview.key}
                  track={activePreview.track}
                  colors={activePreview.colors}
                  repeatMode={repeatMode}
                  cardAngle={cardAngle}
                />
              )}
            </Animated.View>

            <Animated.View
              collapsable={false}
              style={[styles.frontCard, animatedStyle]}
            >
              <LinearGradient
                colors={[topColor, "#000000"]}
                style={styles.container}
              >
                {/* Video background */}
                <VideoBackground videoUrl={videoUrl} showVideo={showVideo} />

                {/* navbar */}
                <NavBar />

                {/* title */}
                <TrackTitle />

                <OptionsContainer key={trackId} lightVibrant={lightColor} />

                {/* cover art, lyrics, heart, side speed zones */}
                <GestureDetector gesture={artworkGesture}>
                  <Animated.View collapsable={false}>
                    <CoverArtwork
                      lightColor={lightColor}
                      shadowColor={colors?.lightMuted}
                      dominantColor={colors?.dominant}
                      showVideo={showVideo}
                      videoUrl={videoUrl}
                      heartScale={heartScale}
                      heartOpacity={heartOpacity}
                      transitionDuration={skipCoverTransition ? 0 : 1000}
                    />

                    <GestureDetector gesture={leftSpeedGesture}>
                      <Animated.View
                        collapsable={false}
                        style={[
                          styles.sideSpeedStrip,
                          styles.sideSpeedStripLeft,
                          {
                            width: showLyrics
                              ? LYRICS_SIDE_ZONE_WIDTH
                              : SIDE_ZONE_WIDTH,
                          },
                        ]}
                      />
                    </GestureDetector>

                    <GestureDetector gesture={rightSpeedGesture}>
                      <Animated.View
                        collapsable={false}
                        style={[
                          styles.sideSpeedStrip,
                          styles.sideSpeedStripRight,
                          {
                            width: showLyrics
                              ? LYRICS_SIDE_ZONE_WIDTH
                              : SIDE_ZONE_WIDTH,
                          },
                        ]}
                      />
                    </GestureDetector>
                  </Animated.View>
                </GestureDetector>

                {/* slider */}
                <SliderContainer
                  defaultDuration={track?.duration}
                  lightVibrant={lightColor}
                />

                {/* controllers */}
                <Controllers />

                {/* footer */}
                <Footer />

                {/* Side speed overlay */}
                <SpeedControlOverlay
                  visible={speedOverlayVisible}
                  side={speedSide}
                  displaySpeed={displaySpeed}
                  accentColor={lightColor || colors?.dominant}
                  speedEnterSV={speedEnterSV}
                  rawSpeedSV={rawSpeedSV}
                  speedSideSV={speedSideSV}
                  badgePulseSV={badgePulseSV}
                />
              </LinearGradient>
              <PlaylistBottomSheet playlistTranslateY={playlistTranslateY} />
            </Animated.View>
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
  underlayContainer: {
    // ...StyleSheet.absoluteFillObject,
    position: "absolute",
    zIndex: 0,
    borderRadius: CARD_BORDER_RADIUS,
    overflow: "hidden",
  },
  swipeBacking: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#000000",
    borderRadius: CARD_BORDER_RADIUS,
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
  sideSpeedStrip: {
    position: "absolute",
    top: 0,
    bottom: 0,
    zIndex: 15,
  },
  sideSpeedStripLeft: {
    left: 0,
  },
  sideSpeedStripRight: {
    right: 0,
  },
});

export default TrackControllerFullView;
