import { useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { BottomSheetView } from "@expo/ui/community/bottom-sheet";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import ExpoBottomSheet from "@components/ExpoBottomSheet.jsx";
import handleDelete from "@controllers/playlists/handleDeletePlaylist.js";
import { deleteDownloadedPlaylist } from "@services/downloads/downloadService.js";

const LongPressOptions = ({ id, visible, onClose, isLocal, playlistName }) => {
    const sheetRef = useRef(null);

    const close = (afterClose) => {
        sheetRef.current?.close(afterClose);
    };

    const handleDeletePress = () => {
        close(() => {
            if (isLocal) {
                deleteDownloadedPlaylist(id);
            } else {
                handleDelete({ id });
            }
        });
    };

    return (
        <ExpoBottomSheet
            ref={sheetRef}
            visible={visible}
            onClose={onClose}
        >
            <BottomSheetView style={styles.sheet}>
                {Boolean(playlistName) && (
                    <>
                        <View style={styles.header}>
                            <Ionicons
                                name="musical-notes"
                                size={20}
                                color="#a0a0a0"
                            />
                            <Text style={styles.headerText} numberOfLines={1}>
                                {playlistName}
                            </Text>
                        </View>
                        <View style={styles.divider} />
                    </>
                )}

                <TouchableOpacity
                    style={styles.option}
                    activeOpacity={0.6}
                    onPress={handleDeletePress}
                >
                    <View style={[styles.iconCircle, styles.deleteIconBg]}>
                        <Ionicons
                            name="trash-outline"
                            size={20}
                            color="#ff3b5c"
                        />
                    </View>
                    <Text style={[styles.optionText, styles.deleteText]}>
                        Delete Playlist
                    </Text>
                    <Ionicons name="chevron-forward" size={18} color="#555" />
                </TouchableOpacity>

                <TouchableOpacity
                    style={styles.cancelBtn}
                    activeOpacity={0.7}
                    onPress={() => close()}
                >
                    <Text style={styles.cancelText}>Cancel</Text>
                </TouchableOpacity>
            </BottomSheetView>
        </ExpoBottomSheet>
    );
};

const styles = StyleSheet.create({
    sheet: {
        paddingTop: 4,
        paddingBottom: 20,
        paddingHorizontal: 20,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingBottom: 14,
    },
    headerText: {
        color: "#e0e0e0",
        fontSize: 17,
        fontWeight: "600",
        flex: 1,
    },
    divider: {
        height: StyleSheet.hairlineWidth,
        backgroundColor: "#333",
        marginBottom: 8,
    },
    option: {
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 14,
        gap: 14,
    },
    iconCircle: {
        width: 38,
        height: 38,
        borderRadius: 19,
        justifyContent: "center",
        alignItems: "center",
    },
    deleteIconBg: {
        backgroundColor: "rgba(255, 59, 92, 0.12)",
    },
    optionText: {
        color: "#e0e0e0",
        fontSize: 16,
        fontWeight: "500",
        flex: 1,
    },
    deleteText: {
        color: "#ff3b5c",
    },
    cancelBtn: {
        marginTop: 12,
        backgroundColor: "#2a2a2a",
        borderRadius: 14,
        paddingVertical: 14,
        alignItems: "center",
    },
    cancelText: {
        color: "#22f97e",
        fontSize: 16,
        fontWeight: "bold",
    },
});

export default LongPressOptions;
