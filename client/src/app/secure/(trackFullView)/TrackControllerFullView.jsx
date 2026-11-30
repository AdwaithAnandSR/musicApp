import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { View, StyleSheet, Dimensions } from "react-native";
import Animated, {
    useSharedValue,
    useAnimatedStyle,
    withSpring,
    withTiming,
    withSequence,
    withDelay,
    interpolate,
    Extrapolation,
    Easing
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
    GestureDetector,
    GestureHandlerRootView,
    useCompetingGestures,
    useLongPressGesture,
    usePanGesture,
    useSimultaneousGestures,
    useTapGesture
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
import FullViewCardPreview from "@components/fullView/FullViewCardPreview.jsx";
import SpeedControlOverlay from "@components/fullView/SpeedControlOverlay.jsx";
import { isDarkColor, makeLightColor } from "@services/colors";
import handleToggleFavourite from "../../../controllers/playlists/handleToggleFavourite.js";

const { height: vh, width: vw } = Dimensions.get("window");

const PLAYLIST_CLOSED_Y = vh * 0.7;
const SWIPE_THRESHOLD = vh * 0.15;
const PLAYLIST_MID = vh * 0.35;

const HORIZONTAL_SWIPE_THRESHOLD = vw * 0.24;
const HORIZONTAL_SWIPE_VELOCITY = 520;
const MAX_DRAG_ANGLE = 38;
const MAX_RUBBER_BAND_ANGLE = 10;

const UNDER_BASE_SCALE = 0.96;
const UNDER_BASE_SCRIM = 0.28;
const PARALLAX_ANGLE_RATIO = 0.3;
const PARALLAX_TRANSLATE_MAX = vw * 0.05;

const MIN_SPEED = 0.5;
const MAX_SPEED = 2.0;
const SPEED_STEP = 0.25;
const SPEED_DRAG_RANGE = 210;
const SIDE_ZONE_WIDTH = vw * 0.22;
const LYRICS_SIDE_ZONE_WIDTH = vw * 0.075;

const getId = item => item?._id || item?.id;

const TrackControllerFullView = () => {
    const [trackColorsMap, setTrackColorsMap] = useState({});
    const [showVideo, setShowVideo] = useState(false);

    // Swipe track-switch commit state
    const [committedPreview, setCommittedPreview] = useState(null);
    const [skipCoverTransition, setSkipCoverTransition] = useState(false);

    // Side long-press speed overlay state
    const [speedOverlayVisible, setSpeedOverlayVisible] = useState(false);
    const [speedSide, setSpeedSide] = useState(null);
    const [displaySpeed, setDisplaySpeed] = useState(1.0);

    const showLyrics = useStatus(
        state => state.showLyrics1 || state.showLyrics2
    );

    // Subscribe only to identity/queue metadata (not position/progress ticks)
    const track = usePlayer(state => state.currentTrack);
    const queue = usePlayer(state => state.queue);
    const currentTrackIndex = usePlayer(state => state.currentTrackIndex);
    const repeatMode = usePlayer(state => state.repeatMode);
    const isPlaying = usePlayer(
        state => state.isPlaying || state.isBuffering
    );
    const hasNextPage = usePlayer(state =>
        Boolean(
            state.currentPlaylistId &&
                state.playlistControllers[
                    state.currentPlaylistId
                ]?.getHasNextPage?.()
        )
    );

    const trackId = getId(track);
    const coverUrl = track?.cover || track?.artwork;
    const videoUrl = track?.videoUrl;

    // Resolve adjacent tracks matching queueManager next()/prev() semantics
    const nextTrack = useMemo(() => {
        if (repeatMode === "one") return null;
        if (currentTrackIndex >= 0 && currentTrackIndex + 1 < queue.length) {
            return queue[currentTrackIndex + 1];
        }
        if (repeatMode === "queue" && queue.length > 1) {
            return queue[0];
        }
        return null;
    }, [queue, currentTrackIndex, repeatMode]);

    const prevTrack = useMemo(() => {
        if (repeatMode === "one") return null;
        if (currentTrackIndex - 1 >= 0) {
            return queue[currentTrackIndex - 1];
        }
        if (repeatMode === "queue" && queue.length > 1) {
            return queue[queue.length - 1];
        }
        return null;
    }, [queue, currentTrackIndex, repeatMode]);

    const canGoNext = Boolean(nextTrack) || (repeatMode !== "one" && hasNextPage);
    const canGoPrev = Boolean(prevTrack);

    const nextTrackId = getId(nextTrack);
    const nextCoverUrl = nextTrack?.cover || nextTrack?.artwork;
    const prevTrackId = getId(prevTrack);
    const prevCoverUrl = prevTrack?.cover || prevTrack?.artwork;

    const getTrackColors = useCallback(
        target => {
            if (target?.colors && Object.keys(target.colors).length > 0) {
                return target.colors;
            }
            const id = getId(target);
            if (id && trackColorsMap[id]) {
                return trackColorsMap[id];
            }
            return null;
        },
        [trackColorsMap]
    );

    const colors = getTrackColors(track);

    // Color extraction + adjacent artwork & color prefetching
    useEffect(() => {
        let isCurrent = true;

        if (!trackId && router.canGoBack()) {
            router.back();
            return () => {
                isCurrent = false;
            };
        }

        const resolveAndCacheColors = (
            targetId,
            targetUrl,
            existingColors,
            syncPlayerTrack
        ) => {
            if (!targetId || !targetUrl) return;
            if (existingColors && Object.keys(existingColors).length > 0) {
                setTrackColorsMap(prev =>
                    prev[targetId] ? prev : { ...prev, [targetId]: existingColors }
                );
                return;
            }

            getColors(targetUrl, {
                fallback: "#fd47bd",
                cache: true,
                key: targetId || targetUrl
            })
                .then(c => {
                    if (!isCurrent) return;
                    setTrackColorsMap(prev => ({ ...prev, [targetId]: c }));
                    if (syncPlayerTrack) {
                        usePlayer.setState(state => {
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
                                currentTrack: { ...state.currentTrack, colors: c }
                            };
                        });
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
                false
            );
        }
        if (prevTrackId && prevCoverUrl) {
            Image.prefetch(prevCoverUrl, "memory-disk").catch(() => {});
            resolveAndCacheColors(
                prevTrackId,
                prevCoverUrl,
                prevTrack?.colors,
                false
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
        prevTrack?.colors
    ]);

    useEffect(() => {
        return () => {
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
        initialized: false
    });

    const cardSizeSV = useSharedValue({ width: vw, height: vh });
    const cardAngle = useSharedValue(0);
    const underAngle = useSharedValue(0);
    const underTranslateX = useSharedValue(0);
    const underScale = useSharedValue(UNDER_BASE_SCALE);
    const underScrim = useSharedValue(UNDER_BASE_SCRIM);
    const isCommittingSwipe = useSharedValue(false);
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
        canGoNextSV.value = canGoNext;
        canGoPrevSV.value = canGoPrev;
    }, [canGoNext, canGoPrev, canGoNextSV, canGoPrevSV]);

    useEffect(() => {
        showLyricsSV.value = showLyrics;
    }, [showLyrics, showLyricsSV]);

    // Refs for safe RN callbacks
    const nextTrackRef = useRef(nextTrack);
    const prevTrackRef = useRef(prevTrack);
    const trackColorsMapRef = useRef(trackColorsMap);
    const pendingSwipeActiveRef = useRef(false);
    const pendingTargetIdRef = useRef(null);
    const swipeFallbackTimerRef = useRef(null);
    const isSpeedHoldingRef = useRef(false);

    useEffect(() => {
        nextTrackRef.current = nextTrack;
        prevTrackRef.current = prevTrack;
        trackColorsMapRef.current = trackColorsMap;
    }, [nextTrack, prevTrack, trackColorsMap]);

    const resetSwipeVisuals = useCallback(() => {
        if (swipeFallbackTimerRef.current) {
            clearTimeout(swipeFallbackTimerRef.current);
            swipeFallbackTimerRef.current = null;
        }
        pendingSwipeActiveRef.current = false;
        pendingTargetIdRef.current = null;
        cardAngle.value = 0;
        underAngle.value = 0;
        underTranslateX.value = 0;
        underScale.value = UNDER_BASE_SCALE;
        underScrim.value = UNDER_BASE_SCRIM;
        isCommittingSwipe.value = false;
        setCommittedPreview(null);
        requestAnimationFrame(() => {
            setSkipCoverTransition(false);
        });
    }, [
        cardAngle,
        underAngle,
        underTranslateX,
        underScale,
        underScrim,
        isCommittingSwipe
    ]);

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
    }, [trackId, resetSwipeVisuals]);

    const goBack = useCallback(() => router.back(), []);

    const toggleVideo = useCallback(() => {
        setShowVideo(prev => !prev);
    }, []);

    const triggerHeavyHaptic = useCallback(() => {
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        } catch {}
    }, []);

    const triggerLightHaptic = useCallback(() => {
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch {}
    }, []);

    const commitSwipeTrackChange = useCallback(
        dir => {
            const targetTrack =
                dir === "next" ? nextTrackRef.current : prevTrackRef.current;
            const targetId = getId(targetTrack) || null;
            const targetColors =
                (targetTrack?.colors &&
                Object.keys(targetTrack.colors).length > 0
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
        },
        [resetSwipeVisuals]
    );

    const startSideSpeed = useCallback((sideName, initialRate) => {
        isSpeedHoldingRef.current = true;
        setSpeedSide(sideName);
        setDisplaySpeed(initialRate);
        setSpeedOverlayVisible(true);
        usePlayer.getState().setRate(initialRate);
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        } catch {}
    }, []);

    const updateSideSpeed = useCallback(newRate => {
        setDisplaySpeed(newRate);
        usePlayer.getState().setRate(newRate);
        try {
            Haptics.selectionAsync();
        } catch {}
    }, []);

    const endSideSpeed = useCallback(() => {
        if (isSpeedHoldingRef.current) {
            isSpeedHoldingRef.current = false;
            usePlayer.getState().setRate(1.0);
        }
    }, []);

    const hideSpeedOverlay = useCallback(() => {
        if (!isSpeedHoldingRef.current) {
            setSpeedOverlayVisible(false);
            setSpeedSide(null);
            setDisplaySpeed(1.0);
        }
    }, []);

    const triggerHeartAnimation = useCallback(() => {
        "worklet";
        heartScale.value = 0;
        heartScale.value = withSequence(
            withSpring(1.5, { damping: 12, stiffness: 150 }),
            withSpring(1, { damping: 12, stiffness: 100 })
        );
        heartOpacity.value = 0;
        heartOpacity.value = withSequence(
            withTiming(1, { duration: 250 }),
            withDelay(700, withTiming(0, { duration: 400 }))
        );
    }, [heartScale, heartOpacity]);

    const toggleFavourite = useCallback(async () => {
        const currentTrack = usePlayer.getState().currentTrack;
        if (!currentTrack) return;
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch {}

        const isFav = currentTrack?.isFav || false;
        usePlayer.setState(state => ({
            currentTrack: { ...state.currentTrack, isFav: true }
        }));

        const newFavState = await handleToggleFavourite(
            currentTrack._id || currentTrack.id
        );

        if (newFavState === null) {
            usePlayer.setState(state => ({
                currentTrack: { ...state.currentTrack, isFav: isFav }
            }));
        } else if (newFavState !== true) {
            usePlayer.setState(state => ({
                currentTrack: { ...state.currentTrack, isFav: newFavState }
            }));
        }
    }, []);

    // ── Gestures (RNGH v3 hooks) ──
    const verticalPanConfig = useMemo(
        () => ({
            enabled: !showLyrics,
            activeOffsetY: [-20, 20],
            failOffsetX: [-18, 18],
            onActivate: () => {
                "worklet";
                context.value = {
                    y: PLAYLIST_CLOSED_Y,
                    startY: 0,
                    target: null,
                    initialized: false
                };
            },
            onUpdate: event => {
                "worklet";
                if (
                    isCommittingSwipe.value ||
                    Math.abs(cardAngle.value) > 0.5 ||
                    isSpeedActiveSV.value
                ) {
                    return;
                }
                if (!context.value.initialized) {
                    context.value = {
                        y: playlistTranslateY.value,
                        startY: translateY.value,
                        target: null,
                        initialized: true
                    };
                }
                let target = context.value.target;
                if (!target) {
                    if (context.value.y < PLAYLIST_CLOSED_Y) {
                        target = "playlist";
                    } else if (context.value.startY > 0) {
                        target = "fullView";
                    } else if (event.translationY < 0) {
                        target = "playlist";
                    } else if (event.translationY > 0) {
                        target = "fullView";
                    }

                    if (target) {
                        context.value = { ...context.value, target };
                    }
                }

                if (target === "playlist") {
                    let newY = context.value.y + event.translationY;
                    newY = Math.max(0, Math.min(newY, PLAYLIST_CLOSED_Y));
                    playlistTranslateY.value = newY;
                } else if (target === "fullView") {
                    let newY = context.value.startY + event.translationY;
                    translateY.value = newY > 0 ? newY : 0;
                }
            },
            onDeactivate: event => {
                "worklet";
                if (
                    isCommittingSwipe.value ||
                    Math.abs(cardAngle.value) > 0.5 ||
                    isSpeedActiveSV.value
                ) {
                    return;
                }
                const target = context.value.target;
                if (target === "playlist") {
                    if (
                        event.velocityY > 500 ||
                        event.translationY > SWIPE_THRESHOLD
                    ) {
                        playlistTranslateY.value = withTiming(PLAYLIST_CLOSED_Y, {
                            duration: 250
                        });
                    } else if (
                        event.velocityY < -500 ||
                        event.translationY < -SWIPE_THRESHOLD
                    ) {
                        playlistTranslateY.value = withSpring(0, {
                            damping: 20,
                            stiffness: 150,
                            overshootClamping: true
                        });
                    } else if (playlistTranslateY.value > PLAYLIST_MID) {
                        playlistTranslateY.value = withTiming(PLAYLIST_CLOSED_Y, {
                            duration: 250
                        });
                    } else {
                        playlistTranslateY.value = withSpring(0, {
                            damping: 20,
                            stiffness: 150,
                            overshootClamping: true
                        });
                    }
                } else {
                    if (
                        !event.canceled &&
                        ((event.translationY > SWIPE_THRESHOLD &&
                            event.velocityY >= 0) ||
                            (event.velocityY > 500 && event.translationY > 30))
                    ) {
                        translateY.value = withTiming(
                            vh,
                            { duration: 200 },
                            finished => {
                                "worklet";
                                if (finished) {
                                    scheduleOnRN(goBack);
                                }
                            }
                        );
                    } else {
                        translateY.value = withSpring(0, {
                            damping: 15,
                            stiffness: 200,
                            overshootClamping: true
                        });
                    }
                }
            }
        }),
        [
            showLyrics,
            context,
            isCommittingSwipe,
            cardAngle,
            isSpeedActiveSV,
            playlistTranslateY,
            translateY,
            goBack
        ]
    );

    const verticalPanGesture = usePanGesture(verticalPanConfig);

    const horizontalPanConfig = useMemo(
        () => ({
            activeOffsetX: [-20, 20],
            failOffsetY: [-15, 15],
            onUpdate: event => {
                "worklet";
                if (
                    playlistTranslateY.value < PLAYLIST_CLOSED_Y - 10 ||
                    translateY.value > 5 ||
                    isCommittingSwipe.value ||
                    isSpeedActiveSV.value
                ) {
                    return;
                }

                const h = cardSizeSV.value.height || vh;
                const tx = event.translationX;
                const rawDeg = (tx / (h * 0.52)) * 57.2958;
                const hasTarget =
                    tx < 0 ? canGoNextSV.value : tx > 0 ? canGoPrevSV.value : false;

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

                const absDeg = Math.abs(deg);
                cardAngle.value = deg;
                underAngle.value = hasTarget
                    ? deg * PARALLAX_ANGLE_RATIO
                    : deg * 0.14;
                underTranslateX.value = hasTarget
                    ? (deg / MAX_DRAG_ANGLE) * PARALLAX_TRANSLATE_MAX
                    : 0;
                underScale.value = hasTarget
                    ? interpolate(
                          absDeg,
                          [0, MAX_DRAG_ANGLE],
                          [UNDER_BASE_SCALE, 0.985],
                          Extrapolation.CLAMP
                      )
                    : UNDER_BASE_SCALE;
                underScrim.value = hasTarget
                    ? interpolate(
                          absDeg,
                          [0, MAX_DRAG_ANGLE],
                          [UNDER_BASE_SCRIM, 0.08],
                          Extrapolation.CLAMP
                      )
                    : 0.35;
            },
            onDeactivate: event => {
                "worklet";
                if (isCommittingSwipe.value) return;

                const springBack = () => {
                    cardAngle.value = withSpring(0, {
                        damping: 20,
                        stiffness: 260,
                        mass: 0.9
                    });
                    underAngle.value = withSpring(0, {
                        damping: 20,
                        stiffness: 260,
                        mass: 0.9
                    });
                    underTranslateX.value = withSpring(0, {
                        damping: 20,
                        stiffness: 260,
                        mass: 0.9
                    });
                    underScale.value = withSpring(UNDER_BASE_SCALE, {
                        damping: 20,
                        stiffness: 260,
                        mass: 0.9
                    });
                    underScrim.value = withTiming(UNDER_BASE_SCRIM, {
                        duration: 180
                    });
                };

                if (
                    playlistTranslateY.value < PLAYLIST_CLOSED_Y - 10 ||
                    translateY.value > 5 ||
                    isSpeedActiveSV.value
                ) {
                    springBack();
                    return;
                }

                const tx = event.translationX;
                const vx = event.velocityX;

                const commitNext =
                    canGoNextSV.value &&
                    !event.canceled &&
                    ((tx < -HORIZONTAL_SWIPE_THRESHOLD && vx <= 120) ||
                        (vx < -HORIZONTAL_SWIPE_VELOCITY && tx < -28));

                const commitPrev =
                    canGoPrevSV.value &&
                    !event.canceled &&
                    ((tx > HORIZONTAL_SWIPE_THRESHOLD && vx >= -120) ||
                        (vx > HORIZONTAL_SWIPE_VELOCITY && tx > 28));

                if (commitNext || commitPrev) {
                    const dir = commitNext ? "next" : "prev";
                    const targetAngle = commitNext ? -90 : 90;
                    const duration = Math.max(
                        170,
                        Math.min(240, 245 - Math.abs(vx) * 0.035)
                    );
                    const easing = Easing.out(Easing.cubic);

                    isCommittingSwipe.value = true;
                    scheduleOnRN(triggerLightHaptic);

                    underAngle.value = withTiming(0, { duration, easing });
                    underTranslateX.value = withTiming(0, { duration, easing });
                    underScale.value = withTiming(1, { duration, easing });
                    underScrim.value = withTiming(0, { duration, easing });

                    cardAngle.value = withTiming(
                        targetAngle,
                        { duration, easing },
                        finished => {
                            "worklet";
                            if (finished) {
                                scheduleOnRN(commitSwipeTrackChange, dir);
                            } else {
                                isCommittingSwipe.value = false;
                            }
                        }
                    );
                } else {
                    springBack();
                }
            }
        }),
        [
            playlistTranslateY,
            translateY,
            isCommittingSwipe,
            isSpeedActiveSV,
            cardSizeSV,
            canGoNextSV,
            canGoPrevSV,
            cardAngle,
            underAngle,
            underTranslateX,
            underScale,
            underScrim,
            triggerLightHaptic,
            commitSwipeTrackChange
        ]
    );

    const horizontalPanGesture = usePanGesture(horizontalPanConfig);
    const rootPanGesture = useCompetingGestures(
        verticalPanGesture,
        horizontalPanGesture
    );

    const handleDoubleTap = useCallback(() => {
        const currentTrack = usePlayer.getState().currentTrack;
        if (!currentTrack?.isFav) {
            toggleFavourite();
        } else {
            try {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            } catch {}
        }
    }, [toggleFavourite]);

    const doubleTapConfig = useMemo(
        () => ({
            numberOfTaps: 2,
            onDeactivate: event => {
                "worklet";
                if (!event.canceled && !isSpeedActiveSV.value) {
                    triggerHeartAnimation();
                    scheduleOnRN(handleDoubleTap);
                }
            }
        }),
        [isSpeedActiveSV, triggerHeartAnimation, handleDoubleTap]
    );

    const doubleTapGesture = useTapGesture(doubleTapConfig);

    const videoLongPressConfig = useMemo(
        () => ({
            minDuration: 500,
            onActivate: event => {
                "worklet";
                const sideWidth = showLyricsSV.value
                    ? LYRICS_SIDE_ZONE_WIDTH
                    : SIDE_ZONE_WIDTH;
                if (
                    isSpeedActiveSV.value ||
                    event.absoluteX <= sideWidth ||
                    event.absoluteX >= vw - sideWidth
                ) {
                    return;
                }
                if (videoUrl) {
                    scheduleOnRN(toggleVideo);
                    scheduleOnRN(triggerHeavyHaptic);
                }
            }
        }),
        [
            showLyricsSV,
            isSpeedActiveSV,
            videoUrl,
            toggleVideo,
            triggerHeavyHaptic
        ]
    );

    const longPressGesture = useLongPressGesture(videoLongPressConfig);

    const artworkGesture = useSimultaneousGestures(
        doubleTapGesture,
        longPressGesture
    );

    const createSideSpeedConfig = useCallback(
        (sideName, sideSign, initialRate) => ({
            activateAfterLongPress: 260,
            minDistance: 9999,
            shouldCancelWhenOutside: false,
            onActivate: () => {
                "worklet";
                if (
                    playlistTranslateY.value < PLAYLIST_CLOSED_Y - 10 ||
                    translateY.value > 5 ||
                    Math.abs(cardAngle.value) > 0.5 ||
                    isCommittingSwipe.value
                ) {
                    return;
                }
                isSpeedActiveSV.value = true;
                speedSideSV.value = sideSign;
                rawSpeedSV.value = initialRate;
                activeSpeedNotchSV.value = initialRate;
                badgePulseSV.value = 1;
                speedEnterSV.value = withSpring(1, {
                    damping: 18,
                    stiffness: 260,
                    mass: 0.7
                });
                scheduleOnRN(startSideSpeed, sideName, initialRate);
            },
            onUpdate: event => {
                "worklet";
                if (!isSpeedActiveSV.value || speedSideSV.value !== sideSign) {
                    return;
                }

                const nextRaw = Math.max(
                    MIN_SPEED,
                    Math.min(
                        MAX_SPEED,
                        rawSpeedSV.value -
                            (event.changeY / SPEED_DRAG_RANGE) *
                                (MAX_SPEED - MIN_SPEED)
                    )
                );
                rawSpeedSV.value = nextRaw;

                const snapped =
                    Math.round(nextRaw / SPEED_STEP) * SPEED_STEP;
                const clampedSnapped = Math.max(
                    MIN_SPEED,
                    Math.min(MAX_SPEED, Math.round(snapped * 100) / 100)
                );

                if (clampedSnapped !== activeSpeedNotchSV.value) {
                    activeSpeedNotchSV.value = clampedSnapped;
                    badgePulseSV.value = withSequence(
                        withSpring(1.12, { damping: 14, stiffness: 360 }),
                        withSpring(1, { damping: 16, stiffness: 260 })
                    );
                    scheduleOnRN(updateSideSpeed, clampedSnapped);
                }
            },
            onFinalize: () => {
                "worklet";
                if (!isSpeedActiveSV.value || speedSideSV.value !== sideSign) {
                    return;
                }
                isSpeedActiveSV.value = false;
                scheduleOnRN(endSideSpeed);
                speedEnterSV.value = withTiming(
                    0,
                    { duration: 170 },
                    finished => {
                        "worklet";
                        if (finished && !isSpeedActiveSV.value) {
                            speedSideSV.value = 0;
                            scheduleOnRN(hideSpeedOverlay);
                        }
                    }
                );
            }
        }),
        [
            playlistTranslateY,
            translateY,
            cardAngle,
            isCommittingSwipe,
            isSpeedActiveSV,
            speedSideSV,
            rawSpeedSV,
            activeSpeedNotchSV,
            badgePulseSV,
            speedEnterSV,
            startSideSpeed,
            updateSideSpeed,
            endSideSpeed,
            hideSpeedOverlay
        ]
    );

    const leftSpeedConfig = useMemo(
        () => createSideSpeedConfig("left", -1, 0.5),
        [createSideSpeedConfig]
    );

    const rightSpeedConfig = useMemo(
        () => createSideSpeedConfig("right", 1, 2.0),
        [createSideSpeedConfig]
    );

    const leftSpeedGesture = usePanGesture(leftSpeedConfig);
    const rightSpeedGesture = usePanGesture(rightSpeedConfig);

    const handleCardLayout = useCallback(
        e => {
            const { width, height } = e.nativeEvent.layout;
            if (width > 0 && height > 0) {
                cardSizeSV.value = { width, height };
            }
        },
        [cardSizeSV]
    );

    // ── Animated styles ──

    // Dismiss slide — applied to the outer stage so both underlay and front
    // card move down together during the vertical dismiss gesture.
    const dismissAnimatedStyle = useAnimatedStyle(() => {
        "worklet";
        return {
            transform: [{ translateY: translateY.value }]
        };
    });

    // Front-card swipe rotation — bottom-corner pivot + opacity fade.
    // Applied ONLY to the front card wrapper so the underlay stays in place.
    const frontCardSwipeStyle = useAnimatedStyle(() => {
        "worklet";
        const deg = cardAngle.value;
        const absDeg = Math.abs(deg);

        if (absDeg < 0.01) {
            return { opacity: 1 };
        }

        const { width: w, height: h } = cardSizeSV.value;
        const px = deg < 0 ? -w / 2 : w / 2;
        const py = h / 2;

        return {
            opacity: interpolate(
                absDeg,
                [0, 56, 89],
                [1, 1, 0],
                Extrapolation.CLAMP
            ),
            transform: [
                { translateX: px },
                { translateY: py },
                { rotateZ: `${deg}deg` },
                { translateX: -px },
                { translateY: -py }
            ]
        };
    });

    // Hide underlay during vertical dismiss so the home screen is revealed
    // cleanly without stacked preview cards sliding along.
    const underlayAnimatedStyle = useAnimatedStyle(() => {
        "worklet";
        const isDismissing =
            translateY.value > 0.5 &&
            Math.abs(cardAngle.value) < 0.1 &&
            !isCommittingSwipe.value;
        return {
            opacity: isDismissing ? 0 : 1
        };
    });

    if (!trackId) return null;

    const topColor =
        colors?.darkVibrant || colors?.dominant || colors?.average || "#111111";

    const lightColor = isDarkColor(colors?.lightVibrant)
        ? makeLightColor(colors?.lightVibrant)
        : colors?.lightVibrant;

    const sameAdjacentTrack =
        Boolean(nextTrack && prevTrack && nextTrackId === prevTrackId);

    return (
        <GestureHandlerRootView style={{ flex: 1 }} unstable_forceActive>
            <View collapsable={false} style={styles.rootStage}>
                <GestureDetector gesture={rootPanGesture}>
                    {/* Outer stage — only handles vertical dismiss translateY.
                        overflow: visible so the rotated front card is not clipped. */}
                    <Animated.View
                        collapsable={false}
                        onLayout={handleCardLayout}
                        style={[styles.cardStage, dismissAnimatedStyle]}
                    >
                        {/* ── Underlay: stacked preview cards ──
                            Stays in place during horizontal swipe so the user
                            sees the next/prev track revealed underneath. */}
                        <Animated.View
                            pointerEvents="none"
                            collapsable={false}
                            style={[styles.underlayContainer, underlayAnimatedStyle]}
                        >
                            <View collapsable={false} style={styles.swipeBacking} />

                            {committedPreview ? (
                                <FullViewCardPreview
                                    slot="committed"
                                    track={committedPreview.track}
                                    colors={committedPreview.colors}
                                    repeatMode={repeatMode}
                                    isPlaying={isPlaying}
                                    isLoadingNext={!committedPreview.track && hasNextPage}
                                    cardAngle={cardAngle}
                                    underAngle={underAngle}
                                    underTranslateX={underTranslateX}
                                    underScale={underScale}
                                    underScrim={underScrim}
                                    cardSizeSV={cardSizeSV}
                                />
                            ) : sameAdjacentTrack ? (
                                <FullViewCardPreview
                                    slot="both"
                                    track={nextTrack}
                                    colors={getTrackColors(nextTrack)}
                                    repeatMode={repeatMode}
                                    isPlaying={isPlaying}
                                    isLoadingNext={false}
                                    cardAngle={cardAngle}
                                    underAngle={underAngle}
                                    underTranslateX={underTranslateX}
                                    underScale={underScale}
                                    underScrim={underScrim}
                                    cardSizeSV={cardSizeSV}
                                />
                            ) : (
                                <>
                                    {canGoNext && (
                                        <FullViewCardPreview
                                            slot="next"
                                            track={nextTrack}
                                            colors={getTrackColors(nextTrack)}
                                            repeatMode={repeatMode}
                                            isPlaying={isPlaying}
                                            isLoadingNext={!nextTrack && hasNextPage}
                                            cardAngle={cardAngle}
                                            underAngle={underAngle}
                                            underTranslateX={underTranslateX}
                                            underScale={underScale}
                                            underScrim={underScrim}
                                            cardSizeSV={cardSizeSV}
                                        />
                                    )}
                                    {canGoPrev && (
                                        <FullViewCardPreview
                                            slot="prev"
                                            track={prevTrack}
                                            colors={getTrackColors(prevTrack)}
                                            repeatMode={repeatMode}
                                            isPlaying={isPlaying}
                                            isLoadingNext={false}
                                            cardAngle={cardAngle}
                                            underAngle={underAngle}
                                            underTranslateX={underTranslateX}
                                            underScale={underScale}
                                            underScrim={underScrim}
                                            cardSizeSV={cardSizeSV}
                                        />
                                    )}
                                </>
                            )}
                        </Animated.View>

                        {/* ── Front card: rotates during horizontal swipe ──
                            Only this wrapper gets the swipe rotation so the
                            underlay is revealed underneath as the user drags. */}
                        <Animated.View
                            collapsable={false}
                            style={[styles.frontCardWrapper, frontCardSwipeStyle]}
                        >
                            <LinearGradient
                                colors={[topColor, "#000000"]}
                                style={styles.gradientFill}
                            >
                                {/* Video background */}
                                <VideoBackground
                                    videoUrl={videoUrl}
                                    showVideo={showVideo}
                                />

                                {/* navbar */}
                                <NavBar />

                                {/* title */}
                                <TrackTitle />

                                <OptionsContainer
                                    key={trackId}
                                    lightVibrant={lightColor}
                                />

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
                                            transitionDuration={
                                                skipCoverTransition ? 0 : 1000
                                            }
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
                                                            : SIDE_ZONE_WIDTH
                                                    }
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
                                                            : SIDE_ZONE_WIDTH
                                                    }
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
                            <PlaylistBottomSheet
                                playlistTranslateY={playlistTranslateY}
                            />
                        </Animated.View>
                    </Animated.View>
                </GestureDetector>
            </View>
        </GestureHandlerRootView>
    );
};

const styles = StyleSheet.create({
    rootStage: {
        flex: 1,
        backgroundColor: "transparent"
    },
    cardStage: {
        flex: 1,
        borderRadius: 26,
        backgroundColor: "black",
        overflow: "visible"
    },
    underlayContainer: {
        ...StyleSheet.absoluteFillObject,
        zIndex: -1,
        borderRadius: 26,
        overflow: "hidden"
    },
    swipeBacking: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: "#000000",
        borderRadius: 26
    },
    frontCardWrapper: {
        flex: 1,
        zIndex: 1,
        borderRadius: 26,
        overflow: "hidden",
        backgroundColor: "black"
    },
    gradientFill: {
        flex: 1,
        borderRadius: 26
    },
    sideSpeedStrip: {
        position: "absolute",
        top: 0,
        bottom: 0,
        zIndex: 15
    },
    sideSpeedStripLeft: {
        left: 0
    },
    sideSpeedStripRight: {
        right: 0
    }
});

export default TrackControllerFullView;
