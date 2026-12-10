import React, { useState, useCallback } from "react";
import {
    View,
    Text,
    TouchableOpacity,
    ActivityIndicator,
    StyleSheet,
    Alert,
    RefreshControl,
    StatusBar,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useFocusEffect, router } from "expo-router";

import AdminFilterBar from "@components/admin/AdminFilterBar.jsx";
import UserRowCard from "@components/admin/UserRowCard.jsx";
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
    const [filter, setFilter] = useState("All");
    const [actionInProgress, setActionInProgress] = useState(null);

    const loadUsers = async (isRefresh = false) => {
        if (isRefresh) {
            setRefreshing(true);
        } else {
            setLoading(true);
        }
        let data = null;
        let loadErr = null;
        try {
            data = await fetchAllUsers();
        } catch (err) {
            loadErr = err;
        }

        if (loadErr) {
            Alert.alert(
                "Error",
                loadErr?.response?.data?.message || "Failed to load users.",
            );
        } else {
            setUsers(Array.isArray(data) ? data : []);
        }
        setLoading(false);
        setRefreshing(false);
    };

    // Reload every time the screen comes into focus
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
        <View style={styles.container}>
            <StatusBar barStyle="light-content" />

            {/* Header */}
            <View style={styles.header}>
                <View style={styles.headerTopRow}>
                    <Text style={styles.headerTitle}>Admin Panel</Text>
                    <View style={styles.headerActions}>
                        <TouchableOpacity
                            style={styles.metadataBtn}
                            onPress={() =>
                                router.push("/secure/others/SongMetadata")
                            }
                        >
                            <Text style={styles.metadataBtnText}>Metadata</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.youtubeBtn}
                            onPress={() =>
                                router.push("/secure/others/ColorExtractor")
                            }
                        >
                            <Text style={styles.youtubeBtnText}>Colors</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.youtubeBtn}
                            onPress={() => router.push("/secure/others/Youtube")}
                        >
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

            {/* Filter tabs */}
            <AdminFilterBar
                filters={FILTERS}
                activeFilter={filter}
                pendingCount={pendingCount}
                onSelectFilter={setFilter}
            />

            {/* List */}
            {loading ? (
                <View style={styles.centered}>
                    <ActivityIndicator color={PINK} size="large" />
                </View>
            ) : filtered.length === 0 ? (
                <View style={styles.centered}>
                    <Text style={styles.emptyIcon}>👤</Text>
                    <Text style={styles.emptyText}>No users found</Text>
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
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: "#000",
    },
    header: {
        paddingTop: 56,
        paddingHorizontal: 20,
        paddingBottom: 16,
        borderBottomWidth: 1,
        borderBottomColor: "#111",
    },
    headerTopRow: {
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 12,
    },
    headerActions: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
    },
    headerTitle: {
        color: PINK,
        fontSize: 26,
        fontWeight: "800",
        letterSpacing: 0.5,
    },
    metadataBtn: {
        backgroundColor: "#34202f",
        borderColor: "#69445f",
        borderWidth: 1,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 8,
    },
    metadataBtnText: {
        color: PINK,
        fontWeight: "bold",
        fontSize: 12,
    },
    youtubeBtn: {
        backgroundColor: "#FF0000",
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 8,
    },
    youtubeBtnText: {
        color: "#fff",
        fontWeight: "bold",
        fontSize: 12,
    },
    headerSub: {
        color: "#555",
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
        gap: 12,
    },
    emptyIcon: { fontSize: 42 },
    emptyText: { color: "#444", fontSize: 15 },
});

export default AdminPanel;
