import { useEffect, useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import {
    useSharedValue,
    useAnimatedReaction,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { SkiaWaveformScrubber } from "@components/kinetic/SkiaWaveformScrubber";
import { useOptionalTheme } from "@context/ThemeContext";
import { getTrackId } from "@services/trackColorsService.js";
import { usePlayer, useProgress } from "@store/player";
import {
    SLIDER_MARGIN_Y,
    SLIDER_TIME_FONT_SIZE,
    SLIDER_TIME_LINE_HEIGHT,
    SLIDER_TIME_WIDTH,
    SLIDER_WIDTH,
    VIEWPORT_WIDTH,
    formatTrackTime,
} from "./fullViewLayout.js";

const WAVEFORM_WIDTH = Math.min(SLIDER_WIDTH, Math.max(150, VIEWPORT_WIDTH - 134));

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
        durationSV.set(useProgress.getState().duration || 0);
        const unsubscribe = useProgress.subscribe((state) => {
            const nextDuration = state.duration || 0;
            if (durationSV.get() !== nextDuration) {
                durationSV.set(nextDuration);
            }
        });
        return unsubscribe;
    }, [durationSV]);

    useAnimatedReaction(
        () => ({ x: panX.get(), seeking: isSeekingUI.get() }),
        (current, prev) => {
            const wasSeeking = prev ? prev.seeking : false;
            if (current.seeking !== wasSeeking) {
                scheduleOnRN(setIsSeeking, current.seeking);
                if (!current.seeking) {
                    lastFlooredSec.set(-1);
                }
            }
            if (current.seeking) {
                const time = (current.x / WAVEFORM_WIDTH) * durationSV.get();
                const floored = Math.floor(time);
                if (
                    floored !== lastFlooredSec.get() ||
                    current.seeking !== wasSeeking
                ) {
                    lastFlooredSec.set(floored);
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
    const theme = useOptionalTheme();
    const isPlaying = usePlayer((state) => Boolean(state.isPlaying));
    const trackKey = usePlayer(
        (state) => getTrackId(state.currentTrack) || state.currentTrack?.title || "track",
    );

    const panX = useSharedValue(0);
    const isSeekingUI = useSharedValue(false);

    // Subscribe to progress directly from store → shared value without React re-renders.
    useEffect(() => {
        const initialProg = useProgress.getState().progress || 0;
        let lastProgress = initialProg;
        if (!isSeekingUI.get()) {
            panX.set(initialProg * WAVEFORM_WIDTH);
        }
        const unsubscribe = useProgress.subscribe((state) => {
            const prog = state.progress || 0;
            if (prog !== lastProgress) {
                lastProgress = prog;
                if (!isSeekingUI.get()) {
                    panX.set(prog * WAVEFORM_WIDTH);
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

    const accentColor = lightVibrant || theme?.colors.accent || "#FFFFFF";

    return (
        <View style={styles.sliderContainer}>
            <SeekableTimeDisplay panX={panX} isSeekingUI={isSeekingUI} />

            <SkiaWaveformScrubber
                width={WAVEFORM_WIDTH}
                panX={panX}
                isSeekingUI={isSeekingUI}
                trackKey={trackKey}
                isPlaying={isPlaying}
                accentColor={accentColor}
                onSeekComplete={handleSlidingComplete}
            />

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
    timeText: {
        color: "rgba(255, 255, 255, 0.88)",
        width: SLIDER_TIME_WIDTH,
        textAlign: "center",
        fontSize: SLIDER_TIME_FONT_SIZE,
        lineHeight: SLIDER_TIME_LINE_HEIGHT,
        fontWeight: "600",
        fontVariant: ["tabular-nums"],
        includeFontPadding: false,
    },
});

export default SliderContainer;
