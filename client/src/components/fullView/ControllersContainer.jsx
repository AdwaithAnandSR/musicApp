import { useEffect, useRef, useState } from "react";
import { View, StyleSheet, TouchableOpacity, Text } from "react-native";
import Animated, {
    useAnimatedStyle,
    useSharedValue,
    withRepeat,
    withSpring,
    withTiming,
} from "react-native-reanimated";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import AntDesign from "@react-native-vector-icons/ant-design/static";
import * as Haptics from "expo-haptics";

import { useOptionalTheme } from "@context/ThemeContext";
import { useStatus } from "@store/appState.store.js";
import { usePlayer } from "@store/player";
import {
    CONTROLS_BTN_PADDING,
    CONTROLS_HEIGHT,
    CONTROLS_MARGIN_Y,
    CONTROLS_PAUSE_ICON_SIZE,
    CONTROLS_PLAY_ICON_SIZE,
    CONTROLS_ROW_WIDTH,
    CONTROLS_SKIP_ICON_SIZE,
} from "./fullViewLayout.js";

const AnimatedTouchable = Animated.createAnimatedComponent(TouchableOpacity);

const PlayPauseButton = ({ accentColor }) => {
    const theme = useOptionalTheme();
    const isPlaying = usePlayer((state) => state.isPlaying);
    const springConfig = theme?.springConfig ?? {
        damping: 15,
        stiffness: 110,
        mass: 0.8,
    };
    const accent = accentColor || theme?.colors.accent || "#00E5FF";
    const glowColor = theme?.colors.accentGlow || "rgba(0, 229, 255, 0.25)";
    const reduceMotion = theme?.reduceMotion ?? false;

    const btnScale = useSharedValue(1);
    const pulse = useSharedValue(0);

    useEffect(() => {
        if (isPlaying && !reduceMotion) {
            pulse.set(
                withRepeat(withTiming(1, { duration: 1500 }), -1, true),
            );
        } else {
            pulse.set(withTiming(0, { duration: 220 }));
        }
    }, [isPlaying, pulse, reduceMotion]);

    const btnAnimStyle = useAnimatedStyle(() => ({
        transform: [{ scale: btnScale.get() }],
    }));

    const haloStyle = useAnimatedStyle(() => ({
        opacity: isPlaying ? 0.35 + pulse.get() * 0.45 : 0.14,
        transform: [{ scale: 1 + pulse.get() * 0.16 }],
    }));

    const handlePressIn = () => {
        btnScale.set(
            withSpring(0.88, {
                damping: 14,
                stiffness: 340,
                mass: 0.65,
            }),
        );
    };

    const handlePressOut = () => {
        btnScale.set(
            withSpring(1, {
                damping: springConfig.damping,
                stiffness: Math.max(180, springConfig.stiffness * 1.8),
                mass: springConfig.mass,
            }),
        );
    };

    const handlePlayPause = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        usePlayer.getState().playPause();
    };

    return (
        <View style={styles.playWrapper}>
            <Animated.View
                pointerEvents="none"
                style={[
                    styles.playHalo,
                    { backgroundColor: glowColor, borderColor: accent },
                    haloStyle,
                ]}
            />
            <AnimatedTouchable
                onPress={handlePlayPause}
                onPressIn={handlePressIn}
                onPressOut={handlePressOut}
                activeOpacity={0.9}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                accessibilityRole="button"
                accessibilityLabel={isPlaying ? "Pause" : "Play"}
                style={[
                    styles.playBtn,
                    { borderColor: accent },
                    btnAnimStyle,
                ]}
            >
                <Ionicons
                    name={isPlaying ? "pause" : "play"}
                    size={
                        isPlaying
                            ? CONTROLS_PAUSE_ICON_SIZE
                            : CONTROLS_PLAY_ICON_SIZE
                    }
                    color="white"
                    style={!isPlaying ? styles.playIconNudge : undefined}
                />
            </AnimatedTouchable>
        </View>
    );
};

