import { useEffect, useState } from "react";
import {
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import addSongsToPlaylist from "@controllers/playlists/addSongsToPlaylist.js";
import queryClient from "@services/queryClient";
import { useMultiSelect } from "@store/appState.store.js";
import { filterAddablePlaylists } from "@utils/playlistUtils.js";

const BatchPlaylistPickerModal = ({
    visible,
    selectedCount = 0,
    onClose,
}) => {
    const [playlists, setPlaylists] = useState([]);

    useEffect(() => {
        if (!visible) return;
        setPlaylists(filterAddablePlaylists(queryClient));
    }, [visible]);

    const handleSelect = (playlist) => {
        const id = playlist?._id || playlist?.id;
        if (!id) return;
        const selectedSongs = useMultiSelect.getState().selectedSongs;
        onClose?.();
        void addSongsToPlaylist({
            id,
            selectedSongs,
            reset: () => useMultiSelect.getState().reset(),
        });
    };

    return (
        <Modal
            visible={visible}
            transparent={true}
            animationType="fade"
            onRequestClose={onClose}
        >
            <Pressable style={styles.overlay} onPress={onClose}>
                <Pressable
                    style={styles.card}
                    onPress={(e) => e.stopPropagation()}
                >
                    <View style={styles.header}>
                        <View style={styles.headerTitleCol}>
                            <Text style={styles.title}>Add to Playlist</Text>
                            <Text style={styles.subtitle}>
                                {selectedCount}{" "}
                                {selectedCount === 1 ? "song" : "songs"} selected
                            </Text>
                        </View>
                        <TouchableOpacity
                            onPress={onClose}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            accessibilityRole="button"
                            accessibilityLabel="Close playlist picker"
                            style={styles.closeBtn}
                        >
                            <Ionicons name="close" size={18} color="#cbd5e1" />
                        </TouchableOpacity>
                    </View>

                    <ScrollView
                        style={styles.list}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                    >
                        {playlists.length > 0 ? (
                            playlists.map((pl, index) => (
                                <TouchableOpacity
                                    key={pl._id || pl.id || `${index}`}
                                    style={styles.row}
                                    activeOpacity={0.75}
                                    onPress={() => handleSelect(pl)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Add to ${pl.name}`}
                                >
                                    <View style={styles.rowIcon}>
                                        <Ionicons
                                            name="musical-notes"
                                            size={18}
                                            color="#f9c1e9"
                                        />
                                    </View>
                                    <Text
                                        style={styles.rowText}
                                        numberOfLines={1}
                                    >
                                        {pl.name}
                                    </Text>
                                    <Ionicons
                                        name="chevron-forward"
                                        size={16}
                                        color="#64748b"
                                    />
                                </TouchableOpacity>
                            ))
                        ) : (
                            <Text style={styles.emptyText}>
                                No custom playlists available yet.
                            </Text>
                        )}
                    </ScrollView>
                </Pressable>
            </Pressable>
        </Modal>
    );
};

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.68)",
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: 20,
    },
    card: {
        width: "100%",
        maxWidth: 360,
        maxHeight: "70%",
        backgroundColor: "#141418",
        borderRadius: 20,
        padding: 18,
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.12)",
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingBottom: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: "rgba(255,255,255,0.12)",
        marginBottom: 12,
    },
    headerTitleCol: {
        flex: 1,
        paddingRight: 12,
    },
    title: {
        color: "#ffffff",
        fontSize: 17,
        fontWeight: "800",
    },
    subtitle: {
        color: "#94a3b8",
        fontSize: 12,
        marginTop: 2,
    },
    closeBtn: {
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: "rgba(255,255,255,0.08)",
        alignItems: "center",
        justifyContent: "center",
    },
    list: {
        maxHeight: 320,
    },
    row: {
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 10,
        paddingHorizontal: 10,
        borderRadius: 12,
        backgroundColor: "rgba(255,255,255,0.05)",
        marginBottom: 8,
        gap: 10,
    },
    rowIcon: {
        width: 34,
        height: 34,
        borderRadius: 10,
        backgroundColor: "rgba(249,193,233,0.12)",
        alignItems: "center",
        justifyContent: "center",
    },
    rowText: {
        flex: 1,
        color: "#ffffff",
        fontSize: 14,
        fontWeight: "600",
    },
    emptyText: {
        color: "#94a3b8",
        fontSize: 13,
        textAlign: "center",
        paddingVertical: 20,
    },
});

export default BatchPlaylistPickerModal;
