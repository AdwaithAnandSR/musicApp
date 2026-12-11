import { useRef, useEffect, useState, useMemo } from "react";
import { StyleSheet, Text, View, Animated } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
    Host,
    LoadingIndicator as Loader,
    DockedSearchBar,
    Text as ComposeText
} from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";

import DownloadOptionsModal from "@components/playlists/DownloadOptionsModal.jsx";
import { downloadPendingPlaylistSongs } from "@controllers/downloads/downloadActions.js";
import { usePlaylistControllerRegistration } from "@hooks/usePlaylistControllerRegistration.js";
import { useAppStatus } from "@store/appState.store.js";
import { usePlayer } from "@store/player";
import { getPlaylistSongs } from "@controllers/playlists/fetch";
import searchSongs from "@controllers/search.controller.js";
import queryClient from "@services/queryClient";
import {
    filterSongsByQuery,
    getRecentlyAddedHeaderLabel,
    normalizeSongs
} from "@utils/playlistUtils.js";
import { shuffleSongsWithSeed } from "@utils/smartSearchUtils.js";

import ListFeedbackState from "@components/ListFeedbackState.jsx";
import ListItem from "@components/ListItem.jsx";
import Header from "@components/ListHeader.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);

const limit = 50,
    SMART_PAGE_LIMIT = 50,
    HEADER_HEIGHT = 250;

const RecentlyAddedSeparator = ({ leadingItem, trailingItem }) => {
    if (!leadingItem || !trailingItem) return null;

    const leadingLabel = getRecentlyAddedHeaderLabel(leadingItem.createdAt);
    const trailingLabel = getRecentlyAddedHeaderLabel(trailingItem.createdAt);

    if (leadingLabel && trailingLabel && leadingLabel !== trailingLabel) {
        return (
            <View style={styles.headerContainer}>
                <Text style={styles.headerText}>{trailingLabel}</Text>
            </View>
        );
    }
    return null;
};

