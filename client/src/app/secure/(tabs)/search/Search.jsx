import React, { useState, useRef, useEffect, useMemo } from "react";
import {
    Animated,
    View,
    Text,
    TextInput,
    TouchableOpacity,
    StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import {
    Host,
    LoadingIndicator as Loader,
} from "@expo/ui/jetpack-compose";

import ListItem from "@components/ListItem.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";
import SearchSelectionBar from "@components/search/SearchSelectionBar.jsx";
import SmartPlaylistCarousel from "@components/search/SmartPlaylistCarousel.jsx";
import searchSongs from "@controllers/search.controller.js";
import { usePlaylistControllerRegistration } from "@hooks/usePlaylistControllerRegistration.js";
import queryClient from "@services/queryClient";
import {
    clearRecentSearches,
    getRecentSearches,
    removeRecentSearch,
    saveRecentSearch,
} from "@services/storage.js";
import { useAppStatus, useMultiSelect } from "@store/appState.store.js";
import { usePlayer } from "@store/player.js";
import {
    QUICK_SEARCH_CHIPS,
    assignDistinctGroupCovers,
    buildVirtualPlaylistPayload,
    formatDetectedEntityLabel,
    formatSongCountLabel,
} from "@utils/smartSearchUtils.js";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);
const LIMIT = 25;
const EMPTY_ARRAY = [];

