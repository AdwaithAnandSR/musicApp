import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import * as Haptics from "expo-haptics";
import Animated, {
    useSharedValue,
    withSequence,
    withSpring,
    withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import SpeedControlOverlay from "@components/fullView/SpeedControlOverlay.jsx";
import {
    ARTWORK_MARGIN_Y,
    ARTWORK_SIZE,
    OPTIONS_CONTAINER_HEIGHT,
    TITLE_WRAPPER_HEIGHT,
    VIEWPORT_HEIGHT as vh,
    VIEWPORT_WIDTH as vw,
} from "@components/fullView/fullViewLayout.js";
import { usePlayer } from "@store/player";

const PLAYLIST_CLOSED_Y = vh * 0.7;
const MIN_SPEED = 0.5;
const MAX_SPEED = 2.0;
const SPEED_STEP = 0.25;
const SPEED_DRAG_RANGE = 210;
const SIDE_ZONE_WIDTH = vw * 0.22;
const LYRICS_SIDE_ZONE_WIDTH = vw * 0.075;
const ARTWORK_STRIP_TOP =
    vh * 0.1 + TITLE_WRAPPER_HEIGHT + OPTIONS_CONTAINER_HEIGHT;
const ARTWORK_STRIP_HEIGHT = ARTWORK_SIZE + ARTWORK_MARGIN_Y * 2;

const SideSpeedZone = ({
    isSpeedActiveSV,
    playlistTranslateY,
    translateY,
    cardAngle,
    isCommittingSwipe,
    accentColor,
    showLyrics,
}) => {
    const [speedOverlayVisible, setSpeedOverlayVisible] = useState(false);
    const [speedSide, setSpeedSide] = useState(null);
    const [displaySpeed, setDisplaySpeed] = useState(1.0);

    const speedEnterSV = useSharedValue(0);
    const speedSideSV = useSharedValue(0);
    const rawSpeedSV = useSharedValue(1.0);
    const activeSpeedNotchSV = useSharedValue(1.0);
    const badgePulseSV = useSharedValue(1);

    const isSpeedHoldingRef = useRef(false);

    useEffect(() => {
        return () => {
            if (isSpeedHoldingRef.current) {
                usePlayer.getState().setRate(1.0);
                isSpeedHoldingRef.current = false;
            }
        };
    }, []);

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
                        (event.changeY / SPEED_DRAG_RANGE) *
                            (MAX_SPEED - MIN_SPEED),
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

    const stripWidth = showLyrics ? LYRICS_SIDE_ZONE_WIDTH : SIDE_ZONE_WIDTH;

    return (
        <View pointerEvents="box-none" style={styles.root}>
            <GestureDetector gesture={leftSpeedGesture}>
                <Animated.View
                    collapsable={false}
                    style={[
                        styles.sideSpeedStrip,
                        styles.sideSpeedStripLeft,
                        { width: stripWidth },
                    ]}
                />
            </GestureDetector>

            <GestureDetector gesture={rightSpeedGesture}>
                <Animated.View
                    collapsable={false}
                    style={[
                        styles.sideSpeedStrip,
                        styles.sideSpeedStripRight,
                        { width: stripWidth },
                    ]}
                />
            </GestureDetector>

            <SpeedControlOverlay
                visible={speedOverlayVisible}
                side={speedSide}
                displaySpeed={displaySpeed}
                accentColor={accentColor}
                speedEnterSV={speedEnterSV}
                rawSpeedSV={rawSpeedSV}
                speedSideSV={speedSideSV}
                badgePulseSV={badgePulseSV}
            />
        </View>
    );
};

const styles = StyleSheet.create({
    root: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 40,
    },
    sideSpeedStrip: {
        position: "absolute",
        top: ARTWORK_STRIP_TOP,
        height: ARTWORK_STRIP_HEIGHT,
        zIndex: 15,
    },
    sideSpeedStripLeft: {
        left: 0,
    },
    sideSpeedStripRight: {
        right: 0,
    },
});

export default SideSpeedZone;