const PlaylistSongsScreen = () => {
    const [scrollY] = useState(() => new Animated.Value(0));
    const flashListRef = useRef();
    const {
        playlistId,
        playlistName,
        artistName,
        isVirtual,
        smartQuery,
        smartGroupId,
        smartHasMore,
        songs: songsParam
    } = useLocalSearchParams();
    const computedPlaylistId = artistName ? `artist_${artistName}` : playlistId;

    const [debouncedSearch, setDebouncedSearch] = useState("");
    const searchTimeout = useRef(null);

    const hasUserScrolled = useRef(false);
    const scrollOffsetY = useRef(0);
    const onEndReachedCalledDuringMomentum = useRef(false);

    const [isRandom, setIsRandom] = useState(() => {
        const playerState = usePlayer.getState();
        return (
            playerState.currentPlaylistId === computedPlaylistId &&
            playerState.isRandomPlaylist
        );
    });

    const [seed, setSeed] = useState(() => {
        const playerState = usePlayer.getState();
        if (
            playerState.currentPlaylistId === computedPlaylistId &&
            playerState.isRandomPlaylist &&
            playerState.randomSeed
        ) {
            return playerState.randomSeed;
        }
        return Math.random();
    });
    const [downloadModalVisible, setDownloadModalVisible] = useState(false);

    const currentSelectedPlaylist = useAppStatus(
        state => state.currentSelectedPlaylist
    );

    const isVirtualPlaylist =
        isVirtual === "true" ||
        Boolean(
            currentSelectedPlaylist?.isVirtualPlaylist &&
                (currentSelectedPlaylist?._id || currentSelectedPlaylist?.id) ===
                    computedPlaylistId
        ) ||
        (typeof playlistId === "string" && playlistId.startsWith("VIRTUAL-"));

    const resolvedSmartQuery =
        typeof smartQuery === "string" && smartQuery.trim()
            ? smartQuery.trim()
            : currentSelectedPlaylist?.smartQuery || "";
    const resolvedSmartGroupId =
        typeof smartGroupId === "string" && smartGroupId.trim()
            ? smartGroupId.trim()
            : currentSelectedPlaylist?.smartGroupId || "all";
    const isSmartVirtualPlaylist = Boolean(isVirtualPlaylist && resolvedSmartQuery);

    const cachedPlaylist = (
        queryClient
            .getQueryData(["playlists"])
            ?.pages?.flatMap(page => page.playlists) || []
    ).find(p => (p._id || p.id) === playlistId);

    const resolvedPlaylistName =
        playlistName || currentSelectedPlaylist?.name || cachedPlaylist?.name || "Playlist";

    const description =
        currentSelectedPlaylist?.desc ||
        currentSelectedPlaylist?.description ||
        cachedPlaylist?.desc ||
        cachedPlaylist?.description;

    const displayFooterText = description?.trim()
        ? description.trim()
        : resolvedPlaylistName;

    const queryKey = isRandom ? [computedPlaylistId, "random", seed] : [computedPlaylistId];

    const {
        data: remoteSongs = [],
        isLoading: isRemoteLoading,
        isError: isRemoteError,
        refetch: refetchRemote,
        fetchNextPage: fetchRemoteNextPage,
        hasNextPage: hasRemoteNextPage,
        isFetchingNextPage: isFetchingRemoteNextPage,
        isFetching: isRemoteFetching
    } = useInfiniteQuery({
        queryKey,

        queryFn: ({ pageParam = null }) =>
            getPlaylistSongs({
                limit,
                playlistId,
                artistName,
                pageParam,
                random: isRandom,
                seed
            }),

        getNextPageParam: lastPage => lastPage?.nextCursor ?? undefined,

        select: data =>
            data.pages.flatMap(page => normalizeSongs(page.musics)),

        enabled: !isVirtualPlaylist
    });

    const virtualBaseSongs = useMemo(() => {
        if (!isVirtualPlaylist) return [];
        if (
            (currentSelectedPlaylist?._id || currentSelectedPlaylist?.id) ===
                computedPlaylistId &&
            Array.isArray(currentSelectedPlaylist?.songs)
        ) {
            return normalizeSongs(currentSelectedPlaylist.songs);
        }
        if (typeof songsParam === "string" && songsParam.trim()) {
            try {
                return normalizeSongs(JSON.parse(songsParam));
            } catch (_) {
                return [];
            }
        }
        const cachedVirtual = queryClient.getQueryData([computedPlaylistId]);
        return normalizeSongs(
            cachedVirtual?.pages?.flatMap(page => page.musics || [])
        );
    }, [
        isVirtualPlaylist,
        currentSelectedPlaylist,
        computedPlaylistId,
        songsParam
    ]);

    const initialSmartHasMore =
        smartHasMore === "true" ||
        Boolean(currentSelectedPlaylist?.smartHasMore) ||
        (resolvedSmartGroupId === "all" && virtualBaseSongs.length >= 100);

    const initialSmartNextPage =
        resolvedSmartGroupId === "all"
            ? Math.floor(virtualBaseSongs.length / SMART_PAGE_LIMIT) + 1
            : 1;

    const smartVirtualQuery = useInfiniteQuery({
        queryKey: [
            "SMART_VIRTUAL_PLAYLIST",
            computedPlaylistId,
            resolvedSmartQuery,
            resolvedSmartGroupId
        ],
        queryFn: ({ pageParam = 1, signal }) =>
            searchSongs({
                query: resolvedSmartQuery,
                page: pageParam,
                limit: SMART_PAGE_LIMIT,
                group: resolvedSmartGroupId,
                signal
            }),
        initialPageParam: 0,
        initialData: isSmartVirtualPlaylist
            ? {
                  pages: [
                      {
                          songs: virtualBaseSongs,
                          hasMore: initialSmartHasMore,
                          nextPage: initialSmartHasMore ? initialSmartNextPage : null
                      }
                  ],
                  pageParams: [0]
              }
            : undefined,
        getNextPageParam: lastPage =>
            lastPage?.hasMore && lastPage?.nextPage ? lastPage.nextPage : undefined,
        enabled: isSmartVirtualPlaylist,
        staleTime: Infinity,
        refetchOnMount: false,
        refetchOnWindowFocus: false
    });

    const smartLoadedSongs = useMemo(() => {
        if (!isSmartVirtualPlaylist) return [];
        const pages = smartVirtualQuery.data?.pages;
        if (!pages) return virtualBaseSongs;
        const deduped = new Map();
        for (const page of pages) {
            for (const song of page?.songs || []) {
                const songId = song?.id || song?._id;
                if (songId && !deduped.has(songId)) {
                    deduped.set(songId, song);
                }
            }
        }
        return Array.from(deduped.values());
    }, [isSmartVirtualPlaylist, smartVirtualQuery.data, virtualBaseSongs]);

    const activeVirtualSongs = isSmartVirtualPlaylist ? smartLoadedSongs : virtualBaseSongs;

    const songs = useMemo(() => {
        if (!isVirtualPlaylist) return remoteSongs;
        return isRandom ? shuffleSongsWithSeed(activeVirtualSongs, seed) : activeVirtualSongs;
    }, [isVirtualPlaylist, remoteSongs, isRandom, activeVirtualSongs, seed]);

    const isLoading = isVirtualPlaylist ? false : isRemoteLoading;
    const fetchNextPage = isSmartVirtualPlaylist
        ? smartVirtualQuery.fetchNextPage
        : fetchRemoteNextPage;
    const hasNextPage = isSmartVirtualPlaylist
        ? Boolean(smartVirtualQuery.hasNextPage)
        : isVirtualPlaylist
          ? false
          : Boolean(hasRemoteNextPage);
    const isFetchingNextPage = isSmartVirtualPlaylist
        ? smartVirtualQuery.isFetchingNextPage
        : isVirtualPlaylist
          ? false
          : isFetchingRemoteNextPage;
    const isFetching = isSmartVirtualPlaylist
        ? smartVirtualQuery.isFetching
        : isVirtualPlaylist
          ? false
          : isRemoteFetching;

    useEffect(() => {
        if (!isVirtualPlaylist || !computedPlaylistId) return;
        const targetKey = isRandom
            ? [computedPlaylistId, "random", seed]
            : [computedPlaylistId];
        queryClient.setQueryData(targetKey, {
            pages: [{ musics: songs, nextCursor: null }],
            pageParams: [null]
        });
        usePlayer.getState().appendToQueue(computedPlaylistId, songs, isRandom, seed);
    }, [isVirtualPlaylist, computedPlaylistId, isRandom, seed, songs]);

    // Handle search query change with 300ms debounce
    const handleSearchChange = query => {
        const text = typeof query === "string" ? query : "";
        hasUserScrolled.current = false;
        scrollOffsetY.current = 0;
        onEndReachedCalledDuringMomentum.current = false;
        if (searchTimeout.current) clearTimeout(searchTimeout.current);
        if (!text.trim()) {
            setDebouncedSearch("");
        } else {
            searchTimeout.current = setTimeout(() => {
                setDebouncedSearch(text.trim());
            }, 300);
        }
    };

    useEffect(() => {
        return () => {
            if (searchTimeout.current) clearTimeout(searchTimeout.current);
        };
    }, []);

    useEffect(() => {
        hasUserScrolled.current = false;
        scrollOffsetY.current = 0;
        onEndReachedCalledDuringMomentum.current = false;
    }, [debouncedSearch]);

    useEffect(() => {
        if (!isFetchingNextPage) {
            onEndReachedCalledDuringMomentum.current = false;
        }
    }, [isFetchingNextPage]);

    const cleanSearch = debouncedSearch.trim().toLowerCase();

    // 1. First search among already loaded playlist songs
    const localMatches = cleanSearch ? filterSongsByQuery(songs, cleanSearch) : [];

    // 2. Only if not found among loaded songs (and search query is not empty), make server request
    const isSearchingServer = Boolean(
        !isVirtualPlaylist && cleanSearch && localMatches.length === 0
    );

    const {
        data: serverSearchResults = [],
        isLoading: isServerSearchLoading,
        isError: isServerSearchError,
        refetch: refetchServerSearch
    } = useQuery({
        queryKey: ["playlist_song_search", computedPlaylistId, cleanSearch],
        queryFn: async ({ signal }) => {
            const data = await getPlaylistSongs({
                limit: 50,
                playlistId,
                artistName,
                search: cleanSearch,
                signal
            });
            return normalizeSongs(data?.musics);
        },
        enabled: isSearchingServer
    });

    // Determine songs to display
    let displayedSongs = songs;
    if (cleanSearch) {
        if (localMatches.length > 0) {
            displayedSongs = localMatches;
        } else if (serverSearchResults && serverSearchResults.length > 0) {
            displayedSongs = serverSearchResults;
        } else {
            displayedSongs = [];
        }
    }

    const handleToggleRandom = () => {
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        } catch (e) {}
        if (!isRandom) {
            setSeed(Math.random());
            setIsRandom(true);
        } else {
            setIsRandom(false);
        }
    };

    const handleReshuffle = () => {
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch (e) {}
        setSeed(Math.random());
    };

    const handlePlayShuffled = async () => {
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        } catch (e) {}

        const newSeed = Math.random();
        const newQueryKey = [computedPlaylistId, "random", newSeed];

        if (isVirtualPlaylist) {
            const targetTracks = shuffleSongsWithSeed(activeVirtualSongs, newSeed);
            queryClient.setQueryData(newQueryKey, {
                pages: [{ musics: targetTracks, nextCursor: null }],
                pageParams: [null]
            });
            setSeed(newSeed);
            setIsRandom(true);
            if (targetTracks.length > 0) {
                usePlayer.getState().changePlaylistAndPlay({
                    playlistId: computedPlaylistId,
                    trackId: targetTracks[0].id || targetTracks[0]._id,
                    tracksOverride: targetTracks,
                    isRandomPlaylist: true,
                    randomSeed: newSeed
                });
            }
            return;
        }

        let targetTracks = [];
        let data = null;

        try {
            data = await queryClient.fetchInfiniteQuery({
                queryKey: newQueryKey,
                queryFn: ({ pageParam = null }) =>
                    getPlaylistSongs({
                        limit,
                        playlistId,
                        artistName,
                        pageParam,
                        random: true,
                        seed: newSeed
                    }),
                initialPageParam: null,
                getNextPageParam: lastPage => lastPage?.nextCursor ?? undefined
            });
        } catch (err) {
            console.log("Error in handlePlayShuffled fetch:", err);
        }

        if (data) {
            const firstPage = data.pages?.[0];
            targetTracks = normalizeSongs(firstPage?.musics);
        }

        setSeed(newSeed);
        setIsRandom(true);

        if (!targetTracks.length && songs && songs.length > 0) {
            targetTracks = [...songs];
            for (let i = targetTracks.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [targetTracks[i], targetTracks[j]] = [targetTracks[j], targetTracks[i]];
            }
        }

        if (targetTracks.length > 0) {
            usePlayer.getState().changePlaylistAndPlay({
                playlistId: computedPlaylistId,
                trackId: targetTracks[0].id || targetTracks[0]._id,
                tracksOverride: targetTracks,
                isRandomPlaylist: true,
                randomSeed: newSeed
            });
        }
    };

    const handleRefresh = () => {
        hasUserScrolled.current = false;
        scrollOffsetY.current = 0;
        onEndReachedCalledDuringMomentum.current = false;
        if (isRandom) {
            setSeed(Math.random());
        } else if (!isVirtualPlaylist) {
            queryClient.resetQueries({ queryKey });
        }
    };

    usePlaylistControllerRegistration(computedPlaylistId, {
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage
    });

    useEffect(() => {
        const list = flashListRef.current;
        if (!list) return;
        try {
            list.scrollToOffset({ offset: 0, animated: true });
        } catch (e) {}
    }, [isRandom, seed]);

    const isRecentlyAdded = playlistId === "6a3e689cfba948ae55682fe3";

    const scrollToMiddle = targetIndex => {
        if (typeof targetIndex === "number") {
            if (targetIndex === 0)
                flashListRef.current?.scrollToOffset({
                    offset: 0,
                    animated: true
                });
            else
                flashListRef.current?.scrollToIndex({
                    index: targetIndex,
                    animated: true,
                    viewPosition: 0.3
                });
            return;
        }

        const { currentTrackId, currentPlaylistId } = usePlayer.getState();
        if (currentPlaylistId === computedPlaylistId && currentTrackId) {
            const index = displayedSongs.findIndex(s => (s.id || s._id) === currentTrackId);
            if (index !== -1) {
                flashListRef.current?.scrollToIndex({
                    index,
                    animated: true,
                    viewPosition: 0.3
                });
            }
        }
    };

    const handleDownloadSelect = (numSongs, concurrency = 1, downloadVideo = false) =>
        downloadPendingPlaylistSongs({
            computedPlaylistId,
            playlistName: resolvedPlaylistName,
            description,
            artistName,
            cover: currentSelectedPlaylist?.cover || null,
            songs,
            numSongs,
            concurrency,
            downloadVideo
        });

    useEffect(() => {
        const listenerId = scrollY.addListener(({ value: y }) => {
            if (useAppStatus.getState().popUpOption.y !== -1) {
                useAppStatus.getState().setPopUpOption(-1, null, null);
            }
            scrollOffsetY.current = y;
            if (y > 20) {
                hasUserScrolled.current = true;
            }
        });
        return () => {
            scrollY.removeListener(listenerId);
        };
    }, [scrollY]);

    const handleScrollBeginDrag = () => {
        if (useAppStatus.getState().popUpOption.y !== -1) {
            useAppStatus.getState().setPopUpOption(-1, null, null);
        }
        hasUserScrolled.current = true;
        onEndReachedCalledDuringMomentum.current = false;
    };

    const handleMomentumScrollBegin = () => {
        onEndReachedCalledDuringMomentum.current = false;
    };

    const handleEndReached = () => {
        if (
            cleanSearch ||
            !hasNextPage ||
            isFetchingNextPage ||
            isLoading ||
            isFetching ||
            displayedSongs.length <= 1
        ) {
            return;
        }

        if (!isSmartVirtualPlaylist && (!hasUserScrolled.current || scrollOffsetY.current <= 20)) {
            return;
        }

        if (!isSmartVirtualPlaylist && onEndReachedCalledDuringMomentum.current) {
            return;
        }

        onEndReachedCalledDuringMomentum.current = true;
        fetchNextPage();
    };

    return (
        <View style={styles.container}>
            <Header
                title={resolvedPlaylistName}
                HEADER_HEIGHT={HEADER_HEIGHT}
                total={displayedSongs.length}
                scrollY={scrollY}
                scrollToMiddle={scrollToMiddle}
                ID={computedPlaylistId}
                showBackButton={true}
                containerStyles={{ height: HEADER_HEIGHT }}
                isRandom={isRandom}
                onToggleRandom={handleToggleRandom}
                onReshuffle={handleReshuffle}
                onPlayShuffled={handlePlayShuffled}
                onDownload={() => setDownloadModalVisible(true)}
            />

            <AnimatedFlashList
                ref={flashListRef}
                data={displayedSongs}
                renderItem={({ item }) => (
                    <ListItem
                        ID={computedPlaylistId}
                        item={item}
                        text={debouncedSearch}
                        isRandomPlaylist={isRandom}
                        randomSeed={seed}
                    />
                )}
                ItemSeparatorComponent={isRecentlyAdded ? RecentlyAddedSeparator : null}
                ListHeaderComponent={
                    <View>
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
                                            Search songs in playlist...
                                        </ComposeText>
                                    </DockedSearchBar.Placeholder>
                                </DockedSearchBar>
                            </Host>
                        </View>

                        {isRecentlyAdded && displayedSongs.length > 0 && (
                            <View style={styles.headerContainer}>
                                <Text style={styles.headerText}>
                                    {getRecentlyAddedHeaderLabel(displayedSongs[0].createdAt)}
                                </Text>
                            </View>
                        )}
                    </View>
                }
                showsVerticalScrollIndicator={false}
                onEndReachedThreshold={0.4}
                keyExtractor={item => item.id || item._id}
                onEndReached={handleEndReached}
                onScrollBeginDrag={handleScrollBeginDrag}
                onMomentumScrollBegin={handleMomentumScrollBegin}
                ListFooterComponent={
                    <>
                        {isFetchingNextPage && displayedSongs.length > 1 ? (
                            <Host matchContents style={{ alignSelf: "center", marginVertical: 10 }}>
                                <Loader />
                            </Host>
                        ) : !cleanSearch && songs.length > 8 && !hasNextPage ? (
                            <Text
                                style={styles.loader}
                            >{`• ${displayFooterText} •`}</Text>
                        ) : null}
                        <MiniPlayerSpacer />
                    </>
                }
                ListEmptyComponent={
                    isLoading || (isSearchingServer && isServerSearchLoading) ? (
                        <Host matchContents style={{ alignSelf: "center", marginTop: 20 }}>
                            <Loader />
                        </Host>
                    ) : (
                        <ListFeedbackState
                            isError={
                                isSearchingServer
                                    ? isServerSearchError
                                    : !isVirtualPlaylist && isRemoteError
                            }
                            title={
                                (isSearchingServer
                                    ? isServerSearchError
                                    : !isVirtualPlaylist && isRemoteError)
                                    ? "Couldn't load songs"
                                    : cleanSearch
                                      ? `No songs found for "${debouncedSearch}"`
                                      : "No songs found"
                            }
                            subtitle={
                                (isSearchingServer
                                    ? isServerSearchError
                                    : !isVirtualPlaylist && isRemoteError)
                                    ? "Check your connection and try again."
                                    : cleanSearch
                                      ? "Try a different keyword."
                                      : undefined
                            }
                            onRetry={
                                isSearchingServer && isServerSearchError
                                    ? refetchServerSearch
                                    : !isVirtualPlaylist && isRemoteError
                                      ? refetchRemote
                                      : undefined
                            }
                        />
                    )
                }
                contentContainerStyle={{
                    paddingTop: HEADER_HEIGHT + 10,
                    paddingBottom: 12
                }}
                onScroll={Animated.event(
                    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
                    { useNativeDriver: true }
                )}
                scrollEventThrottle={16}
                refreshing={isFetching && !isFetchingNextPage && !isLoading}
                onRefresh={handleRefresh}
            />

            <DownloadOptionsModal
                visible={downloadModalVisible}
                onClose={() => setDownloadModalVisible(false)}
                onSelect={handleDownloadSelect}
            />
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        backgroundColor: "black",
        height: "100%"
    },
    searchContainer: {
        width: "100%",
        paddingHorizontal: 16,
        paddingBottom: 10
    },
    searchHost: {
        width: "100%"
    },
    headerContainer: {
        paddingHorizontal: 20,
        paddingVertical: 10,
        marginTop: 10
    },
    headerText: {
        color: "gray",
        fontSize: 16,
        fontWeight: "bold"
    },
    loader: {
        color: "white",
        textAlign: "center",
        marginTop: 10,
        fontWeight: "bold",
        paddingHorizontal: 30,
        lineHeight: 25
    }
});

export default PlaylistSongsScreen;
