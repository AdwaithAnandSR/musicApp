import React, { useEffect, useState } from "react";
import {
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import { getDownloadedPlaylists } from "../../services/downloads/downloadService";

const DestinationPickerModal = ({
    visible,
    onClose,
    onSelect,
    defaultName = "My Downloads",
}) => {
    const [playlistName, setPlaylistName] = useState(defaultName);
    const [concurrency, setConcurrency] = useState(3);
    const [downloadVideo, setDownloadVideo] = useState(false);
    const [localPlaylists, setLocalPlaylists] = useState([]);
    const [prevVisible, setPrevVisible] = useState(visible);

    if (visible !== prevVisible) {
        setPrevVisible(visible);
        if (visible) {
            setPlaylistName(defaultName);
        }
    }

    useEffect(() => {
        if (!visible) return;
        let cancelled = false;
        getDownloadedPlaylists()
            .then((playlists) => {
                if (!cancelled) setLocalPlaylists(playlists || []);
            })
            .catch(console.error);
        return () => {
            cancelled = true;
        };
    }, [visible]);

    const trimmedName = playlistName.trim();

    const handleSelect = () => {
        if (!trimmedName) return;
        onSelect(trimmedName, concurrency, downloadVideo);
        onClose();
    };

    return (
        <Modal
            visible={visible}
            transparent
            animationType="slide"
            onRequestClose={onClose}
        >
            <KeyboardAvoidingView
                behavior={Platform.OS === "ios" ? "padding" : "height"}
                style={styles.keyboardWrap}
            >
                <Pressable style={styles.overlay} onPress={onClose}>
                    <Pressable
                        style={styles.modalContent}
                        onPress={(e) => e.stopPropagation()}
                    >
                        <View style={styles.header}>
                            <Text style={styles.title}>
                                Download Destination
                            </Text>
                            <TouchableOpacity
                                onPress={onClose}
                                hitSlop={{
                                    top: 8,
                                    bottom: 8,
                                    left: 8,
                                    right: 8,
                                }}
                                accessibilityRole="button"
                                accessibilityLabel="Close download destination"
                                style={styles.closeBtn}
                            >
                                <Ionicons
                                    name="close"
                                    size={18}
                                    color="#cbd5e1"
                                />
                            </TouchableOpacity>
                        </View>

                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                        >
                            <Text style={styles.subtitle}>Select existing</Text>
                            {localPlaylists.length > 0 ? (
                                <ScrollView
                                    horizontal
                                    showsHorizontalScrollIndicator={false}
                                    keyboardShouldPersistTaps="handled"
                                    style={styles.scrollContainer}
                                >
                                    {localPlaylists.map((pl, idx) => (
                                        <TouchableOpacity
                                            key={pl.id || pl._id || idx}
                                            style={[
                                                styles.playlistPill,
                                                playlistName === pl.name &&
                                                    styles.playlistPillActive,
                                            ]}
                                            onPress={() =>
                                                setPlaylistName(pl.name || "")
                                            }
                                            accessibilityRole="button"
                                            accessibilityLabel={`Use folder ${pl.name || "Unnamed"}`}
                                        >
                                            <Text
                                                style={[
                                                    styles.playlistPillText,
                                                    playlistName === pl.name &&
                                                        styles.playlistPillTextActive,
                                                ]}
                                            >
                                                {pl.name || "Unnamed"}
                                            </Text>
                                        </TouchableOpacity>
                                    ))}
                                </ScrollView>
                            ) : (
                                <Text style={styles.emptyText}>
                                    No existing download folders yet
                                </Text>
                            )}

                            <Text style={styles.subtitle}>Or enter name</Text>
                            <View style={styles.customContainer}>
                                <TextInput
                                    style={styles.input}
                                    placeholder="Playlist Name"
                                    placeholderTextColor="#8e8e93"
                                    returnKeyType="done"
                                    onSubmitEditing={handleSelect}
                                    value={playlistName}
                                    onChangeText={setPlaylistName}
                                    accessibilityLabel="Download destination folder name"
                                />
                            </View>

                            <Text style={[styles.subtitle, styles.sectionGap]}>
                                Parallel Downloads
                            </Text>
                            <View style={styles.concurrencyContainer}>
                                <TouchableOpacity
                                    style={styles.concurrencyBtn}
                                    onPress={() =>
                                        setConcurrency((prev) =>
                                            Math.max(1, prev - 1),
                                        )
                                    }
                                    accessibilityRole="button"
                                    accessibilityLabel="Decrease parallel downloads"
                                >
                                    <Ionicons
                                        name="remove"
                                        size={18}
                                        color="white"
                                    />
                                </TouchableOpacity>
                                <Text style={styles.concurrencyText}>
                                    {concurrency}
                                </Text>
                                <TouchableOpacity
                                    style={styles.concurrencyBtn}
                                    onPress={() =>
                                        setConcurrency((prev) => prev + 1)
                                    }
                                    accessibilityRole="button"
                                    accessibilityLabel="Increase parallel downloads"
                                >
                                    <Ionicons
                                        name="add"
                                        size={18}
                                        color="white"
                                    />
                                </TouchableOpacity>
                            </View>

                            <View style={styles.switchContainer}>
                                <Text style={styles.switchLabel}>
                                    Download video too
                                </Text>
                                <Switch
                                    value={downloadVideo}
                                    onValueChange={setDownloadVideo}
                                    trackColor={{
                                        false: "#52525b",
                                        true: "#22f97e",
                                    }}
                                    thumbColor={
                                        downloadVideo ? "#ffffff" : "#f4f3f4"
                                    }
                                    accessibilityLabel="Download video too"
                                />
                            </View>

                            <TouchableOpacity
                                style={[
                                    styles.downloadBtn,
                                    !trimmedName && styles.downloadBtnDisabled,
                                ]}
                                disabled={!trimmedName}
                                onPress={handleSelect}
                                activeOpacity={0.85}
                                accessibilityRole="button"
                                accessibilityLabel="Start Download"
                            >
                                <Text style={styles.downloadBtnText}>
                                    Start Download
                                </Text>
                            </TouchableOpacity>
                        </ScrollView>
                    </Pressable>
                </Pressable>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const styles = StyleSheet.create({
    keyboardWrap: {
        flex: 1,
    },
    overlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.68)",
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: 20,
    },
    modalContent: {
        width: "100%",
        maxWidth: 380,
        maxHeight: "82%",
        backgroundColor: "#141418",
        borderRadius: 20,
        padding: 20,
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.12)",
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 14,
    },
    title: {
        color: "white",
        fontSize: 19,
        fontWeight: "800",
    },
    closeBtn: {
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: "rgba(255,255,255,0.08)",
        alignItems: "center",
        justifyContent: "center",
    },
    subtitle: {
        color: "#a1a1aa",
        marginBottom: 8,
        fontSize: 12.5,
        fontWeight: "700",
    },
    sectionGap: {
        marginTop: 16,
    },
    emptyText: {
        color: "#8e8e93",
        fontStyle: "italic",
        marginBottom: 14,
        fontSize: 13,
    },
    scrollContainer: {
        flexDirection: "row",
        marginBottom: 14,
        maxHeight: 42,
    },
    playlistPill: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 20,
        backgroundColor: "#27272a",
        marginRight: 8,
        justifyContent: "center",
        borderWidth: 1,
        borderColor: "#3f3f46",
    },
    playlistPillActive: {
        backgroundColor: "rgba(34, 249, 126, 0.2)",
        borderColor: "#22f97e",
    },
    playlistPillText: {
        color: "#d4d4d8",
        fontSize: 13,
        fontWeight: "bold",
    },
    playlistPillTextActive: {
        color: "#22f97e",
    },
    customContainer: {
        flexDirection: "row",
        gap: 10,
    },
    input: {
        flex: 1,
        backgroundColor: "#27272a",
        color: "white",
        borderRadius: 10,
        paddingHorizontal: 14,
        height: 45,
    },
    downloadBtn: {
        backgroundColor: "#22f97e",
        justifyContent: "center",
        alignItems: "center",
        paddingVertical: 13,
        borderRadius: 12,
        marginTop: 14,
    },
    downloadBtnDisabled: {
        opacity: 0.45,
    },
    downloadBtnText: {
        color: "black",
        fontWeight: "800",
        fontSize: 15,
    },
    concurrencyContainer: {
        flexDirection: "row",
        alignItems: "center",
        gap: 16,
        backgroundColor: "#27272a",
        alignSelf: "flex-start",
        borderRadius: 10,
        padding: 5,
    },
    concurrencyBtn: {
        backgroundColor: "#3f3f46",
        width: 34,
        height: 34,
        justifyContent: "center",
        alignItems: "center",
        borderRadius: 8,
    },
    concurrencyText: {
        color: "white",
        fontSize: 17,
        fontWeight: "bold",
        minWidth: 22,
        textAlign: "center",
    },
    switchContainer: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginTop: 16,
        marginBottom: 4,
    },
    switchLabel: {
        color: "#d4d4d8",
        fontSize: 13.5,
        fontWeight: "600",
    },
});

export default DestinationPickerModal;
