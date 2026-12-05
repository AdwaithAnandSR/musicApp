import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { View, Text, StyleSheet } from "react-native";
import Animated, {
    useSharedValue,
    useAnimatedStyle,
    useAnimatedReaction,
    withSpring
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
    formatTrackTime
} from "./fullViewLayout.js";

const clampX = (x) => {
    "worklet";
    return Math.max(0, Math.min(SLIDER_WIDTH, x));
};

// Isolated leaf component: only this tiny Text re-renders on position changes,
// NOT the entire SliderContainer with its gesture handler and animated styles.
const CurrentTimeDisplay = () => {
    const currentTime = useProgress(state => state.position);
    return <Text style={styles.timeText}>{formatTrackTime(currentTime)}</Text>;
};

const SliderContainer = ({ lightVibrant, defaultDuration }) => {
    const [isSeeking, setIsSeeking] = useState(false);
    const [seekTime, setSeekTime] = useState(0);
    const duration = useProgress(state => state.duration);
    const seekTo = usePlayer(state => state.seekTo);

    const thumbScale = useSharedValue(1);
    const panX = useSharedValue(0);
    const isSeekingUI = useSharedValue(false);

    // Subscribe to progress directly from store → shared value.
    // This bypasses React's render cycle entirely: no component re-render,
    // just a direct shared value update that the UI thread picks up.
    useEffect(() => {
        let lastProgress = -1;
        const unsubscribe = useProgress.subscribe((state) => {
            const prog = state.progress || 0;
            if (prog !== lastProgress) {
                lastProgress = prog;
                if (!isSeekingUI.value) {
                    panX.value = prog * SLIDER_WIDTH;
                }
            }
        });
        return unsubscribe;
    }, []);

    const durationSV = useSharedValue(duration || 0);
    const durationRef = useRef(duration || 0);
    const lastFlooredSec = useSharedValue(-1);

    useEffect(() => {
        durationSV.value = duration || 0;
        durationRef.current = duration || 0;
    }, [duration, durationSV]);

    // Derive seek time from panX changes on the UI thread, bridge once
    useAnimatedReaction(
        () => ({ x: panX.value, seeking: isSeekingUI.value }),
        (current) => {
            if (current.seeking) {
                const time = (current.x / SLIDER_WIDTH) * durationSV.value;
                const floored = Math.floor(time);
                if (floored !== lastFlooredSec.value) {
                    lastFlooredSec.value = floored;
                    scheduleOnRN(setSeekTime, time);
                }
            }
        }
    );

    const handleSlidingComplete = useCallback((ratio) => {
        const currentDuration = durationRef.current;
        if (currentDuration) {
            seekTo(ratio * currentDuration);
        }
        setIsSeeking(false);
    }, [seekTo]);

    const onSeekStart = useCallback(() => {
        setIsSeeking(true);
    }, []);

    const panConfig = useMemo(() => ({
        onBegin: (e) => {
            "worklet";
            isSeekingUI.value = true;
            thumbScale.value = withSpring(1.5, { damping: 15, stiffness: 300 });
            panX.value = clampX(e.x);
            scheduleOnRN(onSeekStart);
        },
        onUpdate: (e) => {
            "worklet";
            panX.value = clampX(e.x);
        },
        onFinalize: () => {
            "worklet";
            isSeekingUI.value = false;
            thumbScale.value = withSpring(1, { damping: 15, stiffness: 300 });
            scheduleOnRN(handleSlidingComplete, panX.value / SLIDER_WIDTH);
        },
    }), [isSeekingUI, thumbScale, panX, onSeekStart, handleSlidingComplete]);

    const panGesture = usePanGesture(panConfig);

    const accentColor = lightVibrant || "#FFFFFF";

    const trackStyle = useAnimatedStyle(() => ({
        width: panX.value
    }));

    const thumbStyle = useAnimatedStyle(() => ({
        transform: [
            { translateX: panX.value - SLIDER_THUMB_SIZE / 2 },
            { scale: thumbScale.value }
        ]
    }));

    return (
        <View style={styles.sliderContainer}>
            {isSeeking ? (
                <Text style={styles.timeText}>{formatTrackTime(seekTime)}</Text>
            ) : (
                <CurrentTimeDisplay />
            )}
            
            <GestureDetector gesture={panGesture}>
                <View style={styles.sliderHitSlop} collapsable={false}>
                    <View style={styles.sliderBackgroundTrack} />
                    <Animated.View style={[styles.sliderFilledTrack, { backgroundColor: accentColor }, trackStyle]} />
                    <Animated.View style={[styles.thumb, { backgroundColor: accentColor }, thumbStyle]} />
                </View>
            </GestureDetector>

            <Text style={styles.timeText}>
                {formatTrackTime(
                    duration ? duration : defaultDuration ? defaultDuration : -1
                )}
            </Text>
        </View>
    );
};

const styles = StyleSheet.create({
    sliderContainer: {
        width: "100%",
        flexDirection: "row",
        justifyContent: "center",
        alignItems: "center",
        marginVertical: SLIDER_MARGIN_Y
    },
    sliderHitSlop: {
        width: SLIDER_WIDTH,
        height: SLIDER_HIT_HEIGHT,
        justifyContent: "center",
        marginHorizontal: 15
    },
    sliderBackgroundTrack: {
        width: "100%",
        height: SLIDER_TRACK_HEIGHT,
        backgroundColor: "#a6a5a5",
        borderRadius: SLIDER_TRACK_HEIGHT / 2,
        position: "absolute"
    },
    sliderFilledTrack: {
        position: "absolute",
        height: SLIDER_TRACK_HEIGHT,
        borderRadius: SLIDER_TRACK_HEIGHT / 2
    },
    thumb: {
        width: SLIDER_THUMB_SIZE,
        height: SLIDER_THUMB_SIZE,
        borderRadius: SLIDER_THUMB_SIZE / 2,
        position: "absolute",
        left: 0
    },
    timeText: {
        color: "white",
        width: SLIDER_TIME_WIDTH,
        textAlign: "center",
        fontSize: SLIDER_TIME_FONT_SIZE,
        lineHeight: SLIDER_TIME_LINE_HEIGHT,
        includeFontPadding: false
    }
});

export default SliderContainer;
