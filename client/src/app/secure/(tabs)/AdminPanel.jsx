import React, { useState, useCallback } from "react";
import {
    ActivityIndicator,
    Alert,
    RefreshControl,
    StatusBar,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FlashList } from "@shopify/flash-list";
import { useFocusEffect, router } from "expo-router";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import AdminFilterBar from "@components/admin/AdminFilterBar.jsx";
import UserRowCard from "@components/admin/UserRowCard.jsx";
import ListFeedbackState from "@components/ListFeedbackState.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";
import { fetchAllUsers } from "@controllers/admin.js";
import {
    confirmAndRemoveUser,
    confirmAndToggleUserVerification,
} from "@controllers/adminActions.js";

const PINK = "#f9c1e9";
const FILTERS = ["All", "Pending", "Verified"];

const AdminPanel = () => {
    const [users, setUsers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [filter, setFilter] = useState("All");
    const [actionInProgress, setActionInProgress] = useState(null);

    const loadUsers = useCallback(async (isRefresh = false) => {
        if (isRefresh) {
            setRefreshing(true);
        } else {
            setLoading(true);
        }
        setLoadError("");

        let data = null;
        let loadErr = null;
        try {
            data = await fetchAllUsers();
        } catch (err) {
            loadErr = err;
        }

        if (loadErr) {
            const msg = loadErr?.response?.data?.message || "Failed to load users.";
            setLoadError(msg);
            if (isRefresh) {
                Alert.alert("Error", msg);
            }
        } else {
            setUsers(Array.isArray(data) ? data : []);
        }
        setLoading(false);
        setRefreshing(false);
    }, []);

    useFocusEffect(
        useCallback(() => {
            loadUsers();
        }, [loadUsers]),
    );

    const handleVerify = (userId, currentStatus) =>
        confirmAndToggleUserVerification({
            userId,
            currentStatus,
            onStart: setActionInProgress,
            onSuccess: (updated) =>
                setUsers((prev) =>
                    prev.map((u) => (u._id === userId ? updated : u)),
                ),
            onFinish: () => setActionInProgress(null),
        });

    const handleDelete = (userId, username) =>
        confirmAndRemoveUser({
            userId,
            username,
            onStart: setActionInProgress,
            onSuccess: (deletedId) =>
                setUsers((prev) => prev.filter((u) => u._id !== deletedId)),
            onFinish: () => setActionInProgress(null),
        });

    const filtered = users.filter((u) => {
        if (filter === "Pending") return !u.isVerified;
        if (filter === "Verified") return u.isVerified;
        return true;
    });

    const pendingCount = users.filter((u) => !u.isVerified).length;

    return (
        <SafeAreaView style={styles.container}>
            <StatusBar barStyle="light-content" />

            <View style={styles.header}>
                <View style={styles.headerTopRow}>
                    <Text style={styles.headerTitle}>Admin Panel</Text>
                    <View style={styles.headerActions}>
                        <TouchableOpacity
                            style={styles.colorsBtn}
                            accessibilityRole="button"
                            accessibilityLabel="Open Color Extractor"
                            onPress={() =>
                                router.push("/secure/others/ColorExtractor")
                            }
                        >
                            <Ionicons
                                name="color-palette-outline"
                                size={14}
                                color={PINK}
                            />
                            <Text style={styles.colorsBtnText}>Colors</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.youtubeBtn}
                            accessibilityRole="button"
                            accessibilityLabel="Open YouTube Downloader"
                            onPress={() =>
                                router.push("/secure/others/Youtube")
                            }
                        >
                            <Ionicons
                                name="logo-youtube"
                                size={14}
                                color="#ffffff"
                            />
                            <Text style={styles.youtubeBtnText}>YouTube</Text>
                        </TouchableOpacity>
                    </View>
                </View>
                <Text style={styles.headerSub}>
                    {users.length} user{users.length !== 1 ? "s" : ""}
                    {pendingCount > 0 && (
                        <Text style={styles.pendingBadge}>
                            {" "}
                            · {pendingCount} pending
                        </Text>
                    )}
                </Text>
            </View>

            <AdminFilterBar
                filters={FILTERS}
                activeFilter={filter}
                pendingCount={pendingCount}
                onSelectFilter={setFilter}
            />

            {loading ? (
                <View style={styles.centered}>
                    <ActivityIndicator color={PINK} size="large" />
                </View>
            ) : loadError && users.length === 0 ? (
                <View style={styles.centered}>
                    <ListFeedbackState
                        isError={true}
                        title="Couldn't load users"
                        subtitle={loadError}
                        onRetry={() => loadUsers()}
                    />
                </View>
            ) : filtered.length === 0 ? (
                <View style={styles.centered}>
                    <ListFeedbackState
                        icon="people-outline"
                        title="No users found"
                        subtitle={
                            filter === "All"
                                ? undefined
                                : `No ${filter.toLowerCase()} users.`
                        }
                    />
                </View>
            ) : (
                <FlashList
                    data={filtered}
                    extraData={actionInProgress}
                    keyExtractor={(item) => item._id}
                    renderItem={({ item }) => (
                        <UserRowCard
                            item={item}
                            isBusy={actionInProgress === item._id}
                            onVerify={handleVerify}
                            onDelete={handleDelete}
                        />
                    )}
                    ListFooterComponent={<MiniPlayerSpacer />}
                    contentContainerStyle={styles.list}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={() => loadUsers(true)}
                            tintColor={PINK}
                        />
                    }
                />
            )}
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: "#000",
    },
    header: {
        paddingTop: 12,
        paddingHorizontal: 20,
        paddingBottom: 14,
        borderBottomWidth: 1,
        borderBottomColor: "#111",
    },
    headerTopRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 8,
    },
    headerActions: {
        flexDirection: "row",
        gap: 8,
    },
    headerTitle: {
        color: PINK,
        fontSize: 24,
        fontWeight: "800",
        letterSpacing: 0.4,
    },
    colorsBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        backgroundColor: "#1e1620",
        borderWidth: 1,
        borderColor: "rgba(249, 193, 233, 0.32)",
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 10,
    },
    colorsBtnText: {
        color: PINK,
        fontWeight: "bold",
        fontSize: 12,
    },
    youtubeBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        backgroundColor: "#cc0000",
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 10,
    },
    youtubeBtnText: {
        color: "#fff",
        fontWeight: "bold",
        fontSize: 12,
    },
    headerSub: {
        color: "#8e8e93",
        fontSize: 13,
        marginTop: 4,
    },
    pendingBadge: {
        color: "#f0a500",
    },
    list: {
        padding: 16,
    },
    centered: {
        flex: 1,
        justifyContent: "center",
        alignItems: "center",
    },
});

export default AdminPanel;
