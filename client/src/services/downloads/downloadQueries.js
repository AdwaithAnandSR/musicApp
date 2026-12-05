import {
    getDownloadedPlaylists,
    getDownloadedSongs,
} from "@services/downloads/downloadService.js";

export const fetchDownloadedPlaylistsWithStats = async () => {
    const fetchedPlaylists = await getDownloadedPlaylists();
    return Promise.all(
        fetchedPlaylists.map(async (p) => {
            const rawId = String(p.id || p._id || "");
            const pId = rawId.replace(/^local-/, "");
            const songs = await getDownloadedSongs(pId);
            return {
                ...p,
                id: pId,
                _id: pId,
                songCount: songs.length,
                sizeBytes:
                    songs.reduce((acc, s) => acc + (s.totalBytes || 0), 0) ||
                    p.sizeBytes ||
                    0,
                isLocalFolder: true,
                cover:
                    (songs && songs.length > 0
                        ? songs[0].cover || songs[0].artwork
                        : null) || p.cover,
            };
        }),
    );
};

export const formatByteSize = (bytes) => {
    if (!bytes || bytes <= 0) return "";
    if (bytes > 1024 * 1024 * 1024) {
        return (bytes / (1024 * 1024 * 1024)).toFixed(1) + " GB";
    }
    return (bytes / (1024 * 1024)).toFixed(0) + " MB";
};
