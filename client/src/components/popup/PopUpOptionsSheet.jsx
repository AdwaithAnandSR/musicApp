import { useRef } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Alert } from "react-native";
import { BottomSheetView } from "@expo/ui/community/bottom-sheet";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";

import ExpoBottomSheet from "@components/ExpoBottomSheet.jsx";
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

const SheetOptionRow = ({
    iconName,
    iconColor,
    iconBgStyle,
    label,
    destructive = false,
    onPress,
}) => (
    <TouchableOpacity
        style={styles.option}
        activeOpacity={0.6}
        onPress={onPress}
    >
        <View style={[styles.iconCircle, iconBgStyle]}>
            <Ionicons name={iconName} size={20} color={iconColor} />
        </View>
        <Text style={[styles.optionText, destructive && styles.deleteText]}>
            {label}
        </Text>
    </TouchableOpacity>
);

const PopUpOptionsSheet = ({ options, onOpenDownloadPicker }) => {
    const isAdmin = useAppStatus((state) => state.user?.role === "admin");
    const selectedSongsCount = useMultiSelect(
        (state) => state.selectedSongs.length,
    );
    const sheetRef = useRef(null);

    const resetPopup = () => {
        useAppStatus.getState().setPopUpOption(-1, null, null);
    };

    const close = (afterClose) => {
        sheetRef.current?.close(afterClose);
    };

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

    const buildTargetSong = () =>
        options.song || {
            id: options.songId,
            _id: options.songId,
        };

    const handleSelect = () => {
        const targetSong = buildTargetSong();
        close(() => {
            useMultiSelect.getState().updateSelectedSongs(targetSong);
        });
    };

    const handleClearSelection = () => {
        close(() => {
            useMultiSelect.getState().reset();
        });
    };

    const handleRemoveDownload = () => {
        const pId = options.playId.replace("local-", "");
        close(async () => {
            await deleteDownloadedSong(pId, options.songId);
            usePlayer.getState().removeFromQueue(options.songId, options.playId);
            Toast.show("Download removed", "success");
        });
    };

    const handleBatchRemove = () => {
        close(() => {
            removeSelectedSongsFromPlaylist({
                playlistId: options.playId,
                isFavPlaylist,
            });
        });
    };

    const handlePlayNext = () => {
        const targetSong = buildTargetSong();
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
        const targetSong = buildTargetSong();
        close(() => onOpenDownloadPicker(targetSong));
    };

    const handleBatchDelete = () => {
        close(() => {
            Haptics.impactAsync("medium");
            confirmAndDeleteSelectedSongs({
                playlistId: options.playId,
                isPlaylist,
                isFavPlaylist,
                extraInvalidateKeys: ["HOME"],
            });
        });
    };

    const handleDeletePermanent = () => {
        close(() => {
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
        });
    };

    const handleRemoveFromPlaylist = () => {
        close(async () => {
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
        });
    };

    const songTitle = options.song?.title || "Options";
    const songSubtitle = formatRecommendedArtist(options.song);
    const songCover = options.song?.cover || options.song?.artwork;
    const isRecentlyList = options.playId === "6a3e689cfba948ae55682fe3";

    return (
        <ExpoBottomSheet
            ref={sheetRef}
            visible={true}
            onClose={resetPopup}
        >
            <BottomSheetView style={styles.sheet}>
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
                            <SheetOptionRow
                                iconName="remove-circle-outline"
                                iconColor="#e0e0e0"
                                iconBgStyle={styles.neutralIconBg}
                                label={`Remove Selected (${count})`}
                                onPress={handleBatchRemove}
                            />
                        )}

                        {isAdmin && !isLocalDownload && (
                            <SheetOptionRow
                                iconName="trash-outline"
                                iconColor="#ff3b5c"
                                iconBgStyle={styles.deleteIconBg}
                                label={`Delete Selected (${count})`}
                                destructive
                                onPress={handleBatchDelete}
                            />
                        )}

                        <SheetOptionRow
                            iconName="close-outline"
                            iconColor="#e0e0e0"
                            iconBgStyle={styles.neutralIconBg}
                            label="Clear Selection"
                            onPress={handleClearSelection}
                        />
                    </>
                ) : (
                    <>
                        {Boolean(options.song?.url) && (
                            <SheetOptionRow
                                iconName="play-skip-forward-outline"
                                iconColor="#ffffff"
                                iconBgStyle={styles.playNextIconBg}
                                label="Play Next"
                                onPress={handlePlayNext}
                            />
                        )}

                        {!isRecentlyList && isPlaylist && (
                            <SheetOptionRow
                                iconName="remove-circle-outline"
                                iconColor="#e0e0e0"
                                iconBgStyle={styles.neutralIconBg}
                                label="Remove from Playlist"
                                onPress={handleRemoveFromPlaylist}
                            />
                        )}

                        {isLocalDownload && (
                            <SheetOptionRow
                                iconName="trash-outline"
                                iconColor="#ff3b5c"
                                iconBgStyle={styles.deleteIconBg}
                                label="Remove Download"
                                destructive
                                onPress={handleRemoveDownload}
                            />
                        )}

                        {isAdmin && !isLocalDownload && (
                            <SheetOptionRow
                                iconName="trash-outline"
                                iconColor="#ff3b5c"
                                iconBgStyle={styles.deleteIconBg}
                                label="Delete Song (Permanent)"
                                destructive
                                onPress={handleDeletePermanent}
                            />
                        )}

                        {!isLocalDownload && (
                            <SheetOptionRow
                                iconName="download-outline"
                                iconColor="#22f97e"
                                iconBgStyle={styles.downloadIconBg}
                                label="Download Song"
                                onPress={handleDownloadSingle}
                            />
                        )}

                        <SheetOptionRow
                            iconName="checkmark-circle-outline"
                            iconColor="#e0e0e0"
                            iconBgStyle={styles.neutralIconBg}
                            label="Select Songs"
                            onPress={handleSelect}
                        />
                    </>
                )}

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
