import axios from "@services/axios";
import Toast from "@services/Toast.js";
import queryClient from "@services/queryClient";
import { usePlayer } from "@store/player";

const performToggleFavourite = async (songId) => {
    if (!songId) return;

    try {
        const res = await axios.post("/playlist/toggleFavourite", { songId });

        if (res.status === 200) {
            // Toast.show(res.data.message, "success");
            
            const isFav = res.data.isFav;

            // Invalidate favourites playlist if active to refetch sorting/additions
            queryClient.invalidateQueries({ queryKey: ["FAVOURITES_PLAYLIST_ID"] });
            
            // Update the song in the currently playing playlist's cache only
            const currentPlaylistId = usePlayer.getState().currentPlaylistId;
            const targetKeys = currentPlaylistId ? [currentPlaylistId] : [];

            queryClient.setQueriesData(
                {
                    predicate: (query) => {
                        const key = query.queryKey;
                        if (!key || !key.length) return false;
                        // Match queries whose first key segment is the current playlist
                        return targetKeys.some(k => key[0] === k);
                    }
                },
                (oldData) => {
                    if (!oldData || !oldData.pages) return oldData;
                    return {
                        ...oldData,
                        pages: oldData.pages.map(page => {
                            if (!page.musics) return page;
                            let changed = false;
                            const newMusics = page.musics.map(m => {
                                if ((m._id || m.id) === songId && m.isFav !== isFav) {
                                    changed = true;
                                    return { ...m, isFav };
                                }
                                return m;
                            });
                            return changed ? { ...page, musics: newMusics } : page;
                        })
                    };
                }
            );

            // Update queue and currentTrack in player store
            usePlayer.setState((state) => {
                const newQueue = state.queue.map(m =>
                    (m._id || m.id) === songId ? { ...m, isFav } : m
                );
                const currentId = state.currentTrack
                    ? (state.currentTrack._id || state.currentTrack.id)
                    : null;
                const newCurrentTrack =
                    currentId === songId
                        ? { ...state.currentTrack, isFav }
                        : state.currentTrack;
                return {
                    queue: newQueue,
                    currentTrack: newCurrentTrack
                };
            });

            return isFav;
        }
    } catch (error) {
        console.error("Toggle favourite error:", error);
        Toast.show("Failed to update favourite", "error");
    }
    return null;
};

const pendingToggles = new Map();

const handleToggleFavourite = async (songId) => {
    if (!songId) return;

    const previous = pendingToggles.get(songId);
    const request = previous
        ? previous.catch(() => null).then(() => performToggleFavourite(songId))
        : performToggleFavourite(songId);
    pendingToggles.set(songId, request);

    try {
        return await request;
    } finally {
        if (pendingToggles.get(songId) === request) {
            pendingToggles.delete(songId);
        }
    }
};

export default handleToggleFavourite;
