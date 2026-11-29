import { useEffect } from "react";
import { View, Text, StyleSheet, Dimensions } from "react-native";
import Animated, {
    useAnimatedStyle,
    useSharedValue,
    withRepeat,
    withSequence,
    withTiming,
    interpolate,
    Extrapolation
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@react-native-vector-icons/ionicons/static";

const { height: vh, width: vw } = Dimensions.get("window");

const MIN_SPEED = 0.5;
const MAX_SPEED = 2.0;
const RAIL_TRACK_HEIGHT = 148;
const KNOB_SIZE = 14;
const SPEED_STOPS = [2.0, 1.75, 1.5, 1.25, 1.0, 0.75, 0.5];

const formatSpeed = rate => {
    if (rate == null) return "1.0x";
    if (rate === 1 || rate === 2) return `${rate}.0x`;
    return `${rate}x`;
};

const SpeedControlOverlay = ({
    visible,
    side,
    displaySpeed,
    accentColor,
    speedEnterSV,
    rawSpeedSV,
    speedSideSV,
    badgePulseSV
}) => {
    const chevronShift = useSharedValue(0);

    useEffect(() => {
        if (!visible) {
            chevronShift.value = 0;
            return;
        }
        chevronShift.value = withRepeat(
            withSequence(
                withTiming(1, { duration: 420 }),
                withTiming(0, { duration: 420 })
            ),
            -1,
            false
        );
    }, [visible, chevronShift]);

    const resolvedAccent = accentColor || "#fd47bd";

    const badgeAnimatedStyle = useAnimatedStyle(() => {
        "worklet";
        const enter = speedEnterSV.value;
        return {
            opacity: enter,
            transform: [
                {
                    translateY: interpolate(
                        enter,
                        [0, 1],
                        [-14, 0],
                        Extrapolation.CLAMP
                    )
                },
                {
                    scale:
                        interpolate(
                            enter,
                            [0, 1],
                            [0.82, 1],
                            Extrapolation.CLAMP
                        ) * badgePulseSV.value
                }
            ]
        };
    });

    const railAnimatedStyle = useAnimatedStyle(() => {
        "worklet";
        const enter = speedEnterSV.value;
        const activeSide = speedSideSV.value;
        const offsetDir = activeSide < 0 ? -1 : 1;
        return {
            opacity: enter,
            transform: [
                {
                    translateX: interpolate(
                        enter,
                        [0, 1],
                        [offsetDir * 24, 0],
                        Extrapolation.CLAMP
                    )
                },
                {
                    scale: interpolate(
                        enter,
                        [0, 1],
                        [0.88, 1],
                        Extrapolation.CLAMP
                    )
                }
            ]
        };
    });

    const glowAnimatedStyle = useAnimatedStyle(() => {
        "worklet";
        return {
            opacity: speedEnterSV.value * 0.85
        };
    });

    const fillAnimatedStyle = useAnimatedStyle(() => {
        "worklet";
        const ratio = Math.max(
            0,
            Math.min(1, (rawSpeedSV.value - MIN_SPEED) / (MAX_SPEED - MIN_SPEED))
        );
        return {
            height: ratio * RAIL_TRACK_HEIGHT
        };
    });

    const knobAnimatedStyle = useAnimatedStyle(() => {
        "worklet";
        const ratio = Math.max(
            0,
            Math.min(1, (rawSpeedSV.value - MIN_SPEED) / (MAX_SPEED - MIN_SPEED))
        );
        // bottom=0 corresponds to 0.5x, top=RAIL_TRACK_HEIGHT corresponds to 2.0x
        const yFromTop = (1 - ratio) * RAIL_TRACK_HEIGHT - KNOB_SIZE / 2;
        return {
            transform: [{ translateY: yFromTop }]
        };
    });

    const chevronAnimatedStyle = useAnimatedStyle(() => {
        "worklet";
        const speed = rawSpeedSV.value;
        const dir = speed > 1.05 ? 1 : speed < 0.95 ? -1 : 0;
        return {
            transform: [{ translateX: chevronShift.value * 3 * dir }],
            opacity: 0.7 + chevronShift.value * 0.3
        };
    });

    if (!visible) return null;

    const isLeft = side === "left";
    const isFast = displaySpeed > 1.0;
    const isSlow = displaySpeed < 1.0;

    return (
        <View pointerEvents="none" style={styles.rootOverlay}>
            {/* Soft side edge aura */}
            <Animated.View
                style={[
                    styles.edgeGlow,
                    isLeft ? styles.edgeGlowLeft : styles.edgeGlowRight,
                    glowAnimatedStyle
                ]}
            >
                <LinearGradient
                    colors={
                        isLeft
                            ? [`${resolvedAccent}40`, "transparent"]
                            : ["transparent", `${resolvedAccent}40`]
                    }
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={StyleSheet.absoluteFill}
                />
            </Animated.View>

            {/* Top floating glass speed pill */}
            <Animated.View
                style={[
                    styles.badge,
                    { borderColor: `${resolvedAccent}70` },
                    badgeAnimatedStyle
                ]}
            >
                <Animated.View style={[styles.chevronWrap, chevronAnimatedStyle]}>
                    <Ionicons
                        name={
                            isFast
                                ? "play-forward"
                                : isSlow
                                  ? "play-back"
                                  : "speedometer"
                        }
                        size={15}
                        color={resolvedAccent}
                    />
                </Animated.View>
                <Text style={styles.badgeSpeedText}>
                    {formatSpeed(displaySpeed)}
                </Text>
                <View style={styles.dotSeparator} />
                <Text style={styles.badgeHintText}>Slide</Text>
                <Ionicons
                    name="swap-vertical"
                    size={13}
                    color="rgba(255,255,255,0.65)"
                />
            </Animated.View>

            {/* Side vertical speed capsule rail */}
            <Animated.View
                style={[
                    styles.railWrapper,
                    isLeft ? styles.railLeft : styles.railRight,
                    { borderColor: `${resolvedAccent}45` },
                    railAnimatedStyle
                ]}
            >
                <Text style={styles.railBoundText}>2x</Text>

                <View style={styles.trackArea}>
                    <View style={styles.trackBg} />

                    <Animated.View
                        style={[
                            styles.trackFill,
                            { backgroundColor: resolvedAccent },
                            fillAnimatedStyle
                        ]}
                    />

                    {/* Tick stops */}
                    {SPEED_STOPS.map((stop, idx) => {
                        const topPct = (idx / (SPEED_STOPS.length - 1)) * 100;
                        const isNormal = stop === 1.0;
                        const isActive = Math.abs(displaySpeed - stop) < 0.05;
                        return (
                            <View
                                key={stop}
                                style={[
                                    styles.tick,
                                    isNormal && styles.tickNormal,
                                    isActive && {
                                        backgroundColor: "#ffffff",
                                        transform: [{ scale: 1.25 }]
                                    },
                                    { top: `${topPct}%` }
                                ]}
                            />
                        );
                    })}

                    <Animated.View
                        style={[
                            styles.knob,
                            {
                                borderColor: resolvedAccent,
                                shadowColor: resolvedAccent
                            },
                            knobAnimatedStyle
                        ]}
                    />
                </View>

                <Text style={styles.railBoundText}>0.5x</Text>
            </Animated.View>
        </View>
    );
};

const styles = StyleSheet.create({
    rootOverlay: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 40
    },
    edgeGlow: {
        position: "absolute",
        top: vh * 0.22,
        bottom: vh * 0.28,
        width: vw * 0.26
    },
    edgeGlowLeft: {
        left: 0
    },
    edgeGlowRight: {
        right: 0
    },
    badge: {
        position: "absolute",
        top: vh * 0.145,
        alignSelf: "center",
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: "rgba(12, 12, 18, 0.88)",
        borderWidth: 1,
        borderRadius: 999,
        paddingHorizontal: 15,
        paddingVertical: 8,
        gap: 7,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.45,
        shadowRadius: 14,
        elevation: 14
    },
    chevronWrap: {
        alignItems: "center",
        justifyContent: "center"
    },
    badgeSpeedText: {
        color: "#ffffff",
        fontSize: 15,
        fontWeight: "800",
        letterSpacing: 0.4,
        fontVariant: ["tabular-nums"]
    },
    dotSeparator: {
        width: 3,
        height: 3,
        borderRadius: 1.5,
        backgroundColor: "rgba(255,255,255,0.35)",
        marginHorizontal: 1
    },
    badgeHintText: {
        color: "rgba(255,255,255,0.72)",
        fontSize: 11,
        fontWeight: "600",
        letterSpacing: 0.2
    },
    railWrapper: {
        position: "absolute",
        top: vh * 0.34,
        width: 38,
        paddingVertical: 10,
        borderRadius: 22,
        backgroundColor: "rgba(12, 12, 18, 0.84)",
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.45,
        shadowRadius: 12,
        elevation: 12
    },
    railLeft: {
        left: 12
    },
    railRight: {
        right: 12
    },
    railBoundText: {
        color: "rgba(255,255,255,0.75)",
        fontSize: 10,
        fontWeight: "700",
        fontVariant: ["tabular-nums"]
    },
    trackArea: {
        width: 18,
        height: RAIL_TRACK_HEIGHT,
        alignItems: "center",
        justifyContent: "center",
        position: "relative"
    },
    trackBg: {
        width: 4,
        height: "100%",
        borderRadius: 2,
        backgroundColor: "rgba(255,255,255,0.18)"
    },
    trackFill: {
        position: "absolute",
        bottom: 0,
        width: 4,
        borderRadius: 2
    },
    tick: {
        position: "absolute",
        width: 6,
        height: 2,
        borderRadius: 1,
        backgroundColor: "rgba(255,255,255,0.35)",
        marginTop: -1
    },
    tickNormal: {
        width: 10,
        height: 2,
        backgroundColor: "rgba(255,255,255,0.65)"
    },
    knob: {
        position: "absolute",
        top: 0,
        width: KNOB_SIZE,
        height: KNOB_SIZE,
        borderRadius: KNOB_SIZE / 2,
        backgroundColor: "#ffffff",
        borderWidth: 2.5,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.8,
        shadowRadius: 6,
        elevation: 6
    }
});

export default SpeedControlOverlay;
