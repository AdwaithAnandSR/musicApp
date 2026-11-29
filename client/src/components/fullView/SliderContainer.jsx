import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { View, Text, StyleSheet, Dimensions } from "react-native";
import Animated, {
    useSharedValue,
    useAnimatedStyle,
    useAnimatedReaction,
    withSpring
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";

import { usePlayer, useProgress } from "@store/player";

const { height: vh, width: vw } = Dimensions.get("window");

const SLIDER_WIDTH = vw * 0.65;

const clampX = (x) => {
    "worklet";
    return Math.max(0, Math.min(SLIDER_WIDTH, x));
};

const formatTime = (ms) => {
    if (!ms || ms < 0) return "00:00";
    const minutes = Math.floor(ms / 60);
    const seconds = Math.floor(ms - minutes * 60);
    return (
        (minutes < 10 ? `0${minutes}` : minutes) +
        ":" +
        (seconds < 10 ? `0${seconds}` : seconds)
    );
};

// Isolated leaf component: only this tiny Text re-renders on position changes,
// NOT the entire SliderContainer with its gesture handler and animated styles.
const CurrentTimeDisplay = () => {
    const currentTime = useProgress(state => state.position);
    return <Text style={styles.timeText}>{formatTime(currentTime)}</Text>;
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
        transform: [{ translateX: panX.value - 7.5 }, { scale: thumbScale.value }]
    }));

    return (
        <View style={styles.sliderContainer}>
            {isSeeking ? (
                <Text style={styles.timeText}>{formatTime(seekTime)}</Text>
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
                {formatTime(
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
        marginVertical: vh * 0.04
    },
    sliderHitSlop: {
        width: SLIDER_WIDTH,
        height: 40,
        justifyContent: "center",
        marginHorizontal: 15
    },
    sliderBackgroundTrack: {
        width: "100%",
        height: 4,
        backgroundColor: "#a6a5a5",
        borderRadius: 2,
        position: "absolute"
    },
    sliderFilledTrack: {
        position: "absolute",
        height: 4,
        borderRadius: 2
    },
    thumb: {
        width: 15,
        height: 15,
        borderRadius: 7.5,
        position: "absolute",
        left: 0
    },
    timeText: {
        color: "white",
        width: 45,
        textAlign: "center",
        fontSize: 12
    }
});

export default SliderContainer;
