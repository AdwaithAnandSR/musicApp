import { Alert } from "react-native";

import { removeUser, setUserVerified } from "@controllers/admin.js";

export const confirmAndToggleUserVerification = ({
    userId,
    currentStatus,
    onStart,
    onSuccess,
    onFinish,
}) => {
    const nextStatus = !currentStatus;
    const label = nextStatus ? "verify" : "unverify";
    Alert.alert(
        `${nextStatus ? "Verify" : "Unverify"} User`,
        `Are you sure you want to ${label} this account?`,
        [
            { text: "Cancel", style: "cancel" },
            {
                text: nextStatus ? "Verify" : "Unverify",
                onPress: async () => {
                    try {
                        onStart?.(userId);
                        const updated = await setUserVerified(
                            userId,
                            nextStatus,
                        );
                        onSuccess?.(updated);
                    } catch (err) {
                        Alert.alert(
                            "Error",
                            err?.response?.data?.message || "Action failed.",
                        );
                    } finally {
                        onFinish?.();
                    }
                },
            },
        ],
    );
};

export const confirmAndRemoveUser = ({
    userId,
    username,
    onStart,
    onSuccess,
    onFinish,
}) => {
    Alert.alert(
        "Remove User",
        `Permanently delete "${username}"? This cannot be undone.`,
        [
            { text: "Cancel", style: "cancel" },
            {
                text: "Delete",
                style: "destructive",
                onPress: async () => {
                    try {
                        onStart?.(userId);
                        await removeUser(userId);
                        onSuccess?.(userId);
                    } catch (err) {
                        Alert.alert(
                            "Error",
                            err?.response?.data?.message || "Delete failed.",
                        );
                    } finally {
                        onFinish?.();
                    }
                },
            },
        ],
    );
};
