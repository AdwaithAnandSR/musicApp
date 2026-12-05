import { useEffect, useRef } from "react";
import {
    useCompetingGestures,
    useLongPressGesture,
    usePanGesture,
    useSimultaneousGestures,
    useTapGesture,
} from "react-native-gesture-handler";
import * as Haptics from "expo-haptics";
import {
    Easing,
    useSharedValue,
    withDelay,
    withSequence,
    withSpring,
    withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { MAX_DRAG_ANGLE } from "@components/fullView/cardSwipeMotion.js";
import {
    VIEWPORT_HEIGHT as vh,
    VIEWPORT_WIDTH as vw,
} from "@components/fullView/fullViewLayout.js";
import handleToggleFavourite from "@controllers/playlists/handleToggleFavourite.js";
import { getTrackId } from "@services/trackColorsService.js";
import { usePlayer } from "@store/player";
import { getAdjacentTracks } from "@utils/playlistUtils.js";
import { updateCurrentTrackFavourite } from "../../player/favouriteState.js";

const PLAYLIST_CLOSED_Y = vh * 0.7;
const SWIPE_THRESHOLD = vh * 0.15;
const PLAYLIST_MID = vh * 0.35;
const HORIZONTAL_SWIPE_THRESHOLD = vw * 0.24;
const HORIZONTAL_SWIPE_VELOCITY = 520;
const MAX_RUBBER_BAND_ANGLE = 10;
const SIDE_ZONE_WIDTH = vw * 0.22;
const LYRICS_SIDE_ZONE_WIDTH = vw * 0.075;

function springBackHorizontal(cardAngle) {
    "worklet";
    cardAngle.set(withSpring(0, { damping: 20, stiffness: 260, mass: 0.9 }));
}

export const useFullViewGestures = ({
    trackId,
    videoUrl,
    showLyrics,
    translateY,
    playlistTranslateY,
    cardSizeSV,
    cardAngle,
    isCommittingSwipe,
    isSpeedActiveSV,
    heartScale,
    heartOpacity,
    onToggleVideo,
    onGoBack,
    commitPreviewRef,
    resetPreviewRef,
    setSkipCoverTransition,
}) => {
    const canGoNext = usePlayer((state) => getAdjacentTracks(state).canGoNext);
    const canGoPrev = usePlayer((state) => getAdjacentTracks(state).canGoPrev);

    const context = useSharedValue({
        y: PLAYLIST_CLOSED_Y,
        startY: 0,
        target: null,
        initialized: false,
    });
    const canGoNextSV = useSharedValue(canGoNext);
    const canGoPrevSV = useSharedValue(canGoPrev);
    const showLyricsSV = useSharedValue(showLyrics);

    const pendingSwipeActiveRef = useRef(false);
    const pendingTargetIdRef = useRef(null);
    const swipeFallbackTimerRef = useRef(null);

    useEffect(() => {
        canGoNextSV.set(canGoNext);
        canGoPrevSV.set(canGoPrev);
    }, [canGoNext, canGoPrev, canGoNextSV, canGoPrevSV]);

    useEffect(() => {
        showLyricsSV.set(showLyrics);
    }, [showLyrics, showLyricsSV]);

    const resetSwipeVisuals = () => {
        if (swipeFallbackTimerRef.current) {
            clearTimeout(swipeFallbackTimerRef.current);
            swipeFallbackTimerRef.current = null;
        }
        pendingSwipeActiveRef.current = false;
        pendingTargetIdRef.current = null;
        cardAngle.set(0);
        isCommittingSwipe.set(false);
        resetPreviewRef.current?.();
        requestAnimationFrame(() => {
            setSkipCoverTransition(false);
        });
    };

    useEffect(() => {
        return () => {
            if (swipeFallbackTimerRef.current) {
                clearTimeout(swipeFallbackTimerRef.current);
            }
        };
    }, []);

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
        const { nextTrack, prevTrack } = getAdjacentTracks(usePlayer.getState());
        const targetTrack = dir === "next" ? nextTrack : prevTrack;
        const targetId = getTrackId(targetTrack) || null;

        commitPreviewRef.current?.(dir);
        pendingSwipeActiveRef.current = true;
        pendingTargetIdRef.current = targetId;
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
        triggerLightHaptic();

        const isFav = currentTrack.isFav || false;
        const currentTrackId = getTrackId(currentTrack);
        updateCurrentTrackFavourite(usePlayer.setState, currentTrackId, true);

        const newFavState = await handleToggleFavourite(currentTrackId);
        if (newFavState === null) {
            updateCurrentTrackFavourite(
                usePlayer.setState,
                currentTrackId,
                isFav,
            );
        }
    };

    const handleDoubleTap = () => {
        const currentTrack = usePlayer.getState().currentTrack;
        if (!currentTrack?.isFav) {
            toggleFavourite();
        } else {
            triggerLightHaptic();
        }
    };

    const verticalPanGesture = usePanGesture({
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
                if (
                    event.velocityY > 500 ||
                    event.translationY > SWIPE_THRESHOLD
                ) {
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
            } else if (
                !event.canceled &&
                ((event.translationY > SWIPE_THRESHOLD &&
                    event.velocityY >= 0) ||
                    (event.velocityY > 500 && event.translationY > 30))
            ) {
                translateY.set(
                    withTiming(vh, { duration: 200 }, (finished) => {
                        "worklet";
                        if (finished) {
                            scheduleOnRN(onGoBack);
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
        },
    });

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
            const rawDeg = (tx / (h * 0.52)) * 57.2958;
            const hasTarget =
                tx < 0
                    ? canGoNextSV.get()
                    : tx > 0
                      ? canGoPrevSV.get()
                      : false;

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

    const doubleTapGesture = useTapGesture({
        numberOfTaps: 2,
        onDeactivate: (event) => {
            "worklet";
            if (!event.canceled && !isSpeedActiveSV.get()) {
                triggerHeartAnimation();
                scheduleOnRN(handleDoubleTap);
            }
        },
    });

    const longPressGesture = useLongPressGesture({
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
                scheduleOnRN(onToggleVideo);
                scheduleOnRN(triggerHeavyHaptic);
            }
        },
    });

    const artworkGesture = useSimultaneousGestures(
        doubleTapGesture,
        longPressGesture,
    );

    return { rootPanGesture, artworkGesture };
};
