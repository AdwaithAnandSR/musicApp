import { useState, useEffect } from "react";
import {
    View,
    Text,
    StyleSheet,
    Dimensions,
    TouchableOpacity,
    Pressable,
    BackHandler
} from "react-native";
import Animated, {
    useAnimatedStyle,
    withTiming,
    useAnimatedReaction,
    interpolate,
    Extrapolation
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { ScrollView } from "react-native-gesture-handler";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import { usePlayer } from "@store/player.js";
import queryClient from "@services/queryClient";
import addSongsToPlaylist from "@controllers/playlists/addSongsToPlaylist.js";
import { filterAddablePlaylists } from "@utils/playlistUtils.js";

const { height: vh, width: vw } = Dimensions.get("window");

const PLAYLIST_CLOSED_Y = vh * 0.7;
const OPEN_THRESHOLD = vh * 0.65;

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

const PlaylistSheetBackdrop = ({ playlistTranslateY, onClose }) => {
    const [isOpen, setIsOpen] = useState(false);

    useAnimatedReaction(
        () => playlistTranslateY.get() < OPEN_THRESHOLD,
        (isOpenNow, wasOpen) => {
            if (isOpenNow !== wasOpen) {
                scheduleOnRN(setIsOpen, isOpenNow);
            }
        }
    );

    const backdropStyle = useAnimatedStyle(() => ({
        opacity: interpolate(
            playlistTranslateY.get(),
            [0, PLAYLIST_CLOSED_Y],
            [0.6, 0],
            Extrapolation.CLAMP
        )
    }));

    useEffect(() => {
        if (!isOpen) return;
        const onBackPress = () => {
            onClose();
            return true;
        };

        const subscription = BackHandler.addEventListener(
            "hardwareBackPress",
            onBackPress
        );
        return () => subscription.remove();
    }, [isOpen, onClose]);

    return (
        <Animated.View
            pointerEvents={isOpen ? "auto" : "none"}
            style={[styles.backdrop, backdropStyle]}
        >
            <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        </Animated.View>
    );
};

const PlaylistSheetContent = ({ onSelect }) => {
    const [playlists, setPlaylists] = useState(() =>
        filterAddablePlaylists(queryClient)
    );

    useEffect(() => {
        const syncPlaylists = () => {
            const next = filterAddablePlaylists(queryClient);
            setPlaylists(prev =>
                arePlaylistListsEqual(prev, next) ? prev : next
            );
        };

        syncPlaylists();
        const unsubscribe = queryClient.getQueryCache().subscribe(event => {
            const key = event?.query?.queryKey;
            if (!Array.isArray(key) || key[0] !== "playlists") return;
            syncPlaylists();
        });
        return unsubscribe;
    }, []);

    return (
        <>
            <View style={styles.handleContainer}>
                <View style={styles.handle} />
                <Text style={styles.headerTitle}>Add to Playlist</Text>
            </View>
            <ScrollView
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
            </ScrollView>
        </>
    );
};

const PlaylistBottomSheet = ({ playlistTranslateY, closeSheet }) => {
    const animatedStyle = useAnimatedStyle(() => ({
        transform: [{ translateY: playlistTranslateY.get() }]
    }));

    const handleClose = () => {
        playlistTranslateY.set(
            withTiming(
                PLAYLIST_CLOSED_Y,
                { duration: 200 },
                finished => {
                    if (finished && closeSheet) {
                        scheduleOnRN(closeSheet);
                    }
                }
            )
        );
    };

    const handleAdd = item => {
        addSongsToPlaylist({
            id: item._id || item.id,
            selectedSongs: [usePlayer.getState().currentTrack],
            reset: handleClose
        });
    };

    return (
        <>
            <PlaylistSheetBackdrop
                playlistTranslateY={playlistTranslateY}
                onClose={handleClose}
            />
            <Animated.View style={[styles.bottomSheet, animatedStyle]}>
                <PlaylistSheetContent onSelect={handleAdd} />
            </Animated.View>
        </>
    );
};

const styles = StyleSheet.create({
    backdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: "black",
        zIndex: 90
    },
    bottomSheet: {
        position: "absolute",
        bottom: 0,
        left: 0,
        right: 0,
        height: PLAYLIST_CLOSED_Y,
        backgroundColor: "#000000e0",
        borderTopLeftRadius: 32,
        borderTopRightRadius: 32,
        paddingTop: 16,
        paddingHorizontal: vw * 0.05,
        zIndex: 100
    },
    handleContainer: {
        alignItems: "center",
        paddingBottom: 24,
        borderBottomWidth: 1,
        borderBottomColor: "rgba(255, 255, 255, 0.05)",
        marginBottom: 16
    },
    handle: {
        width: 48,
        height: 5,
        backgroundColor: "rgba(255, 255, 255, 0.2)",
        borderRadius: 3,
        marginBottom: 16
    },
    headerTitle: {
        color: "white",
        fontSize: 18,
        fontWeight: "700",
        letterSpacing: 0.3
    },
    scrollContainer: {
        flex: 1
    },
    menuItem: {
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginBottom: 12,
        backgroundColor: "rgba(255, 255, 255, 0.05)",
        borderRadius: 16
    },
    iconContainer: {
        width: 48,
        height: 48,
        borderRadius: 12,
        backgroundColor: "rgba(255, 255, 255, 0.08)",
        justifyContent: "center",
        alignItems: "center",
        marginRight: 16
    },
    menuText: {
        color: "#f8fafc",
        fontWeight: "600",
        fontSize: 16,
        flex: 1
    },
    emptyText: {
        color: "#94a3b8",
        fontSize: 15,
        textAlign: "center",
        paddingVertical: 40,
        fontWeight: "500"
    }
});

export default PlaylistBottomSheet;
