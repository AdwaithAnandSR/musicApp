import { create } from "zustand";
import { getUser, setUser, removeUser } from "@services/storage";

// Note: isAuthenticated intentionally starts as false.
// index.jsx validates the stored token against /users/me on every launch,
// which is required to detect single-device invalidation.
export const useAppStatus = create(set => ({
    user: getUser() ?? {},
    isAuthenticated: false,
    currentSelectedPlaylist: {},
    popUpOption: {
        y: -1,
        songId: null,
        playId: null
    },

    updateUser: user => {
        setUser(user);
        set({ user });
    },

    removeUser: () => {
        removeUser();
        set({ user: {} });
    },

    setIsAuthenticated: val => set(() => ({ isAuthenticated: val })),
    setCurrentSelectedPlaylist: playlist =>
        set({ currentSelectedPlaylist: playlist }),
    setPopUpOption: (y, songId, playId, song = null) =>
        set({ popUpOption: { y, songId, playId, song } })
}));

export const useMultiSelect = create((set, get) => ({
    selectedSongs: [],
    selectedIds: {},
    reset: () => set(() => ({ selectedSongs: [], selectedIds: {} })),
    updateSelectedSongs: item => {
        if (!item) return;
        const itemId = item.id || item._id;
        if (!itemId) return;
        set(state => {
            if (state.selectedIds[itemId]) {
                const { [itemId]: _, ...restIds } = state.selectedIds;
                return {
                    selectedSongs: state.selectedSongs.filter(
                        i => (i.id || i._id) !== itemId
                    ),
                    selectedIds: restIds
                };
            }
            return {
                selectedSongs: [...state.selectedSongs, item],
                selectedIds: {
                    ...state.selectedIds,
                    [itemId]: true
                }
            };
        });
    }
}));

export const useStatus = create(set => ({
    showLyrics1: false,
    showLyrics2: false,
    showSyncedLyric: false,
    currentLyricIndex: -1,
    isFullViewOpen: false,

    setCurrentLyricIndex: index => set({ currentLyricIndex: index }),
    setFullViewOpen: isOpen => set({ isFullViewOpen: isOpen }),
    setShowLyrics1: () =>
        set(state => {
            const next1 = !state.showLyrics1;
            return {
                showLyrics1: next1,
                showLyrics2: false,
                showSyncedLyric: next1 ? state.showSyncedLyric : false
            };
        }),
    setShowLyrics2: () =>
        set(state => {
            const next2 = !state.showLyrics2;
            return {
                showLyrics2: next2,
                showLyrics1: false,
                showSyncedLyric: false
            };
        }),
    setShowSyncedLyric: () =>
        set(state => {
            const nextSync = !state.showSyncedLyric;
            return {
                showSyncedLyric: nextSync,
                showLyrics1: nextSync ? true : state.showLyrics1,
                showLyrics2: false
            };
        }),
    resetShowLyrics: () =>
        set(() => ({
            showLyrics1: false,
            showLyrics2: false,
            showSyncedLyric: false,
            currentLyricIndex: -1
        }))
}));

export const useDownloadStatus = create((set, get) => ({
    downloadingPlaylists: {}, // map of playlistId to array of songs with progress
    downloadTasks: {}, // map of songId to File.DownloadTask (transient, not in state really, but we can store it or keep it in service)
    downloadVersion: 0,
    bumpDownloadVersion: () => set(state => ({ downloadVersion: state.downloadVersion + 1 })),
    
    // We keep downloadingSongs for O(1) status lookup in ListItem
    downloadingSongs: {}, 

    setDownloadingPlaylist: (playlistId, songs) =>
        set(state => {
            // Only update if there are actually songs to add to avoid unnecessary reference changes
            if (!songs || songs.length === 0) return state;
            
            // Add initial status fields to songs
            const songsWithState = songs.map(song => ({
                ...song,
                progress: 0,
                bytesWritten: 0,
                totalBytes: 0,
                status: 'pending'
            }));

            const existingSongs = state.downloadingPlaylists[playlistId] || [];
            
            // Avoid adding duplicates
            const newSongsFiltered = songsWithState.filter(
                newSong => !existingSongs.find(es => (es.id || es._id) === (newSong.id || newSong._id))
            );
            if (newSongsFiltered.length === 0) return state;
            
            const newDownloadingSongs = { ...state.downloadingSongs };
            newSongsFiltered.forEach(song => {
                newDownloadingSongs[song.id || song._id] = { status: 'pending', progress: 0 };
            });

            return {
                downloadingPlaylists: {
                    ...state.downloadingPlaylists,
                    [playlistId]: [...existingSongs, ...newSongsFiltered]
                },
                downloadingSongs: newDownloadingSongs
            };
        }),

    updateSongProgress: (playlistId, songId, progressData) =>
        set(state => {
            const playlistSongs = state.downloadingPlaylists[playlistId];
            if (!playlistSongs) return state;

            // Keep downloadingPlaylists immutable; live progress/status lives exclusively in downloadingSongs.
            const nextStatus = progressData?.status || 'downloading';
            const nextProgress = progressData?.progress || 0;
            const prev = state.downloadingSongs[songId];
            if (prev?.status === nextStatus && prev?.progress === nextProgress) {
                return state;
            }

            return {
                downloadingSongs: {
                    ...state.downloadingSongs,
                    [songId]: {
                        status: nextStatus,
                        progress: nextProgress
                    }
                }
            };
        }),

    removeDownloadingPlaylistSong: (playlistId, songId) =>
        set(state => {
            const playlistSongs = state.downloadingPlaylists[playlistId];
            if (!playlistSongs) return state;
            
            const newPlaylistSongs = playlistSongs.filter(s => (s.id || s._id) !== songId);
            if (
                newPlaylistSongs.length === playlistSongs.length &&
                !(songId in state.downloadingSongs)
            ) {
                return state;
            }
            
            const { [songId]: _, ...restDownloadingSongs } = state.downloadingSongs;

            return {
                downloadingPlaylists: {
                    ...state.downloadingPlaylists,
                    [playlistId]: newPlaylistSongs
                },
                downloadingSongs: restDownloadingSongs
            };
        }),
        
    setDownloadingSong: (songId, status) =>
        set(state => {
            const nextProgress = state.downloadingSongs[songId]?.progress || 0;
            if (
                state.downloadingSongs[songId]?.status === status &&
                state.downloadingSongs[songId]?.progress === nextProgress
            ) {
                return state;
            }
            return {
                downloadingSongs: {
                    ...state.downloadingSongs,
                    [songId]: {
                        status,
                        progress: nextProgress
                    }
                }
            };
        }),
        
    removeDownloadingSong: (songId) =>
        set(state => {
            if (!(songId in state.downloadingSongs)) return state;
            const { [songId]: _, ...rest } = state.downloadingSongs;
            return { downloadingSongs: rest };
        })
}));