const ControllersContainer = ({ accentColor = null }) => {
    const theme = useOptionalTheme();
    const [speedLabel, setSpeedLabel] = useState(null);
    const holdTimerRef = useRef(null);
    const isHoldingRef = useRef(false);

    const prevScale = useSharedValue(1);
    const nextScale = useSharedValue(1);

    const springConfig = theme?.springConfig ?? {
        damping: 15,
        stiffness: 110,
        mass: 0.8,
    };

    useEffect(() => {
        return () => {
            if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
            if (isHoldingRef.current) {
                usePlayer.getState().setRate(1.0);
                isHoldingRef.current = false;
            }
        };
    }, []);

    const prevAnimStyle = useAnimatedStyle(() => ({
        transform: [{ scale: prevScale.get() }],
    }));

    const nextAnimStyle = useAnimatedStyle(() => ({
        transform: [{ scale: nextScale.get() }],
    }));

    const handlePressIn = (direction) => {
        const targetSV = direction === "next" ? nextScale : prevScale;
        targetSV.set(withSpring(0.86, { damping: 14, stiffness: 320, mass: 0.7 }));

        isHoldingRef.current = false;
        if (holdTimerRef.current) clearTimeout(holdTimerRef.current);

        holdTimerRef.current = setTimeout(() => {
            isHoldingRef.current = true;
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
            setSpeedLabel(direction === "next" ? "2x" : "0.5x");
            usePlayer.getState().setRate(direction === "next" ? 2.0 : 0.5);
        }, 220);
    };

    const handlePressOut = (direction) => {
        const targetSV = direction === "next" ? nextScale : prevScale;
        targetSV.set(
            withSpring(1, {
                damping: springConfig.damping,
                stiffness: Math.max(190, springConfig.stiffness * 1.8),
                mass: springConfig.mass,
            }),
        );

        if (holdTimerRef.current) {
            clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
        }

        if (isHoldingRef.current) {
            usePlayer.getState().setRate(1.0);
            setSpeedLabel(null);
            isHoldingRef.current = false;
        } else {
            useStatus.getState().resetShowLyrics();
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            if (direction === "next") {
                usePlayer.getState().next();
            } else {
                usePlayer.getState().prev();
            }
        }
    };

    return (
        <View style={styles.outerContainer}>
            {speedLabel && (
                <View style={styles.badgeContainer}>
                    <Text style={styles.speedBadge}>{speedLabel}</Text>
                </View>
            )}
            <View style={styles.controllsContainer}>
                <AnimatedTouchable
                    onPressIn={() => handlePressIn("prev")}
                    onPressOut={() => handlePressOut("prev")}
                    activeOpacity={0.8}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel="Previous track"
                    style={[styles.btnContainer, prevAnimStyle]}
                >
                    <AntDesign
                        name="step-backward"
                        size={CONTROLS_SKIP_ICON_SIZE}
                        color="white"
                    />
                </AnimatedTouchable>

                <PlayPauseButton accentColor={accentColor} />

                <AnimatedTouchable
                    onPressIn={() => handlePressIn("next")}
                    onPressOut={() => handlePressOut("next")}
                    activeOpacity={0.8}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel="Next track"
                    style={[styles.btnContainer, nextAnimStyle]}
                >
                    <AntDesign
                        name="step-forward"
                        size={CONTROLS_SKIP_ICON_SIZE}
                        color="white"
                    />
                </AnimatedTouchable>
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    outerContainer: {
        width: "100%",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        height: CONTROLS_HEIGHT + 8,
        marginVertical: CONTROLS_MARGIN_Y,
    },
    badgeContainer: {
        position: "absolute",
        top: -35,
        backgroundColor: "rgba(10, 14, 22, 0.88)",
        borderColor: "rgba(255, 255, 255, 0.22)",
        borderWidth: 1,
        paddingHorizontal: 25,
        paddingVertical: 4,
        borderRadius: 12,
        zIndex: 99,
    },
    speedBadge: {
        color: "white",
        fontWeight: "bold",
        fontSize: 13,
        letterSpacing: 0.5,
    },
    controllsContainer: {
        width: CONTROLS_ROW_WIDTH,
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        alignSelf: "center",
    },
    playWrapper: {
        alignItems: "center",
        justifyContent: "center",
        width: 68,
        height: 68,
    },
    playHalo: {
        position: "absolute",
        width: 64,
        height: 64,
        borderRadius: 32,
        borderWidth: 1,
    },
    playBtn: {
        width: 62,
        height: 62,
        borderRadius: 31,
        backgroundColor: "rgba(255, 255, 255, 0.14)",
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    playIconNudge: {
        marginLeft: 3,
    },
    btnContainer: {
        padding: CONTROLS_BTN_PADDING,
        justifyContent: "center",
        alignItems: "center",
        borderRadius: 40,
    },
});

export default ControllersContainer;
