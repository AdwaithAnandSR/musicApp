import { useState } from "react";
import { View, TouchableOpacity, Text, StyleSheet } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import BatchPlaylistPickerModal from "@components/playlists/BatchPlaylistPickerModal.jsx";
import DestinationPickerModal from "@components/playlists/DestinationPickerModal.jsx";
import {
    downloadSongsToTarget,
    resolveLocalPlaylistTarget,
} from "@controllers/downloads/downloadActions.js";
import {
    confirmAndDeleteSelectedSongs,
    playSelectedSongsNext,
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
    const [playlistPickerVisible, setPlaylistPickerVisible] = useState(false);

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
                    accessibilityRole="button"
                    accessibilityLabel="Clear selection"
                >
                    <Text style={styles.selectedText}>
                        Selected: {selectedSongsCount} ✕
                    </Text>
                </TouchableOpacity>

                <View style={styles.btnGroup}>
                    <TouchableOpacity
                        style={[styles.badgeBtn, styles.removeBtn]}
                        onPress={() => {
                            void playSelectedSongsNext();
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Play selected songs next"
                    >
                        <Ionicons
                            name="play-skip-forward"
                            size={12}
                            color="#fff"
                        />
                        <Text style={styles.badgeBtnText}>Next</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.badgeBtn, styles.removeBtn]}
                        onPress={() => setPlaylistPickerVisible(true)}
                        accessibilityRole="button"
                        accessibilityLabel="Add selected songs to playlist"
                    >
                        <Ionicons name="add" size={13} color="#fff" />
                        <Text style={styles.badgeBtnText}>Playlist</Text>
                    </TouchableOpacity>

                    {!isRecentlyAdded && !isVirtualPlaylist && isPlaylist && (
                        <TouchableOpacity
                            style={[styles.badgeBtn, styles.removeBtn]}
                            onPress={handleBatchRemove}
                            accessibilityRole="button"
                            accessibilityLabel="Remove selected songs from playlist"
                        >
                            <Text style={styles.badgeBtnText}>Remove</Text>
                        </TouchableOpacity>
                    )}
                    {isAdmin && (
                        <TouchableOpacity
                            style={[styles.badgeBtn, styles.deleteBtn]}
                            onPress={handleBatchDelete}
                            accessibilityRole="button"
                            accessibilityLabel="Delete selected songs permanently"
                        >
                            <Text style={styles.badgeBtnText}>Delete</Text>
                        </TouchableOpacity>
                    )}
                    <TouchableOpacity
                        style={[styles.badgeBtn, styles.downloadBtn]}
                        onPress={() => setDestModalVisible(true)}
                        accessibilityRole="button"
                        accessibilityLabel="Download selected songs"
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

            {playlistPickerVisible && (
                <BatchPlaylistPickerModal
                    visible={playlistPickerVisible}
                    selectedCount={selectedSongsCount}
                    onClose={() => setPlaylistPickerVisible(false)}
                />
            )}
        </>
    );
};

const styles = StyleSheet.create({
    actionRow: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 6,
        paddingRight: 10,
        marginTop: 4,
    },
    selectedText: {
        color: "white",
        fontWeight: "bold",
        fontSize: 16,
        letterSpacing: -0.5,
        paddingLeft: 10,
    },
    btnGroup: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 6,
        alignItems: "center",
    },
    badgeBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 12,
        justifyContent: "center",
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
        fontSize: 12,
    },
    downloadBtnText: {
        color: "black",
    },
});

export default SelectionActionBar;
