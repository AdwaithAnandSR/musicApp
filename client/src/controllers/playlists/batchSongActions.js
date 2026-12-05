import { Alert } from "react-native";

import { deleteSongsPermanentBatch } from "@controllers/admin.js";
import handleToggleFavourite from "@controllers/playlists/handleToggleFavourite.js";
import { removeSongsBatch } from "@controllers/playlists/removeSong.js";
import queryClient from "@services/queryClient";
import Toast from "@services/Toast.js";
import { useMultiSelect } from "@store/appState.store.js";
import { usePlayer } from "@store/player.js";

const getSelectedSongIds = () =>
    useMultiSelect
        .getState()
        .selectedSongs.map((s) => s.id || s._id)
        .filter(Boolean);

export const removeSelectedSongsFromPlaylist = async ({
    playlistId,
    isFavPlaylist = false,
}) => {
    const songIds = getSelectedSongIds();
    if (!songIds.length) return;

    useMultiSelect.getState().reset();

    if (isFavPlaylist) {
        Toast.show("Removing Songs...", "pending");
        for (const sid of songIds) {
            await handleToggleFavourite(sid);
        }
        usePlayer.getState().removeFromQueue(songIds, "FAVOURITES_PLAYLIST_ID");
        Toast.show("Removed from Favourites", "success");
        return;
    }

    await removeSongsBatch({ playlistId, songIds });
};

export const confirmAndDeleteSelectedSongs = ({
    playlistId,
    isPlaylist = false,
    isFavPlaylist = false,
    extraInvalidateKeys = [],
}) => {
    const songIds = getSelectedSongIds();
    if (!songIds.length) return;

    Alert.alert(
        `Delete ${songIds.length} Songs`,
        `Are you sure you want to permanently delete ${songIds.length} selected song(s) from the database?`,
        [
            { text: "Cancel", style: "cancel" },
            {
                text: "Delete All",
                style: "destructive",
                onPress: async () => {
                    useMultiSelect.getState().reset();
                    Toast.show("Deleting Songs", "pending");

                    try {
                        const res = await deleteSongsPermanentBatch(songIds);
                        if (res?.success) {
                            Toast.show("Songs Deleted", "success");
                            usePlayer.getState().removeFromQueue(songIds);
                            if (isPlaylist && !isFavPlaylist && playlistId) {
                                await removeSongsBatch({ playlistId, songIds });
                            }
                            if (playlistId) {
                                queryClient.invalidateQueries({
                                    queryKey: [playlistId],
                                });
                            }
                            queryClient.invalidateQueries({
                                queryKey: ["HOME"],
                            });
                            for (const key of extraInvalidateKeys) {
                                const queryKey = Array.isArray(key)
                                    ? key
                                    : [key];
                                if (
                                    queryKey.length === 1 &&
                                    (queryKey[0] === "HOME" ||
                                        queryKey[0] === playlistId)
                                ) {
                                    continue;
                                }
                                queryClient.invalidateQueries({ queryKey });
                            }
                        } else {
                            Toast.show("Delete Failed", "error");
                        }
                    } catch (err) {
                        Toast.show(
                            err?.response?.data?.message || "Delete Failed",
                            "error",
                        );
                    }
                },
            },
        ],
    );
};
