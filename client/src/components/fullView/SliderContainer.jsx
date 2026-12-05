import { useEffect, useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import Animated, {
    useSharedValue,
    useAnimatedStyle,
    useAnimatedReaction,
    withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";

import { usePlayer, useProgress } from "@store/player";
import {
    SLIDER_HIT_HEIGHT,
    SLIDER_MARGIN_Y,
    SLIDER_THUMB_SIZE,
    SLIDER_TIME_FONT_SIZE,
    SLIDER_TIME_LINE_HEIGHT,
    SLIDER_TIME_WIDTH,
    SLIDER_TRACK_HEIGHT,
    SLIDER_WIDTH,
    formatTrackTime,
} from "./fullViewLayout.js";

const clampX = (x) => {
    "worklet";
    return Math.max(0, Math.min(SLIDER_WIDTH, x));
};

// Isolated leaf component: only this tiny Text re-renders on position changes.
const CurrentTimeDisplay = () => {
    const currentTime = useProgress((state) => state.position);
    return <Text style={styles.timeText}>{formatTrackTime(currentTime)}</Text>;
};

const SeekableTimeDisplay = ({ panX, isSeekingUI }) => {
    const [isSeeking, setIsSeeking] = useState(false);
    const [seekTime, setSeekTime] = useState(0);
    const durationSV = useSharedValue(0);
    const lastFlooredSec = useSharedValue(-1);

    useEffect(() => {
        durationSV.value = useProgress.getState().duration || 0;
        const unsubscribe = useProgress.subscribe((state) => {
            const nextDuration = state.duration || 0;
            if (durationSV.value !== nextDuration) {
                durationSV.value = nextDuration;
            }
        });
        return unsubscribe;
    }, [durationSV]);

    useAnimatedReaction(
        () => ({ x: panX.value, seeking: isSeekingUI.value }),
        (current, prev) => {
            const wasSeeking = prev ? prev.seeking : false;
            if (current.seeking !== wasSeeking) {
                scheduleOnRN(setIsSeeking, current.seeking);
                if (!current.seeking) {
                    lastFlooredSec.value = -1;
                }
            }
            if (current.seeking) {
                const time = (current.x / SLIDER_WIDTH) * durationSV.value;
                const floored = Math.floor(time);
                if (
                    floored !== lastFlooredSec.value ||
                    current.seeking !== wasSeeking
                ) {
                    lastFlooredSec.value = floored;
                    scheduleOnRN(setSeekTime, time);
                }
            }
        },
    );

    if (isSeeking) {
        return <Text style={styles.timeText}>{formatTrackTime(seekTime)}</Text>;
    }
    return <CurrentTimeDisplay />;
};

const DurationDisplay = ({ defaultDuration }) => {
    const duration = useProgress((state) => state.duration);
    return (
        <Text style={styles.timeText}>
            {formatTrackTime(
                duration ? duration : defaultDuration ? defaultDuration : -1,
            )}
        </Text>
    );
};

const SliderContainer = ({ lightVibrant, defaultDuration }) => {
    const thumbScale = useSharedValue(1);
    const panX = useSharedValue(0);
    const isSeekingUI = useSharedValue(false);

    // Subscribe to progress directly from store → shared value without React re-renders.
    useEffect(() => {
        const initialProg = useProgress.getState().progress || 0;
        let lastProgress = initialProg;
        if (!isSeekingUI.get()) {
            panX.set(initialProg * SLIDER_WIDTH);
        }
        const unsubscribe = useProgress.subscribe((state) => {
            const prog = state.progress || 0;
            if (prog !== lastProgress) {
                lastProgress = prog;
                if (!isSeekingUI.get()) {
                    panX.set(prog * SLIDER_WIDTH);
                }
            }
        });
        return unsubscribe;
    }, [isSeekingUI, panX]);

    const handleSlidingComplete = (ratio) => {
        const currentDuration = useProgress.getState().duration;
        if (currentDuration) {
            usePlayer.getState().seekTo(ratio * currentDuration);
        }
    };

    const panGesture = usePanGesture({
        onBegin: (e) => {
            "worklet";
            isSeekingUI.set(true);
            thumbScale.set(withSpring(1.5, { damping: 15, stiffness: 300 }));
            panX.set(clampX(e.x));
        },
        onUpdate: (e) => {
            "worklet";
            panX.set(clampX(e.x));
        },
        onFinalize: () => {
            "worklet";
            isSeekingUI.set(false);
            thumbScale.set(withSpring(1, { damping: 15, stiffness: 300 }));
            scheduleOnRN(handleSlidingComplete, panX.get() / SLIDER_WIDTH);
        },
    });

    const accentColor = lightVibrant || "#FFFFFF";

    const trackStyle = useAnimatedStyle(() => ({
        width: panX.get(),
    }));

    const thumbStyle = useAnimatedStyle(() => ({
        transform: [
            { translateX: panX.get() - SLIDER_THUMB_SIZE / 2 },
            { scale: thumbScale.get() },
        ],
    }));

    return (
        <View style={styles.sliderContainer}>
            <SeekableTimeDisplay panX={panX} isSeekingUI={isSeekingUI} />

            <GestureDetector gesture={panGesture}>
                <View style={styles.sliderHitSlop} collapsable={false}>
                    <View style={styles.sliderBackgroundTrack} />
                    <Animated.View
                        style={[
                            styles.sliderFilledTrack,
                            { backgroundColor: accentColor },
                            trackStyle,
                        ]}
                    />
                    <Animated.View
                        style={[
                            styles.thumb,
                            { backgroundColor: accentColor },
                            thumbStyle,
                        ]}
                    />
                </View>
            </GestureDetector>

            <DurationDisplay defaultDuration={defaultDuration} />
        </View>
    );
};

const styles = StyleSheet.create({
    sliderContainer: {
        width: "100%",
        flexDirection: "row",
        justifyContent: "center",
        alignItems: "center",
        marginVertical: SLIDER_MARGIN_Y,
    },
    sliderHitSlop: {
        width: SLIDER_WIDTH,
        height: SLIDER_HIT_HEIGHT,
        justifyContent: "center",
        marginHorizontal: 15,
    },
    sliderBackgroundTrack: {
        width: "100%",
        height: SLIDER_TRACK_HEIGHT,
        backgroundColor: "#a6a5a5",
        borderRadius: SLIDER_TRACK_HEIGHT / 2,
        position: "absolute",
    },
    sliderFilledTrack: {
        position: "absolute",
        height: SLIDER_TRACK_HEIGHT,
        borderRadius: SLIDER_TRACK_HEIGHT / 2,
    },
    thumb: {
        width: SLIDER_THUMB_SIZE,
        height: SLIDER_THUMB_SIZE,
        borderRadius: SLIDER_THUMB_SIZE / 2,
        position: "absolute",
        left: 0,
    },
    timeText: {
        color: "white",
        width: SLIDER_TIME_WIDTH,
        textAlign: "center",
        fontSize: SLIDER_TIME_FONT_SIZE,
        lineHeight: SLIDER_TIME_LINE_HEIGHT,
        includeFontPadding: false,
    },
});

export default SliderContainer;
