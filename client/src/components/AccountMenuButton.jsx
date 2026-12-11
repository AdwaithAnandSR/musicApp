import { useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Modal,
    Pressable,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import logout from "@controllers/auth/logout.js";
import { useAppStatus, useMultiSelect } from "@store/appState.store.js";

const AccountMenuButton = () => {
    const insets = useSafeAreaInsets();
    const isSelecting = useMultiSelect(
        (state) => state.selectedSongs.length > 0,
    );
    const username = useAppStatus((state) => state.user?.username);
    const role = useAppStatus((state) => state.user?.role);

    const [modalVisible, setModalVisible] = useState(false);
    const [signingOut, setSigningOut] = useState(false);

    if (isSelecting) return null;

    const top = Math.max(insets.top + 8, 36);
    const initial = username?.[0]?.toUpperCase() || "U";
    const isAdmin = role === "admin";

    const performSignOut = async () => {
        setSigningOut(true);
        try {
            await logout();
        } finally {
            setSigningOut(false);
            setModalVisible(false);
        }
    };

    const handleConfirmSignOut = () => {
        Alert.alert(
            "Sign Out",
            "Stop playback and sign out of your account?",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Sign Out",
                    style: "destructive",
                    onPress: () => {
                        void performSignOut();
                    },
                },
            ],
        );
    };

    return (
        <>
            <TouchableOpacity
                onPress={() => setModalVisible(true)}
                activeOpacity={0.75}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Account options"
                style={[styles.triggerBtn, { top }]}
            >
                <Ionicons
                    name="person-circle-outline"
                    size={26}
                    color="rgba(255,255,255,0.88)"
                />
            </TouchableOpacity>

            <Modal
                visible={modalVisible}
                transparent={true}
                animationType="fade"
                onRequestClose={() => !signingOut && setModalVisible(false)}
            >
                <Pressable
                    style={styles.overlay}
                    onPress={() => !signingOut && setModalVisible(false)}
                >
                    <Pressable
                        style={styles.card}
                        onPress={(e) => e.stopPropagation()}
                    >
                        <View style={styles.profileRow}>
                            <View
                                style={[
                                    styles.avatar,
                                    isAdmin && styles.avatarAdmin,
                                ]}
                            >
                                <Text style={styles.avatarText}>{initial}</Text>
                            </View>
                            <View style={styles.profileInfo}>
                                <Text style={styles.username} numberOfLines={1}>
                                    {username || "Signed in user"}
                                </Text>
                                <View style={styles.rolePill}>
                                    <Ionicons
                                        name={
                                            isAdmin
                                                ? "shield-checkmark-outline"
                                                : "musical-note-outline"
                                        }
                                        size={12}
                                        color={isAdmin ? "#f9c1e9" : "#22f97e"}
                                    />
                                    <Text
                                        style={[
                                            styles.roleText,
                                            isAdmin && styles.roleTextAdmin,
                                        ]}
                                    >
                                        {isAdmin ? "Admin" : "Member"}
                                    </Text>
                                </View>
                            </View>
                            <TouchableOpacity
                                onPress={() => setModalVisible(false)}
                                disabled={signingOut}
                                hitSlop={{
                                    top: 8,
                                    bottom: 8,
                                    left: 8,
                                    right: 8,
                                }}
                                accessibilityRole="button"
                                accessibilityLabel="Close account menu"
                                style={styles.closeBtn}
                            >
                                <Ionicons
                                    name="close"
                                    size={18}
                                    color="#cbd5e1"
                                />
                            </TouchableOpacity>
                        </View>

                        <View style={styles.divider} />

                        <TouchableOpacity
                            style={styles.signOutBtn}
                            onPress={handleConfirmSignOut}
                            disabled={signingOut}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel="Sign Out"
                        >
                            {signingOut ? (
                                <ActivityIndicator size="small" color="#ff6b6b" />
                            ) : (
                                <>
                                    <Ionicons
                                        name="log-out-outline"
                                        size={18}
                                        color="#ff6b6b"
                                    />
                                    <Text style={styles.signOutText}>
                                        Sign Out
                                    </Text>
                                </>
                            )}
                        </TouchableOpacity>
                    </Pressable>
                </Pressable>
            </Modal>
        </>
    );
};

const styles = StyleSheet.create({
    triggerBtn: {
        position: "absolute",
        right: 16,
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: "rgba(255,255,255,0.08)",
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.14)",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 5,
    },
    overlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.68)",
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: 24,
    },
    card: {
        width: "100%",
        maxWidth: 340,
        backgroundColor: "#141418",
        borderRadius: 20,
        padding: 18,
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.12)",
    },
    profileRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
    },
    avatar: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: "rgba(34,249,126,0.14)",
        borderWidth: 1,
        borderColor: "rgba(34,249,126,0.3)",
        alignItems: "center",
        justifyContent: "center",
    },
    avatarAdmin: {
        backgroundColor: "rgba(249,193,233,0.16)",
        borderColor: "rgba(249,193,233,0.35)",
    },
    avatarText: {
        color: "#ffffff",
        fontSize: 18,
        fontWeight: "800",
    },
    profileInfo: {
        flex: 1,
        gap: 4,
    },
    username: {
        color: "#ffffff",
        fontSize: 16,
        fontWeight: "700",
    },
    rolePill: {
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 10,
        backgroundColor: "rgba(255,255,255,0.07)",
    },
    roleText: {
        color: "#22f97e",
        fontSize: 11,
        fontWeight: "700",
    },
    roleTextAdmin: {
        color: "#f9c1e9",
    },
    closeBtn: {
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: "rgba(255,255,255,0.08)",
        alignItems: "center",
        justifyContent: "center",
    },
    divider: {
        height: StyleSheet.hairlineWidth,
        backgroundColor: "rgba(255,255,255,0.12)",
        marginVertical: 16,
    },
    signOutBtn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        paddingVertical: 12,
        borderRadius: 12,
        backgroundColor: "rgba(255,107,107,0.12)",
        borderWidth: 1,
        borderColor: "rgba(255,107,107,0.3)",
    },
    signOutText: {
        color: "#ff6b6b",
        fontSize: 14,
        fontWeight: "700",
    },
});

export default AccountMenuButton;
