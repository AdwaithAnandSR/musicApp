import { View, Text, TouchableOpacity, StyleSheet, Dimensions } from "react-native";

import { confirmAndDeleteSelectedSongs } from "@controllers/playlists/batchSongActions.js";
import { useAppStatus, useMultiSelect } from "@store/appState.store.js";

const { width: vw } = Dimensions.get("window");

const SearchSelectionBar = ({ debouncedText }) => {
    const selectedSongsCount = useMultiSelect(
        (state) => state.selectedSongs.length,
    );
    const isAdmin = useAppStatus((state) => state.user?.role === "admin");

    if (selectedSongsCount === 0) return null;

    const handleBatchDelete = () =>
        confirmAndDeleteSelectedSongs({
            playlistId: debouncedText ? `SEARCH-${debouncedText}` : undefined,
            isPlaylist: false,
            extraInvalidateKeys: ["HOME"],
        });

    return (
        <View style={styles.actionRow}>
            <TouchableOpacity
                onPress={() => useMultiSelect.getState().reset()}
                activeOpacity={0.7}
            >
                <Text style={styles.selectedText}>
                    Selected: {selectedSongsCount} ✕
                </Text>
            </TouchableOpacity>

            {isAdmin && (
                <TouchableOpacity
                    style={styles.deleteBtn}
                    onPress={handleBatchDelete}
                    activeOpacity={0.7}
                >
                    <Text style={styles.deleteBtnText}>
                        Delete ({selectedSongsCount})
                    </Text>
                </TouchableOpacity>
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    actionRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: vw * 0.05,
        marginTop: 10,
        marginBottom: 4,
    },
    selectedText: {
        color: "white",
        fontWeight: "bold",
        fontSize: 16,
    },
    deleteBtn: {
        backgroundColor: "#990000",
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 12,
    },
    deleteBtnText: {
        color: "white",
        fontWeight: "bold",
        fontSize: 13,
    },
});

export default SearchSelectionBar;
