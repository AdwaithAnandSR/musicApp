import { useEffect, useRef, useState } from "react";
import { View, StyleSheet, TouchableOpacity, Text } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import AntDesign from "@react-native-vector-icons/ant-design/static";
import * as Haptics from "expo-haptics";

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

const PlayPauseButton = () => {
    const isPlaying = usePlayer((state) => state.isPlaying);

    const handlePlayPause = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        usePlayer.getState().playPause();
    };

    return (
        <TouchableOpacity
            onPress={handlePlayPause}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={isPlaying ? "Pause" : "Play"}
            style={styles.btnContainer}
        >
            <Ionicons
                name={isPlaying ? "pause" : "play"}
                size={
                    isPlaying
                        ? CONTROLS_PAUSE_ICON_SIZE
                        : CONTROLS_PLAY_ICON_SIZE
                }
                color="white"
            />
        </TouchableOpacity>
    );
};

const ControllersContainer = () => {
    const [speedLabel, setSpeedLabel] = useState(null);
    const holdTimerRef = useRef(null);
    const isHoldingRef = useRef(false);

    useEffect(() => {
        return () => {
            if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
            if (isHoldingRef.current) {
                usePlayer.getState().setRate(1.0);
                isHoldingRef.current = false;
            }
        };
    }, []);

    const handlePressIn = (direction) => {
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
                <TouchableOpacity
                    onPressIn={() => handlePressIn("prev")}
                    onPressOut={() => handlePressOut("prev")}
                    activeOpacity={0.7}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel="Previous track"
                    style={styles.btnContainer}
                >
                    <AntDesign
                        name="step-backward"
                        size={CONTROLS_SKIP_ICON_SIZE}
                        color="white"
                    />
                </TouchableOpacity>

                <PlayPauseButton />

                <TouchableOpacity
                    onPressIn={() => handlePressIn("next")}
                    onPressOut={() => handlePressOut("next")}
                    activeOpacity={0.7}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel="Next track"
                    style={styles.btnContainer}
                >
                    <AntDesign
                        name="step-forward"
                        size={CONTROLS_SKIP_ICON_SIZE}
                        color="white"
                    />
                </TouchableOpacity>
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
        height: CONTROLS_HEIGHT,
        marginVertical: CONTROLS_MARGIN_Y,
    },
    badgeContainer: {
        position: "absolute",
        top: -35,
        backgroundColor: "#000000e9",
        borderColor: "#292929e9",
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
    btnContainer: {
        padding: CONTROLS_BTN_PADDING,
        justifyContent: "center",
        alignItems: "center",
        borderRadius: 40,
    },
});

export default ControllersContainer;
