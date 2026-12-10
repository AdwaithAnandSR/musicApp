import React, { useState, useEffect } from "react";
import { Text, StyleSheet } from "react-native";
import Animated, {
    useSharedValue,
    useAnimatedStyle,
    withTiming
} from "react-native-reanimated";

let showToast;

const COLOR_MAP = {
    success: "#22c55e",
    green: "#22c55e",
    error: "#ef4444",
    red: "#ef4444",
    pending: "#eab308",
    yellow: "#eab308",
    info: "#e2e8f0"
};

export const formatToastContent = (message, type = "") => {
    let displayMessage =
        typeof message === "string" ? message : String(message || "");
    let colorOverride = null;

    if (displayMessage.includes("=>")) {
        const parts = displayMessage.split("=>");
        colorOverride = parts[0]?.trim();
        displayMessage = parts.slice(1).join("=>") || parts[0];
    }

    const finalColor =
        COLOR_MAP[colorOverride] || COLOR_MAP[type] || "#ffffff";

    const cleanDisplay = displayMessage.split("+").join(" ").trim();
    const words = cleanDisplay ? cleanDisplay.split(/\s+/) : [];
    const useTwoColumnSplit =
        words.length === 2 &&
        !cleanDisplay.includes(":") &&
        !cleanDisplay.endsWith("...") &&
        words[1].length <= 16;

    return {
        finalColor,
        cleanDisplay,
        useTwoColumnSplit,
        left: useTwoColumnSplit ? words[0] : cleanDisplay,
        right: useTwoColumnSplit ? words[1].split("-").join(" ") : ""
    };
};

const ToastManager = () => {
    const [message, setMessage] = useState("");
    const [type, setType] = useState("");
    const [visible, setVisible] = useState(false);
    const [_key, setKey] = useState(0);

    const translateY = useSharedValue(-120);
    const hideTimerRef = React.useRef(null);

    useEffect(() => {
        showToast = (text, toastType = "") => {
            setMessage(text);
            setType(toastType);
            setVisible(true);
            setKey(k => k + 1);
        };
        return () => {
            showToast = null;
        };
    }, []);

    useEffect(() => {
        if (!visible) return;

        translateY.value = withTiming(0, { duration: 280 });

        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);

        const timer = setTimeout(() => {
            translateY.value = withTiming(-120, { duration: 240 });

            hideTimerRef.current = setTimeout(() => {
                setVisible(false);
            }, 240);
        }, 2200);

        return () => {
            clearTimeout(timer);
            if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        };
    }, [visible, _key, translateY]);

    const animatedStyle = useAnimatedStyle(() => ({
        transform: [{ translateY: translateY.value }]
    }));

    if (!visible) return null;

    const { finalColor, cleanDisplay, useTwoColumnSplit, left, right } =
        formatToastContent(message, type);

    return (
        <Animated.View
            pointerEvents="none"
            style={[styles.container, animatedStyle]}
        >
            {useTwoColumnSplit ? (
                <>
                    <Text
                        numberOfLines={1}
                        style={[
                            styles.text,
                            { color: finalColor, textAlign: "left" }
                        ]}
                    >
                        {left}
                    </Text>
                    <Text
                        numberOfLines={1}
                        style={[
                            styles.text,
                            { color: finalColor, textAlign: "right" }
                        ]}
                    >
                        {right}
                    </Text>
                </>
            ) : (
                <Text
                    numberOfLines={2}
                    ellipsizeMode="tail"
                    style={[
                        styles.text,
                        styles.singleText,
                        { color: finalColor }
                    ]}
                >
                    {cleanDisplay}
                </Text>
            )}
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    container: {
        position: "absolute",
        top: 12,
        left: 16,
        right: 16,
        zIndex: 99999,
        backgroundColor: "rgba(18, 18, 22, 0.96)",
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.12)",
        paddingVertical: 12,
        paddingHorizontal: 18,
        borderRadius: 16,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.45,
        shadowRadius: 12,
        elevation: 12
    },
    text: {
        fontSize: 15,
        fontWeight: "700",
        flex: 1
    },
    singleText: {
        textAlign: "center",
        lineHeight: 20
    }
});

ToastManager.show = (text, type) => {
    if (showToast) {
        showToast(text, type);
    }
};

export default ToastManager;
