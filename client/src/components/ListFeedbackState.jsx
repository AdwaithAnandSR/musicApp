import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";

const ListFeedbackState = ({
    icon = "musical-notes-outline",
    title,
    subtitle,
    isError = false,
    onRetry,
}) => {
    const resolvedIcon = isError ? "alert-circle-outline" : icon;

    return (
        <View style={styles.wrap}>
            <View
                style={[styles.iconCircle, isError && styles.iconCircleError]}
            >
                <Ionicons
                    name={resolvedIcon}
                    size={28}
                    color={isError ? "#ff6b6b" : "#94a3b8"}
                />
            </View>
            <Text style={[styles.title, isError && styles.titleError]}>
                {title}
            </Text>
            {Boolean(subtitle) && (
                <Text style={styles.subtitle}>{subtitle}</Text>
            )}
            {typeof onRetry === "function" && (
                <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={onRetry}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading"
                    style={styles.retryBtn}
                >
                    <Ionicons name="refresh" size={14} color="#000000" />
                    <Text style={styles.retryText}>Retry</Text>
                </TouchableOpacity>
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    wrap: {
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 28,
        paddingVertical: 28,
    },
    iconCircle: {
        width: 56,
        height: 56,
        borderRadius: 28,
        backgroundColor: "rgba(255,255,255,0.06)",
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.12)",
        alignItems: "center",
        justifyContent: "center",
        marginBottom: 12,
    },
    iconCircleError: {
        backgroundColor: "rgba(255,107,107,0.12)",
        borderColor: "rgba(255,107,107,0.3)",
    },
    title: {
        color: "#ffffff",
        fontSize: 16,
        fontWeight: "700",
        textAlign: "center",
    },
    titleError: {
        color: "#fca5a5",
    },
    subtitle: {
        color: "#8e8e93",
        fontSize: 13,
        textAlign: "center",
        marginTop: 6,
        lineHeight: 19,
    },
    retryBtn: {
        marginTop: 14,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 16,
        paddingVertical: 9,
        borderRadius: 18,
        backgroundColor: "#22f97e",
    },
    retryText: {
        color: "#000000",
        fontSize: 13,
        fontWeight: "700",
    },
});

export default ListFeedbackState;
