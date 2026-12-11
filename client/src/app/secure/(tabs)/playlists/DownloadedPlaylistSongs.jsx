import React, { useState, useRef, useEffect, useCallback } from 'react';
import { View, StyleSheet, Animated, Alert } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams, router, useFocusEffect } from 'expo-router';
import {
    Host,
    DockedSearchBar,
    Text as ComposeText
} from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";

import Header from "@components/ListHeader.jsx";
import ListFeedbackState from "@components/ListFeedbackState.jsx";
import ListItem from "@components/ListItem.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";
import { getDownloadedSongs, deleteDownloadedPlaylist } from "@services/downloads/downloadService.js";
import { usePlayer } from "@store/player.js";
import { useAppStatus, useDownloadStatus } from "@store/appState.store.js";
import { filterSongsByQuery } from "@utils/playlistUtils.js";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);
const HEADER_HEIGHT = 250;
const EMPTY_ARRAY = [];

const DownloadedPlaylistSongs = () => {
    const [scrollY] = useState(() => new Animated.Value(0));
    const flashListRef = useRef();
    const params = useLocalSearchParams();
    const currentSelectedPlaylist = useAppStatus(state => state.currentSelectedPlaylist);
    const rawPlaylistId = String(params.playlistId || currentSelectedPlaylist?._id || currentSelectedPlaylist?.id || "");
    const playlistId = rawPlaylistId.replace(/^local-/, "");
    const playlistName = params.playlistName || currentSelectedPlaylist?.name || "Downloaded Playlist";
    const [downloadedSongsState, setDownloadedSongsState] = useState([]);

    const [debouncedSearch, setDebouncedSearch] = useState("");
    const searchTimeout = useRef(null);

    // Progress updates keep this array reference stable. Only add/remove
    // operations replace it, so this subscription ignores progress ticks.
    const downloadingPlaylistSongs = useDownloadStatus(
        state => state.downloadingPlaylists[playlistId] || state.downloadingPlaylists[`local-${playlistId}`] || EMPTY_ARRAY
    );

    const [syncedDownloading, setSyncedDownloading] = useState(downloadingPlaylistSongs);
    const loadPromiseRef = useRef(null);

    const loadSongs = () => {
        if (!playlistId) return Promise.resolve();
        if (loadPromiseRef.current?.playlistId === playlistId) {
            return loadPromiseRef.current.promise;
        }

        const request = { playlistId, promise: null };
        request.promise = (async () => {
            const fetched = await getDownloadedSongs(playlistId);
            if (loadPromiseRef.current === request) {
                setDownloadedSongsState(fetched);
            }
        })();
        loadPromiseRef.current = request;

        const clearRequest = () => {
            if (loadPromiseRef.current === request) {
                loadPromiseRef.current = null;
            }
        };
        request.promise.then(clearRequest, clearRequest);
        return request.promise;
    };

    const downloadVersion = useDownloadStatus(state => state.downloadVersion);
    const lastSyncRef = useRef({ downloadVersion, playlistId });

    useEffect(() => {
        if (
            lastSyncRef.current.downloadVersion === downloadVersion &&
            lastSyncRef.current.playlistId === playlistId
        ) {
            return;
        }
        lastSyncRef.current = { downloadVersion, playlistId };
        loadSongs();
    }, [downloadVersion, playlistId]);

    useEffect(() => {
        return () => {
            if (searchTimeout.current) clearTimeout(searchTimeout.current);
        };
    }, []);

    useEffect(() => {
        if (downloadingPlaylistSongs === syncedDownloading) return;

        if (downloadingPlaylistSongs.length > syncedDownloading.length) {
            setSyncedDownloading(downloadingPlaylistSongs);
            return;
        }

        let isMounted = true;
        loadSongs().then(() => {
            if (!isMounted) return;
            setSyncedDownloading(downloadingPlaylistSongs);
        });

        return () => { isMounted = false; };
    }, [downloadingPlaylistSongs, syncedDownloading, playlistId]);

    const songs = [...downloadedSongsState];
    const downloadedIdSet = new Set(downloadedSongsState.map(s => s.id || s._id));
    for (const s of syncedDownloading) {
        const sId = s.id || s._id;
        if (!downloadedIdSet.has(sId)) {
            songs.push(s);
        }
    }

    const handleSearchChange = (query) => {
        const text = typeof query === "string" ? query : "";
        if (searchTimeout.current) clearTimeout(searchTimeout.current);
        if (!text.trim()) {
            setDebouncedSearch("");
        } else {
            searchTimeout.current = setTimeout(() => {
                setDebouncedSearch(text.trim());
            }, 300);
        }
    };

    const cleanSearch = debouncedSearch.trim().toLowerCase();
    const displayedSongs = filterSongsByQuery(songs, cleanSearch);

    useFocusEffect(
        useCallback(() => {
            loadSongs();
        }, [loadSongs])
    );

    const [refreshing, setRefreshing] = useState(false);
    const handleRefresh = async () => {
        setRefreshing(true);
        await loadSongs();
        setRefreshing(false);
    };

    const scrollToMiddle = targetIndex => {
        if (typeof targetIndex === "number") {
            if (targetIndex === 0)
                flashListRef.current?.scrollToOffset({ offset: 0, animated: true });
            else
                flashListRef.current?.scrollToIndex({ index: targetIndex, animated: true, viewPosition: 0.3 });
            return;
        }

        const { currentTrackId, currentPlaylistId } = usePlayer.getState();
        if (currentPlaylistId === `local-${playlistId}` && currentTrackId) {
            const index = displayedSongs.findIndex(s => (s.id || s._id) === currentTrackId);
            if (index !== -1) {
                flashListRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.3 });
            }
        }
    };

    const handleDeletePlaylist = () => {
        Alert.alert("Delete Download", "Remove this playlist and all downloaded songs from device?", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: async () => {
                await deleteDownloadedPlaylist(playlistId);
                router.back();
            }}
        ]);
    };

    const handlePlayShuffled = () => {
        if (!songs.length) return;
        usePlayer.getState().changePlaylistAndPlay({
            playlistId: `local-${playlistId}`,
            trackId: null,
            tracksOverride: songs,
            isLocal: true,
            isLocalPlaylist: true,
            isRandomPlaylist: true,
            randomSeed: Math.random()
        });
    };

    return (
        <View style={styles.container}>
            <Header
                title={playlistName}
                scrollY={scrollY}
                scrollToMiddle={scrollToMiddle}
                ID={`local-${playlistId}`}
                showBackButton={true}
                containerStyles={{ height: HEADER_HEIGHT }}
                onPlayShuffled={handlePlayShuffled}
                onDelete={handleDeletePlaylist}
            />

            <AnimatedFlashList
                ref={flashListRef}
                data={displayedSongs}
                keyExtractor={item => item.id || item._id}
                renderItem={({ item }) => (
                    <ListItem
                        ID={`local-${playlistId}`}
                        item={item}
                        text={debouncedSearch}
                    />
                )}
                ListHeaderComponent={
                    <View style={styles.searchContainer}>
                        <Host
                            colorScheme="dark"
                            matchContents={{ vertical: true }}
                            style={styles.searchHost}
                        >
                            <DockedSearchBar
                                onQueryChange={handleSearchChange}
                                modifiers={[fillMaxWidth()]}
                            >
                                <DockedSearchBar.Placeholder>
                                    <ComposeText color="#8e8e93">
                                        Search downloaded songs...
                                    </ComposeText>
                                </DockedSearchBar.Placeholder>
                            </DockedSearchBar>
                        </Host>
                    </View>
                }
                showsVerticalScrollIndicator={false}
                ListEmptyComponent={
                    <ListFeedbackState
                        icon="download-outline"
                        title={
                            cleanSearch
                                ? `No songs found for "${debouncedSearch}"`
                                : "No downloaded songs"
                        }
                        subtitle={
                            cleanSearch
                                ? "Try a different keyword."
                                : "Downloaded tracks in this playlist appear here."
                        }
                    />
                }
                ListFooterComponent={<MiniPlayerSpacer />}
                contentContainerStyle={{
                    paddingTop: HEADER_HEIGHT + 10,
                    paddingBottom: 12
                }}
                refreshing={refreshing}
                onRefresh={handleRefresh}
                onScroll={Animated.event(
                    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
                    { useNativeDriver: true }
                )}
            />
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: 'black'
    },
    searchContainer: {
        width: "100%",
        paddingHorizontal: 16,
        paddingBottom: 10
    },
    searchHost: {
        width: "100%"
    },
    emptyText: {
        color: 'white',
        textAlign: 'center',
        marginTop: 20
    }
});

export default DownloadedPlaylistSongs;
