import {
    ActivityIndicator,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";

const PINK = "#f9c1e9";

const UserRowCard = ({ item, isBusy, onVerify, onDelete }) => {
    return (
        <View style={styles.card}>
            {/* Avatar + Info */}
            <View style={styles.cardLeft}>
                <View
                    style={[
                        styles.avatar,
                        item.role === "admin" && styles.avatarAdmin,
                    ]}
                >
                    <Text style={styles.avatarText}>
                        {item.username?.[0]?.toUpperCase() ?? "?"}
                    </Text>
                </View>
                <View style={styles.userInfo}>
                    <Text style={styles.username} numberOfLines={1}>
                        {item.username}
                    </Text>
                    <View style={styles.badgeRow}>
                        <View
                            style={[
                                styles.badge,
                                item.role === "admin"
                                    ? styles.badgeAdmin
                                    : styles.badgeUser,
                            ]}
                        >
                            <Text style={styles.badgeText}>{item.role}</Text>
                        </View>
                        <View
                            style={[
                                styles.badge,
                                item.isVerified
                                    ? styles.badgeVerified
                                    : styles.badgePending,
                            ]}
                        >
                            <Ionicons
                                name={
                                    item.isVerified
                                        ? "checkmark-circle-outline"
                                        : "time-outline"
                                }
                                size={11}
                                color={item.isVerified ? "#4ade80" : "#fbbf24"}
                            />
                            <Text
                                style={[
                                    styles.badgeText,
                                    item.isVerified
                                        ? styles.badgeTextVerified
                                        : styles.badgeTextPending,
                                ]}
                            >
                                {item.isVerified ? "verified" : "pending"}
                            </Text>
                        </View>
                    </View>
                </View>
            </View>

            {/* Actions */}
            {isBusy ? (
                <ActivityIndicator color={PINK} style={styles.busyLoader} />
            ) : (
                <View style={styles.actions}>
                    {item.role !== "admin" && (
                        <>
                            <TouchableOpacity
                                style={[
                                    styles.actionBtn,
                                    item.isVerified
                                        ? styles.btnUnverify
                                        : styles.btnVerify,
                                ]}
                                accessibilityRole="button"
                                accessibilityLabel={
                                    item.isVerified
                                        ? `Unverify ${item.username}`
                                        : `Verify ${item.username}`
                                }
                                onPress={() =>
                                    onVerify(item._id, item.isVerified)
                                }
                            >
                                <Text style={styles.actionBtnText}>
                                    {item.isVerified ? "Unverify" : "Verify"}
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.actionBtn, styles.btnDelete]}
                                accessibilityRole="button"
                                accessibilityLabel={`Remove ${item.username}`}
                                onPress={() =>
                                    onDelete(item._id, item.username)
                                }
                            >
                                <Text style={styles.actionBtnText}>Remove</Text>
                            </TouchableOpacity>
                        </>
                    )}
                </View>
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    card: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        backgroundColor: "#0d0d0d",
        borderRadius: 14,
        padding: 14,
        borderWidth: 1,
        borderColor: "#1a1a1a",
        marginBottom: 10,
    },
    cardLeft: {
        flexDirection: "row",
        alignItems: "center",
        flex: 1,
        gap: 12,
        marginRight: 8,
    },
    avatar: {
        width: 42,
        height: 42,
        borderRadius: 21,
        backgroundColor: "#1e1e2e",
        justifyContent: "center",
        alignItems: "center",
        borderWidth: 1,
        borderColor: "#333",
    },
    avatarAdmin: {
        borderColor: PINK,
        backgroundColor: "#2a1a26",
    },
    avatarText: {
        color: PINK,
        fontSize: 18,
        fontWeight: "700",
    },
    userInfo: {
        flex: 1,
        gap: 5,
    },
    username: {
        color: "#fff",
        fontSize: 15,
        fontWeight: "600",
    },
    badgeRow: {
        flexDirection: "row",
        gap: 6,
        flexWrap: "wrap",
    },
    badge: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 8,
    },
    badgeAdmin: { backgroundColor: "#3a1a36" },
    badgeUser: { backgroundColor: "#1a1a2e" },
    badgeVerified: { backgroundColor: "#0d2d0d" },
    badgePending: { backgroundColor: "#2d2000" },
    badgeText: {
        color: "#aaa",
        fontSize: 10,
        fontWeight: "700",
        textTransform: "uppercase",
        letterSpacing: 0.5,
    },
    badgeTextVerified: { color: "#86efac" },
    badgeTextPending: { color: "#fcd34d" },
    busyLoader: {
        marginLeft: 12,
    },
    actions: {
        flexDirection: "row",
        gap: 8,
    },
    actionBtn: {
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 10,
        minWidth: 68,
        alignItems: "center",
    },
    btnVerify: { backgroundColor: "#163016" },
    btnUnverify: { backgroundColor: "#2d1a00" },
    btnDelete: { backgroundColor: "#2d0a0a" },
    actionBtnText: {
        fontSize: 12,
        fontWeight: "700",
        color: "#ccc",
    },
});

export default UserRowCard;
