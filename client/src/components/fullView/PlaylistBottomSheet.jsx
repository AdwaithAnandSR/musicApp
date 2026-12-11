import { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, Dimensions, TouchableOpacity } from "react-native";
import {
    BottomSheetScrollView,
    BottomSheetView,
} from "@expo/ui/community/bottom-sheet";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import ExpoBottomSheet from "@components/ExpoBottomSheet.jsx";
import { usePlayer } from "@store/player.js";
import queryClient from "@services/queryClient";
import addSongsToPlaylist from "@controllers/playlists/addSongsToPlaylist.js";
import { filterAddablePlaylists } from "@utils/playlistUtils.js";

const { height: vh, width: vw } = Dimensions.get("window");

const MenuItem = ({ label, onPress }) => (
    <TouchableOpacity
        onPress={onPress}
        style={styles.menuItem}
        activeOpacity={0.7}
    >
        <View style={styles.iconContainer}>
            <Ionicons name="musical-notes" size={24} color="#fff" />
        </View>
        <Text style={styles.menuText} numberOfLines={1}>
            {label}
        </Text>
    </TouchableOpacity>
);

const arePlaylistListsEqual = (prevList, nextList) => {
    if (prevList.length !== nextList.length) return false;
    for (let i = 0; i < prevList.length; i += 1) {
        const a = prevList[i];
        const b = nextList[i];
        if ((a?._id || a?.id) !== (b?._id || b?.id) || a?.name !== b?.name) {
            return false;
        }
    }
    return true;
};

const PlaylistSheetContent = ({ visible, onSelect }) => {
    const [playlists, setPlaylists] = useState(() =>
        filterAddablePlaylists(queryClient),
    );

    useEffect(() => {
        const syncPlaylists = () => {
            const next = filterAddablePlaylists(queryClient);
            setPlaylists((prev) =>
                arePlaylistListsEqual(prev, next) ? prev : next,
            );
        };

        syncPlaylists();
        const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
            const key = event?.query?.queryKey;
            if (!Array.isArray(key) || key[0] !== "playlists") return;
            syncPlaylists();
        });
        return unsubscribe;
    }, [visible]);

    return (
        <>
            <View style={styles.headerContainer}>
                <Text style={styles.headerTitle}>Add to Playlist</Text>
            </View>
            <BottomSheetScrollView
                style={styles.scrollContainer}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                bounces={true}
            >
                {playlists.length > 0 ? (
                    playlists.map((item, index) => (
                        <MenuItem
                            key={item._id || item.id || `${index}`}
                            label={item.name}
                            onPress={() => onSelect(item)}
                        />
                    ))
                ) : (
                    <Text style={styles.emptyText}>No playlists found</Text>
                )}
            </BottomSheetScrollView>
        </>
    );
};

const PlaylistBottomSheet = ({ visible, onClose }) => {
    const sheetRef = useRef(null);

    const handleAdd = (item) => {
        addSongsToPlaylist({
            id: item._id || item.id,
            selectedSongs: [usePlayer.getState().currentTrack],
            reset: () => sheetRef.current?.close(),
        });
    };

    return (
        <ExpoBottomSheet
            ref={sheetRef}
            visible={visible}
            onClose={onClose}
        >
            <BottomSheetView style={styles.bottomSheet}>
                <PlaylistSheetContent visible={visible} onSelect={handleAdd} />
            </BottomSheetView>
        </ExpoBottomSheet>
    );
};

const styles = StyleSheet.create({
    bottomSheet: {
        paddingTop: 4,
        paddingBottom: 20,
        paddingHorizontal: vw * 0.05,
    },
    headerContainer: {
        alignItems: "center",
        paddingBottom: 16,
        borderBottomWidth: 1,
        borderBottomColor: "rgba(255, 255, 255, 0.08)",
        marginBottom: 16,
    },
    headerTitle: {
        color: "white",
        fontSize: 18,
        fontWeight: "700",
        letterSpacing: 0.3,
    },
    scrollContainer: {
        maxHeight: Math.round(vh * 0.55),
    },
    menuItem: {
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginBottom: 12,
        backgroundColor: "rgba(255, 255, 255, 0.05)",
        borderRadius: 16,
    },
    iconContainer: {
        width: 48,
        height: 48,
        borderRadius: 12,
        backgroundColor: "rgba(255, 255, 255, 0.08)",
        justifyContent: "center",
        alignItems: "center",
        marginRight: 16,
    },
    menuText: {
        color: "#f8fafc",
        fontWeight: "600",
        fontSize: 16,
        flex: 1,
    },
    emptyText: {
        color: "#94a3b8",
        fontSize: 15,
        textAlign: "center",
        paddingVertical: 40,
        fontWeight: "500",
    },
});

export default PlaylistBottomSheet;