const Search = () => {
    const [scrollY] = useState(() => new Animated.Value(0));
    const [inputText, setInputText] = useState("");
    const [debouncedText, setDebouncedText] = useState("");
    const [recentSearches, setRecentSearches] = useState(() =>
        getRecentSearches(),
    );
    const typingTimeout = useRef(null);

    const trimmedQuery = debouncedText.trim();
    const hasQuery = trimmedQuery.length >= 2;
    const searchListId = hasQuery ? `SEARCH-${trimmedQuery}` : null;

    const {
        data,
        isLoading,
        isFetching,
        isFetchingNextPage,
        fetchNextPage,
        hasNextPage,
        isError,
        refetch,
    } = useInfiniteQuery({
        queryKey: ["SMART_SEARCH", trimmedQuery],
        queryFn: ({ pageParam = 1, signal }) =>
            searchSongs({
                query: trimmedQuery,
                page: pageParam,
                limit: LIMIT,
                signal,
            }),
        initialPageParam: 1,
        getNextPageParam: (lastPage) =>
            lastPage?.hasMore && lastPage?.nextPage ? lastPage.nextPage : undefined,
        enabled: hasQuery,
    });

    const songs = useMemo(() => {
        if (!data?.pages) return EMPTY_ARRAY;
        const deduped = new Map();
        for (const page of data.pages) {
            for (const song of page?.songs || []) {
                const songId = song?.id || song?._id;
                if (songId && !deduped.has(songId)) {
                    deduped.set(songId, song);
                }
            }
        }
        return Array.from(deduped.values());
    }, [data]);

    const firstPage = data?.pages?.[0];
    const detectedEntity = firstPage?.detectedEntity ?? null;
    const rawGroupedPlaylists = firstPage?.groupedPlaylists;
    const groupedPlaylists = useMemo(
        () => assignDistinctGroupCovers(rawGroupedPlaylists),
        [rawGroupedPlaylists],
    );
    const entityLabel = formatDetectedEntityLabel(detectedEntity);

    usePlaylistControllerRegistration(searchListId, {
        fetchNextPage,
        hasNextPage: Boolean(hasNextPage),
        isFetchingNextPage,
    });

    useEffect(() => {
        if (!searchListId || songs.length === 0) return;
        queryClient.setQueryData([searchListId], {
            pages: [{ musics: songs }],
            pageParams: [1],
        });
        usePlayer.getState().appendToQueue(searchListId, songs);
    }, [songs, searchListId]);

    useEffect(() => {
        if (!hasQuery || isFetching || songs.length === 0) return;
        const timer = setTimeout(() => {
            setRecentSearches(saveRecentSearch(trimmedQuery));
        }, 1200);
        return () => clearTimeout(timer);
    }, [hasQuery, isFetching, songs.length, trimmedQuery]);

    useEffect(() => {
        return () => {
            if (typingTimeout.current) clearTimeout(typingTimeout.current);
        };
    }, []);

    const handleChangeText = (txt) => {
        const val = typeof txt === "string" ? txt : "";
        setInputText(val);
        if (typingTimeout.current) clearTimeout(typingTimeout.current);

        const cleaned = val.trim();
        if (!cleaned) {
            setDebouncedText("");
            useMultiSelect.getState().reset();
        } else {
            typingTimeout.current = setTimeout(() => {
                setDebouncedText(cleaned);
            }, 350);
        }
    };

    const handleSubmit = () => {
        if (typingTimeout.current) clearTimeout(typingTimeout.current);
        const cleaned = inputText.trim();
        if (cleaned.length >= 2) {
            setRecentSearches(saveRecentSearch(cleaned));
        }
        setDebouncedText(cleaned);
    };

    const handleClear = () => {
        if (typingTimeout.current) clearTimeout(typingTimeout.current);
        setInputText("");
        setDebouncedText("");
        useMultiSelect.getState().reset();
    };

    const handleQuickSearch = (chipQuery) => {
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch (_) {}
        if (typingTimeout.current) clearTimeout(typingTimeout.current);
        useMultiSelect.getState().reset();
        setInputText(chipQuery);
        setDebouncedText(chipQuery);
        setRecentSearches(saveRecentSearch(chipQuery));
    };

    const handleRemoveRecent = (term) => {
        setRecentSearches(removeRecentSearch(term));
    };

    const handleClearRecent = () => {
        setRecentSearches(clearRecentSearches());
    };

    const handleLoadMore = () => {
        if (
            !hasQuery ||
            !hasNextPage ||
            isFetchingNextPage ||
            isLoading ||
            isFetching ||
            songs.length === 0
        ) {
            return;
        }
        fetchNextPage();
    };

    const handleSelectPlaylist = (group) => {
        if (!group || !Array.isArray(group.songs) || group.songs.length === 0) {
            return;
        }
        if (trimmedQuery.length >= 2) {
            setRecentSearches(saveRecentSearch(trimmedQuery));
        }
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch (_) {}

        const isAllGroup = group.id === "all";
        const allGroupLength = groupedPlaylists[0]?.songs?.length ?? 0;
        const effectiveGroup =
            isAllGroup && songs.length > group.songs.length
                ? { ...group, songs }
                : group;
        const smartHasMore = isAllGroup
            ? songs.length > group.songs.length
                ? Boolean(hasNextPage)
                : group.songs.length >= 100
            : allGroupLength >= 100;

        const virtualPlaylist = buildVirtualPlaylistPayload({
            group: effectiveGroup,
            query: trimmedQuery,
            detectedEntity,
            smartHasMore,
        });

        useAppStatus.getState().setCurrentSelectedPlaylist(virtualPlaylist);
        queryClient.setQueryData([virtualPlaylist.id], {
            pages: [{ musics: virtualPlaylist.songs, nextCursor: null }],
            pageParams: [null],
        });

        router.push({
            pathname: "/secure/search/PlaylistSongs",
            params: {
                playlistId: virtualPlaylist.id,
                playlistName: virtualPlaylist.name,
                isVirtual: "true",
                smartQuery: trimmedQuery,
                smartGroupId: group.id,
                smartHasMore: smartHasMore ? "true" : "false",
            },
        });
    };

    const renderListHeader = () => {
        if (!hasQuery) return null;

        const showCarousel = groupedPlaylists.length > 1;
        const showTracksHeading = songs.length > 0;

        if (!entityLabel && !showCarousel && !showTracksHeading) {
            return null;
        }

        const headerCount =
            groupedPlaylists[0]?.songs?.length && !hasNextPage
                ? Math.max(songs.length, groupedPlaylists[0].songs.length)
                : songs.length;

        return (
            <View style={styles.listHeader}>
                {entityLabel && (
                    <View style={styles.entityPill}>
                        <Ionicons name="sparkles" size={13} color="#22f97e" />
                        <Text style={styles.entityPillText}>{entityLabel}</Text>
                    </View>
                )}

                {showCarousel && (
                    <SmartPlaylistCarousel
                        groupedPlaylists={groupedPlaylists}
                        scrollY={scrollY}
                        onSelectPlaylist={handleSelectPlaylist}
                    />
                )}

                {showTracksHeading && (
                    <View style={styles.tracksHeadingRow}>
                        <Text style={styles.tracksHeading}>Songs</Text>
                        <Text style={styles.tracksCount}>
                            {hasNextPage
                                ? `${headerCount}+ songs`
                                : formatSongCountLabel(headerCount)}
                        </Text>
                    </View>
                )}
            </View>
        );
    };

    const renderEmptyState = () => {
        if (!hasQuery) {
            return (
                <View style={styles.emptyDiscovery}>
                    {recentSearches.length > 0 && (
                        <View style={styles.recentSection}>
                            <View style={styles.recentHeader}>
                                <Text style={styles.discoveryTitle}>
                                    Recent Searches
                                </Text>
                                <TouchableOpacity
                                    onPress={handleClearRecent}
                                    hitSlop={{
                                        top: 8,
                                        bottom: 8,
                                        left: 8,
                                        right: 8,
                                    }}
                                    accessibilityRole="button"
                                    accessibilityLabel="Clear recent searches"
                                >
                                    <Text style={styles.clearRecentText}>
                                        Clear
                                    </Text>
                                </TouchableOpacity>
                            </View>
                            <View style={styles.chipGrid}>
                                {recentSearches.map((term) => (
                                    <View key={term} style={styles.recentChip}>
                                        <TouchableOpacity
                                            activeOpacity={0.75}
                                            onPress={() =>
                                                handleQuickSearch(term)
                                            }
                                            accessibilityRole="button"
                                            accessibilityLabel={`Search ${term}`}
                                            style={styles.recentChipTap}
                                        >
                                            <Ionicons
                                                name="time-outline"
                                                size={14}
                                                color="#94a3b8"
                                            />
                                            <Text style={styles.chipText}>
                                                {term}
                                            </Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            onPress={() =>
                                                handleRemoveRecent(term)
                                            }
                                            hitSlop={{
                                                top: 8,
                                                bottom: 8,
                                                left: 4,
                                                right: 8,
                                            }}
                                            accessibilityRole="button"
                                            accessibilityLabel={`Remove ${term} from recent searches`}
                                            style={styles.recentRemoveBtn}
                                        >
                                            <Ionicons
                                                name="close"
                                                size={13}
                                                color="#64748b"
                                            />
                                        </TouchableOpacity>
                                    </View>
                                ))}
                            </View>
                        </View>
                    )}

                    <Text style={styles.discoveryTitle}>Quick Vibes</Text>
                    <Text style={styles.discoverySubtitle}>
                        Search by mood, activity, language, era, movie, or artist
                    </Text>

                    <View style={styles.chipGrid}>
                        {QUICK_SEARCH_CHIPS.map((chip) => (
                            <TouchableOpacity
                                key={chip}
                                activeOpacity={0.75}
                                onPress={() => handleQuickSearch(chip)}
                                style={styles.chip}
                            >
                                <Ionicons
                                    name="sparkles-outline"
                                    size={14}
                                    color="#fac3ec"
                                />
                                <Text style={styles.chipText}>{chip}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                </View>
            );
        }

        if (isLoading) {
            return (
                <Host matchContents style={{ alignSelf: "center", marginTop: 28 }}>
                    <Loader />
                </Host>
            );
        }

        if (isError) {
            return (
                <View style={styles.feedbackWrap}>
                    <Text style={styles.statusText}>Search failed. Please try again.</Text>
                    <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={() => refetch()}
                        style={styles.retryBtn}
                    >
                        <Text style={styles.retryBtnText}>Retry</Text>
                    </TouchableOpacity>
                </View>
            );
        }

        return (
            <View style={styles.feedbackWrap}>
                <Text style={styles.statusText}>No Songs Found!</Text>
                <Text style={styles.emptyHint}>
                    Try a mood like &quot;Driving&quot;, &quot;Romantic&quot;, or an artist/movie name.
                </Text>
            </View>
        );
    };

    return (
        <SafeAreaView top={true} style={styles.container}>
            <View style={styles.searchContainer}>
                <View style={styles.searchBar}>
                    <Ionicons
                        name="search"
                        size={18}
                        color="#8e8e93"
                        style={styles.searchIcon}
                    />
                    <TextInput
                        value={inputText}
                        onChangeText={handleChangeText}
                        onSubmitEditing={handleSubmit}
                        placeholder="Search songs, artists, moods..."
                        placeholderTextColor="#8e8e93"
                        returnKeyType="search"
                        autoCapitalize="none"
                        autoCorrect={false}
                        selectionColor="#22f97e"
                        accessibilityLabel="Search songs, artists, and moods"
                        style={styles.searchInput}
                    />
                    {inputText.length > 0 && (
                        <TouchableOpacity
                            onPress={handleClear}
                            activeOpacity={0.7}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            accessibilityRole="button"
                            accessibilityLabel="Clear search"
                            style={styles.clearBtn}
                        >
                            <Ionicons name="close-circle" size={18} color="#8e8e93" />
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            <SearchSelectionBar debouncedText={trimmedQuery} />

            <AnimatedFlashList
                keyExtractor={(item) => item.id || item._id}
                data={hasQuery ? songs : EMPTY_ARRAY}
                estimatedItemSize={80}
                renderItem={({ item }) => (
                    <ListItem
                        ID={searchListId}
                        item={item}
                        text={trimmedQuery}
                    />
                )}
                ListHeaderComponent={renderListHeader()}
                ListFooterComponent={
                    <>
                        {isFetchingNextPage ? (
                            <Host matchContents style={{ alignSelf: "center", marginVertical: 14 }}>
                                <Loader />
                            </Host>
                        ) : null}
                        <MiniPlayerSpacer />
                    </>
                }
                ListEmptyComponent={renderEmptyState()}
                onEndReached={handleLoadMore}
                onEndReachedThreshold={0.4}
                onScroll={Animated.event(
                    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
                    { useNativeDriver: true },
                )}
                scrollEventThrottle={16}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingTop: 6, paddingBottom: 12 }}
            />
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: "black",
    },
    searchContainer: {
        width: "100%",
        paddingHorizontal: 16,
        paddingTop: 6,
        paddingBottom: 10,
    },
    searchBar: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: "#141418",
        borderRadius: 24,
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.1)",
        paddingHorizontal: 14,
        height: 46,
    },
    searchIcon: {
        marginRight: 10,
    },
    searchInput: {
        flex: 1,
        color: "#ffffff",
        fontSize: 15,
        fontWeight: "500",
        paddingVertical: 0,
    },
    clearBtn: {
        marginLeft: 8,
    },
    listHeader: {
        paddingTop: 4,
    },
    entityPill: {
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        marginHorizontal: 16,
        marginBottom: 8,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 16,
        backgroundColor: "rgba(34,249,126,0.12)",
        borderWidth: 1,
        borderColor: "rgba(34,249,126,0.3)",
    },
    entityPillText: {
        color: "#d1fae5",
        fontSize: 12,
        fontWeight: "700",
    },
    tracksHeadingRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 16,
        marginBottom: 6,
    },
    tracksHeading: {
        color: "#ffffff",
        fontSize: 16,
        fontWeight: "700",
        letterSpacing: -0.2,
    },
    tracksCount: {
        color: "#8e8e93",
        fontSize: 12,
        fontWeight: "600",
    },
    emptyDiscovery: {
        paddingHorizontal: 16,
        paddingTop: 18,
    },
    recentSection: {
        marginBottom: 22,
    },
    recentHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 10,
    },
    clearRecentText: {
        color: "#8e8e93",
        fontSize: 12.5,
        fontWeight: "700",
    },
    recentChip: {
        flexDirection: "row",
        alignItems: "center",
        borderRadius: 20,
        backgroundColor: "#141418",
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.14)",
    },
    recentChipTap: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingLeft: 12,
        paddingRight: 6,
        paddingVertical: 8,
    },
    recentRemoveBtn: {
        paddingRight: 10,
        paddingLeft: 2,
        paddingVertical: 8,
    },
    discoveryTitle: {
        color: "#ffffff",
        fontSize: 18,
        fontWeight: "800",
        letterSpacing: -0.3,
        marginBottom: 4,
    },
    discoverySubtitle: {
        color: "#8e8e93",
        fontSize: 13,
        marginBottom: 16,
    },
    chipGrid: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 10,
    },
    chip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 14,
        paddingVertical: 9,
        borderRadius: 20,
        backgroundColor: "#141418",
        borderWidth: 1,
        borderColor: "rgba(250,195,236,0.28)",
    },
    chipText: {
        color: "#ffffff",
        fontSize: 13,
        fontWeight: "600",
    },
    feedbackWrap: {
        alignItems: "center",
        paddingHorizontal: 24,
        marginTop: 24,
    },
    statusText: {
        color: "#fac3ec",
        fontWeight: "900",
        fontSize: 16,
        textAlign: "center",
    },
    emptyHint: {
        color: "#8e8e93",
        fontSize: 13,
        textAlign: "center",
        marginTop: 6,
    },
    retryBtn: {
        marginTop: 12,
        paddingHorizontal: 18,
        paddingVertical: 8,
        borderRadius: 18,
        backgroundColor: "#22f97e",
    },
    retryBtnText: {
        color: "#000000",
        fontWeight: "700",
        fontSize: 13,
    },
});

export default Search;
