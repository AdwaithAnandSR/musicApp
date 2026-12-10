import { useEffect } from "react";
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    Alert,
    Modal,
} from "react-native";
import Animated, {
    useSharedValue,
    useAnimatedStyle,
    withSpring,
    withTiming,
    runOnJS,
} from "react-native-reanimated";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";

import { formatRecommendedArtist } from "@components/fullView/fullViewLayout.js";

import { deleteSongPermanent } from "@controllers/admin.js";
import {
    confirmAndDeleteSelectedSongs,
    removeSelectedSongsFromPlaylist,
} from "@controllers/playlists/batchSongActions.js";
import handleToggleFavourite from "@controllers/playlists/handleToggleFavourite.js";
import removeSong from "@controllers/playlists/removeSong.js";
import { deleteDownloadedSong } from "@services/downloads/downloadService.js";
import queryClient from "@services/queryClient";
import Toast from "@services/Toast.js";
import { useAppStatus, useMultiSelect } from "@store/appState.store.js";
import { usePlayer } from "@store/player.js";

const SPRING_CONFIG = {
    damping: 20,
    stiffness: 200,
    mass: 0.8,
};

const PopUpOptionsSheet = ({ options, onOpenDownloadPicker }) => {
    const isAdmin = useAppStatus((state) => state.user?.role === "admin");
    const selectedSongsCount = useMultiSelect(
        (state) => state.selectedSongs.length,
    );

    const translateY = useSharedValue(500);
    const backdropOpacity = useSharedValue(0);

    const resetPopup = () => {
        useAppStatus.getState().setPopUpOption(-1, null, null);
    };

    const close = () => {
        translateY.value = withTiming(500, { duration: 200 });
        backdropOpacity.value = withTiming(0, { duration: 200 }, () => {
            runOnJS(resetPopup)();
        });
    };

    useEffect(() => {
        translateY.value = withSpring(0, SPRING_CONFIG);
        backdropOpacity.value = withTiming(1, { duration: 250 });
    }, [backdropOpacity, translateY]);

    const sheetStyle = useAnimatedStyle(() => ({
        transform: [{ translateY: translateY.value }],
    }));

    const backdropStyle = useAnimatedStyle(() => ({
        opacity: backdropOpacity.value,
    }));

    const isFavPlaylist = options.playId === "FAVOURITES_PLAYLIST_ID";
    const isPlaylist =
        isFavPlaylist ||
        (typeof options.playId === "string" &&
            options.playId !== "HOME" &&
            options.playId !== "SEARCH" &&
            !options.playId.startsWith("SEARCH-") &&
            /^[0-9a-fA-F]{24}$/.test(options.playId));
    const count = selectedSongsCount;
    const isMultiSelecting = count > 0;
    const isLocalDownload =
        typeof options.playId === "string" &&
        options.playId.startsWith("local-");

    const handleSelect = () => {
        close();
        const targetSong = options.song || {
            id: options.songId,
            _id: options.songId,
        };
        setTimeout(() => {
            useMultiSelect.getState().updateSelectedSongs(targetSong);
        }, 250);
    };

    const handleClearSelection = () => {
        close();
        setTimeout(() => {
            useMultiSelect.getState().reset();
        }, 250);
    };

    const handleRemoveDownload = () => {
        const pId = options.playId.replace("local-", "");
        close();
        setTimeout(async () => {
            await deleteDownloadedSong(pId, options.songId);
            usePlayer.getState().removeFromQueue(options.songId, options.playId);
            Toast.show("Download removed", "success");
        }, 250);
    };

    const handleBatchRemove = () => {
        close();
        setTimeout(() => {
            removeSelectedSongsFromPlaylist({
                playlistId: options.playId,
                isFavPlaylist,
            });
        }, 250);
    };

    const handlePlayNext = () => {
        const targetSong = options.song || {
            id: options.songId,
            _id: options.songId,
        };
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch {}
        close();
        usePlayer
            .getState()
            .addToPlayNext(targetSong)
            .then((result) => {
                const title = targetSong?.title || "Track";
                Toast.show(
                    result?.added
                        ? `Playing next: ${title}`
                        : "Already queued next",
                    result?.added ? "success" : "info",
                );
            })
            .catch(() => {});
    };

    const handleDownloadSingle = () => {
        const targetSong = options.song || {
            id: options.songId,
            _id: options.songId,
        };
        close();
        setTimeout(() => onOpenDownloadPicker(targetSong), 250);
    };

    const handleBatchDelete = () => {
        close();
        setTimeout(() => {
            Haptics.impactAsync("medium");
            confirmAndDeleteSelectedSongs({
                playlistId: options.playId,
                isPlaylist,
                isFavPlaylist,
                extraInvalidateKeys: ["HOME"],
            });
        }, 250);
    };

    const handleDeletePermanent = () => {
        close();
        setTimeout(() => {
            Haptics.impactAsync("medium");
            Alert.alert(
                "Delete Song Permanently",
                "Are you sure you want to permanently delete this song from the database?",
                [
                    { text: "Cancel", style: "cancel" },
                    {
                        text: "Delete",
                        style: "destructive",
                        onPress: async () => {
                            Toast.show("Deleting Song", "pending");

                            let res = null;
                            let deleteErr = null;
                            try {
                                res = await deleteSongPermanent(
                                    options.songId,
                                );
                            } catch (err) {
                                deleteErr = err;
                            }

                            if (deleteErr) {
                                Toast.show(
                                    deleteErr?.response?.data?.message ||
                                        "Delete Failed",
                                    "error",
                                );
                                return;
                            }

                            if (res?.success) {
                                Toast.show("Song Deleted", "success");
                                usePlayer
                                    .getState()
                                    .removeFromQueue(options.songId);
                                if (isPlaylist && !isFavPlaylist) {
                                    removeSong(options);
                                }
                                queryClient.invalidateQueries({
                                    queryKey: [options.playId],
                                });
                                queryClient.invalidateQueries({
                                    queryKey: ["HOME"],
                                });
                            } else {
                                Toast.show("Delete Failed", "error");
                            }
                        },
                    },
                ],
            );
        }, 250);
    };

    const handleRemoveFromPlaylist = () => {
        close();
        setTimeout(async () => {
            if (isFavPlaylist) {
                Toast.show("Removing from Favourites...", "pending");
                await handleToggleFavourite(options.songId);
                usePlayer
                    .getState()
                    .removeFromQueue(options.songId, options.playId);
                Toast.show("Removed from Favourites", "success");
            } else {
                removeSong(options);
            }
        }, 250);
    };

    const songTitle = options.song?.title || "Options";
    const songSubtitle = formatRecommendedArtist(options.song);
    const songCover = options.song?.cover || options.song?.artwork;
    const isRecentlyList = options.playId === "6a3e689cfba948ae55682fe3";

    return (
        <Modal
            visible={true}
            transparent
            animationType="none"
            statusBarTranslucent
            onRequestClose={close}
        >
            <Animated.View
                style={[styles.backdrop, backdropStyle]}
                pointerEvents="none"
            />

            <TouchableOpacity
                style={styles.dismissArea}
                activeOpacity={1}
                onPress={close}
            >
                <Animated.View style={[styles.sheetContainer, sheetStyle]}>
                    <View
                        style={styles.sheet}
                        onStartShouldSetResponder={() => true}
                    >
                        <View style={styles.handleBar} />

                        <View style={styles.header}>
                            {songCover ? (
                                <Image
                                    source={{ uri: songCover }}
                                    contentFit="cover"
                                    style={styles.headerCover}
                                />
                            ) : (
                                <View style={styles.headerIconFallback}>
                                    <Ionicons
                                        name="musical-notes"
                                        size={20}
                                        color="#a0a0a0"
                                    />
                                </View>
                            )}
                            <View style={styles.headerTextCol}>
                                <Text style={styles.headerText} numberOfLines={1}>
                                    {songTitle}
                                </Text>
                                {!!songSubtitle && (
                                    <Text
                                        style={styles.headerSubtitle}
                                        numberOfLines={1}
                                    >
                                        {songSubtitle}
                                    </Text>
                                )}
                            </View>
                        </View>

                        <View style={styles.divider} />

                        {isMultiSelecting ? (
                            <>
                                {!isRecentlyList && isPlaylist && (
                                    <TouchableOpacity
                                        style={styles.option}
                                        activeOpacity={0.6}
                                        onPress={handleBatchRemove}
                                    >
                                        <View
                                            style={[
                                                styles.iconCircle,
                                                styles.neutralIconBg,
                                            ]}
                                        >
                                            <Ionicons
                                                name="remove-circle-outline"
                                                size={20}
                                                color="#e0e0e0"
                                            />
                                        </View>
                                        <Text style={styles.optionText}>
                                            Remove Selected ({count})
                                        </Text>
                                    </TouchableOpacity>
                                )}

                                {isAdmin && !isLocalDownload && (
                                    <TouchableOpacity
                                        style={styles.option}
                                        activeOpacity={0.6}
                                        onPress={handleBatchDelete}
                                    >
                                        <View
                                            style={[
                                                styles.iconCircle,
                                                styles.deleteIconBg,
                                            ]}
                                        >
                                            <Ionicons
                                                name="trash-outline"
                                                size={20}
                                                color="#ff3b5c"
                                            />
                                        </View>
                                        <Text
                                            style={[
                                                styles.optionText,
                                                styles.deleteText,
                                            ]}
                                        >
                                            Delete Selected ({count})
                                        </Text>
                                    </TouchableOpacity>
                                )}

                                <TouchableOpacity
                                    style={styles.option}
                                    activeOpacity={0.6}
                                    onPress={handleClearSelection}
                                >
                                    <View
                                        style={[
                                            styles.iconCircle,
                                            styles.neutralIconBg,
                                        ]}
                                    >
                                        <Ionicons
                                            name="close-outline"
                                            size={20}
                                            color="#e0e0e0"
                                        />
                                    </View>
                                    <Text style={styles.optionText}>
                                        Clear Selection
                                    </Text>
                                </TouchableOpacity>
                            </>
                        ) : (
                            <>
                                {Boolean(options.song?.url) && (
                                    <TouchableOpacity
                                        style={styles.option}
                                        activeOpacity={0.6}
                                        onPress={handlePlayNext}
                                    >
                                        <View
                                            style={[
                                                styles.iconCircle,
                                                styles.playNextIconBg,
                                            ]}
                                        >
                                            <Ionicons
                                                name="play-skip-forward-outline"
                                                size={20}
                                                color="#ffffff"
                                            />
                                        </View>
                                        <Text style={styles.optionText}>
                                            Play Next
                                        </Text>
                                    </TouchableOpacity>
                                )}

                                {!isRecentlyList && isPlaylist && (
                                    <TouchableOpacity
                                        style={styles.option}
                                        activeOpacity={0.6}
                                        onPress={handleRemoveFromPlaylist}
                                    >
                                        <View
                                            style={[
                                                styles.iconCircle,
                                                styles.neutralIconBg,
                                            ]}
                                        >
                                            <Ionicons
                                                name="remove-circle-outline"
                                                size={20}
                                                color="#e0e0e0"
                                            />
                                        </View>
                                        <Text style={styles.optionText}>
                                            Remove from Playlist
                                        </Text>
                                    </TouchableOpacity>
                                )}

                                {isLocalDownload && (
                                    <TouchableOpacity
                                        style={styles.option}
                                        activeOpacity={0.6}
                                        onPress={handleRemoveDownload}
                                    >
                                        <View
                                            style={[
                                                styles.iconCircle,
                                                styles.deleteIconBg,
                                            ]}
                                        >
                                            <Ionicons
                                                name="trash-outline"
                                                size={20}
                                                color="#ff3b5c"
                                            />
                                        </View>
                                        <Text
                                            style={[
                                                styles.optionText,
                                                styles.deleteText,
                                            ]}
                                        >
                                            Remove Download
                                        </Text>
                                    </TouchableOpacity>
                                )}

                                {isAdmin && !isLocalDownload && (
                                    <TouchableOpacity
                                        style={styles.option}
                                        activeOpacity={0.6}
                                        onPress={handleDeletePermanent}
                                    >
                                        <View
                                            style={[
                                                styles.iconCircle,
                                                styles.deleteIconBg,
                                            ]}
                                        >
                                            <Ionicons
                                                name="trash-outline"
                                                size={20}
                                                color="#ff3b5c"
                                            />
                                        </View>
                                        <Text
                                            style={[
                                                styles.optionText,
                                                styles.deleteText,
                                            ]}
                                        >
                                            Delete Song (Permanent)
                                        </Text>
                                    </TouchableOpacity>
                                )}

                                {!isLocalDownload && (
                                    <TouchableOpacity
                                        style={styles.option}
                                        activeOpacity={0.6}
                                        onPress={handleDownloadSingle}
                                    >
                                        <View
                                            style={[
                                                styles.iconCircle,
                                                styles.downloadIconBg,
                                            ]}
                                        >
                                            <Ionicons
                                                name="download-outline"
                                                size={20}
                                                color="#22f97e"
                                            />
                                        </View>
                                        <Text style={styles.optionText}>
                                            Download Song
                                        </Text>
                                    </TouchableOpacity>
                                )}

                                <TouchableOpacity
                                    style={styles.option}
                                    activeOpacity={0.6}
                                    onPress={handleSelect}
                                >
                                    <View
                                        style={[
                                            styles.iconCircle,
                                            styles.neutralIconBg,
                                        ]}
                                    >
                                        <Ionicons
                                            name="checkmark-circle-outline"
                                            size={20}
                                            color="#e0e0e0"
                                        />
                                    </View>
                                    <Text style={styles.optionText}>
                                        Select Songs
                                    </Text>
                                </TouchableOpacity>
                            </>
                        )}

                        <TouchableOpacity
                            style={styles.cancelBtn}
                            activeOpacity={0.7}
                            onPress={close}
                        >
                            <Text style={styles.cancelText}>Cancel</Text>
                        </TouchableOpacity>
                    </View>
                </Animated.View>
            </TouchableOpacity>
        </Modal>
    );
};

