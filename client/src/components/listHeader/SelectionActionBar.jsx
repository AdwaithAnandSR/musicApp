import { useState } from "react";
import { View, TouchableOpacity, Text, StyleSheet } from "react-native";

import DestinationPickerModal from "@components/playlists/DestinationPickerModal.jsx";
import {
    downloadSongsToTarget,
    resolveLocalPlaylistTarget,
} from "@controllers/downloads/downloadActions.js";
import {
    confirmAndDeleteSelectedSongs,
    removeSelectedSongsFromPlaylist,
} from "@controllers/playlists/batchSongActions.js";
import { useAppStatus, useMultiSelect } from "@store/appState.store.js";

const SelectionActionBar = ({ ID, title, isPlaylist, isRecentlyAdded }) => {
    const selectedSongsCount = useMultiSelect(
        (state) => state.selectedSongs.length,
    );
    const isAdmin = useAppStatus((state) => state.user?.role === "admin");
    const isVirtualPlaylist = typeof ID === "string" && ID.startsWith("VIRTUAL-");
    const [destModalVisible, setDestModalVisible] = useState(false);

    if (selectedSongsCount === 0) return null;

    const handleBatchRemove = () =>
        removeSelectedSongsFromPlaylist({ playlistId: ID });

    const handleBatchDelete = () =>
        confirmAndDeleteSelectedSongs({
            playlistId: ID,
            isPlaylist,
            extraInvalidateKeys: ["HOME"],
        });

    const handleDownloadSelectedSubmit = async (
        playlistName,
        concurrency,
        downloadVideo = false,
    ) => {
        setDestModalVisible(false);
        const currentSelectedPlaylist =
            useAppStatus.getState().currentSelectedPlaylist;
        const playlistTarget = resolveLocalPlaylistTarget({
            playlistName,
            currentPlaylistId: ID,
            currentPlaylistTitle: title,
            currentSelectedPlaylist,
        });

        await downloadSongsToTarget({
            playlistTarget,
            songs: useMultiSelect.getState().selectedSongs,
            concurrency,
            downloadVideo,
            resetSelection: true,
        });
    };

    return (
        <>
            <View style={styles.actionRow}>
                <TouchableOpacity
                    onPress={() => useMultiSelect.getState().reset()}
                    activeOpacity={0.7}
                >
                    <Text style={styles.selectedText}>
                        Selected: {selectedSongsCount} ✕
                    </Text>
                </TouchableOpacity>

                <View style={styles.btnGroup}>
                    {!isRecentlyAdded && !isVirtualPlaylist && isPlaylist && (
                        <TouchableOpacity
                            style={[styles.badgeBtn, styles.removeBtn]}
                            onPress={handleBatchRemove}
                        >
                            <Text style={styles.badgeBtnText}>Remove</Text>
                        </TouchableOpacity>
                    )}
                    {isAdmin && (
                        <TouchableOpacity
                            style={[styles.badgeBtn, styles.deleteBtn]}
                            onPress={handleBatchDelete}
                        >
                            <Text style={styles.badgeBtnText}>Delete</Text>
                        </TouchableOpacity>
                    )}
                    <TouchableOpacity
                        style={[styles.badgeBtn, styles.downloadBtn]}
                        onPress={() => setDestModalVisible(true)}
                    >
                        <Text style={[styles.badgeBtnText, styles.downloadBtnText]}>
                            Download
                        </Text>
                    </TouchableOpacity>
                </View>
            </View>

            {destModalVisible && (
                <DestinationPickerModal
                    visible={destModalVisible}
                    onClose={() => setDestModalVisible(false)}
                    onSelect={handleDownloadSelectedSubmit}
                    defaultName={title || "My Downloads"}
                />
            )}
        </>
    );
};

const styles = StyleSheet.create({
    actionRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingRight: 10,
        marginTop: 4,
    },
    selectedText: {
        color: "white",
        fontWeight: "bold",
        fontSize: 18,
        letterSpacing: -1,
        paddingLeft: 10,
    },
    btnGroup: {
        flexDirection: "row",
        gap: 8,
        alignItems: "center",
    },
    badgeBtn: {
        paddingHorizontal: 12,
        paddingVertical: 5,
        borderRadius: 12,
        justifyContent: "center",
        alignItems: "center",
    },
    removeBtn: {
        backgroundColor: "#2a2a2a",
        borderWidth: 1,
        borderColor: "#444",
    },
    deleteBtn: {
        backgroundColor: "#990000",
    },
    downloadBtn: {
        backgroundColor: "#22f97e",
    },
    badgeBtnText: {
        color: "white",
        fontWeight: "bold",
        fontSize: 13,
    },
    downloadBtnText: {
        color: "black",
    },
});

export default SelectionActionBar;
