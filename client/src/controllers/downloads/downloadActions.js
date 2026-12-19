import Toast from "@services/Toast.js";
import {
    downloadPlaylistSongs,
    getDownloadedSongs,
} from "@services/downloads/downloadService.js";
import { useDownloadStatus, useMultiSelect } from "@store/appState.store.js";

export const resolveLocalPlaylistTarget = ({
    playlistName = "",
    currentPlaylistId,
    currentPlaylistTitle,
    currentSelectedPlaylist,
}) => {
    const safePlaylistName = (playlistName || "").trim() || "My Downloads";
    const matchedTitle = currentPlaylistTitle || currentSelectedPlaylist?.name;
    let resolvedId = null;

    if (matchedTitle && safePlaylistName === matchedTitle) {
        const rawId =
            currentPlaylistId ??
            currentSelectedPlaylist?._id ??
            currentSelectedPlaylist?.id;
        if (rawId != null) {
            resolvedId = String(rawId).replace(/^local-/, "");
        }
    }

    if (!resolvedId) {
        resolvedId =
            safePlaylistName === "My Downloads"
                ? "local_my_downloads"
                : "local_" +
                  safePlaylistName.replace(/[^a-zA-Z0-9]/g, "_").toLowerCase();
    }

    return {
        id: resolvedId,
        name: safePlaylistName,
        cover: currentSelectedPlaylist?.cover || null,
    };
};

export const downloadSongsToTarget = async ({
    playlistTarget,
    songs,
    concurrency = 1,
    downloadVideo = false,
    resetSelection = false,
}) => {
    const targetSongs = Array.isArray(songs) ? [...songs] : [];
    if (resetSelection) {
        useMultiSelect.getState().reset();
    }
    if (!targetSongs.length) return;

    Toast.show(
        targetSongs.length === 1
            ? "Downloading song..."
            : `Downloading ${targetSongs.length} songs...`,
        "pending",
    );

    try {
        await downloadPlaylistSongs(
            playlistTarget,
            targetSongs,
            concurrency,
            null,
            downloadVideo,
        );
        Toast.show("Download Complete!", "success");
    } catch (_e) {
        Toast.show("Download Failed", "error");
    }
};

export const downloadPendingPlaylistSongs = async ({
    computedPlaylistId,
    playlistName,
    description,
    artistName,
    cover = null,
    songs,
    numSongs,
    concurrency = 1,
    downloadVideo = false,
}) => {
    if (!songs || songs.length === 0) {
        Toast.show("No songs to download", "error");
        return;
    }

    try {
        const downloadedSongs = await getDownloadedSongs(computedPlaylistId);
        const downloadedIds = new Set(
            downloadedSongs.map((s) => s.id || s._id),
        );
        const downloadingTasks = useDownloadStatus.getState().downloadTasks;

        const pendingSongs = songs.filter((s) => {
            const sId = s.id || s._id;
            return (
                !downloadedIds.has(sId) &&
                !downloadingTasks[`${computedPlaylistId}:${sId}`]
            );
        });

        if (pendingSongs.length === 0) {
            Toast.show("All songs already downloaded", "info");
            return;
        }

        const playlistToSave = {
            id: computedPlaylistId,
            _id: computedPlaylistId,
            name: playlistName,
            cover: cover || null,
            desc: description,
            artistName,
        };

        const songsToDownload =
            typeof numSongs === "number"
                ? pendingSongs.slice(0, numSongs)
                : pendingSongs;

        await downloadPlaylistSongs(
            playlistToSave,
            songsToDownload,
            concurrency,
            () => {},
            downloadVideo,
        );
        Toast.show("Download Complete!", "success");
    } catch (_error) {
        Toast.show("Download Failed", "error");
    }
};