const styles = StyleSheet.create({
    backdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: "rgba(0, 0, 0, 0.4)",
    },
    dismissArea: {
        flex: 1,
        justifyContent: "flex-end",
    },
    sheetContainer: {},
    sheet: {
        backgroundColor: "#1a1a1a",
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        paddingTop: 10,
        paddingBottom: 40,
        paddingHorizontal: 20,
    },
    handleBar: {
        width: 40,
        height: 4,
        borderRadius: 2,
        backgroundColor: "#555",
        alignSelf: "center",
        marginBottom: 16,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingBottom: 14,
    },
    headerCover: {
        width: 42,
        height: 42,
        borderRadius: 10,
        backgroundColor: "#262626",
    },
    headerIconFallback: {
        width: 42,
        height: 42,
        borderRadius: 10,
        backgroundColor: "#262626",
        alignItems: "center",
        justifyContent: "center",
    },
    headerTextCol: {
        flex: 1,
        gap: 2,
    },
    headerText: {
        color: "#ffffff",
        fontSize: 16,
        fontWeight: "700",
    },
    headerSubtitle: {
        color: "#94a3b8",
        fontSize: 12.5,
        fontWeight: "500",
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
    neutralIconBg: {
        backgroundColor: "rgba(255, 255, 255, 0.1)",
    },
    playNextIconBg: {
        backgroundColor: "rgba(255, 255, 255, 0.16)",
    },
    downloadIconBg: {
        backgroundColor: "rgba(34, 249, 126, 0.15)",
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

export default PopUpOptionsSheet;
