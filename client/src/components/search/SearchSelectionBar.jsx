import { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Dimensions } from "react-native";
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
} from "@controllers/playlists/batchSongActions.js";
import { useAppStatus, useMultiSelect } from "@store/appState.store.js";

const { width: vw } = Dimensions.get("window");

const SearchSelectionBar = ({ debouncedText }) => {
    const selectedSongsCount = useMultiSelect(
        (state) => state.selectedSongs.length,
    );
    const isAdmin = useAppStatus((state) => state.user?.role === "admin");
    const [destModalVisible, setDestModalVisible] = useState(false);
    const [playlistPickerVisible, setPlaylistPickerVisible] = useState(false);

    if (selectedSongsCount === 0) return null;

    const handleBatchDelete = () =>
        confirmAndDeleteSelectedSongs({
            playlistId: debouncedText ? `SEARCH-${debouncedText}` : undefined,
            isPlaylist: false,
            extraInvalidateKeys: ["HOME"],
        });

    const handleDownloadSelectedSubmit = async (
        playlistName,
        concurrency,
        downloadVideo = false,
    ) => {
        setDestModalVisible(false);
        const playlistTarget = resolveLocalPlaylistTarget({
            playlistName,
            currentPlaylistId: debouncedText
                ? `SEARCH-${debouncedText}`
                : "SEARCH",
            currentPlaylistTitle: debouncedText || "My Downloads",
            currentSelectedPlaylist: null,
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
                        style={[styles.badgeBtn, styles.secondaryBtn]}
                        onPress={() => {
                            void playSelectedSongsNext();
                        }}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel="Play selected songs next"
                    >
                        <Ionicons
                            name="play-skip-forward"
                            size={13}
                            color="#fff"
                        />
                        <Text style={styles.badgeBtnText}>Next</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.badgeBtn, styles.secondaryBtn]}
                        onPress={() => setPlaylistPickerVisible(true)}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel="Add selected songs to playlist"
                    >
                        <Ionicons name="add" size={14} color="#fff" />
                        <Text style={styles.badgeBtnText}>Playlist</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.badgeBtn, styles.downloadBtn]}
                        onPress={() => setDestModalVisible(true)}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel="Download selected songs"
                    >
                        <Ionicons
                            name="download-outline"
                            size={13}
                            color="#000"
                        />
                        <Text style={[styles.badgeBtnText, styles.downloadText]}>
                            Download
                        </Text>
                    </TouchableOpacity>

                    {isAdmin && (
                        <TouchableOpacity
                            style={[styles.badgeBtn, styles.deleteBtn]}
                            onPress={handleBatchDelete}
                            activeOpacity={0.75}
                            accessibilityRole="button"
                            accessibilityLabel="Delete selected songs"
                        >
                            <Text style={styles.badgeBtnText}>Delete</Text>
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            {destModalVisible && (
                <DestinationPickerModal
                    visible={destModalVisible}
                    onClose={() => setDestModalVisible(false)}
                    onSelect={handleDownloadSelectedSubmit}
                    defaultName="My Downloads"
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
        gap: 8,
        paddingHorizontal: vw * 0.05,
        marginTop: 8,
        marginBottom: 6,
    },
    selectedText: {
        color: "white",
        fontWeight: "bold",
        fontSize: 15,
    },
    btnGroup: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 6,
    },
    badgeBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 12,
    },
    secondaryBtn: {
        backgroundColor: "#242429",
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.16)",
    },
    downloadBtn: {
        backgroundColor: "#22f97e",
    },
    deleteBtn: {
        backgroundColor: "#990000",
    },
    badgeBtnText: {
        color: "white",
        fontWeight: "bold",
        fontSize: 12,
    },
    downloadText: {
        color: "black",
    },
});

export default SearchSelectionBar;
