import React, { useState, useRef, useEffect } from "react";
import { View, Text, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
    Host,
    LoadingIndicator as Loader,
    DockedSearchBar,
    Text as ComposeText
} from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";

import ListItem from "@components/ListItem.jsx";
import SearchSelectionBar from "@components/search/SearchSelectionBar.jsx";
import searchSongs from "@controllers/search.controller.js";
import { usePlaylistControllerRegistration } from "@hooks/usePlaylistControllerRegistration.js";
import { usePlayer } from "@store/player.js";
import { normalizeSongs } from "@utils/playlistUtils.js";

const LIMIT = 25;

const Search = () => {
    const [debouncedText, setDebouncedText] = useState("");
    const typingTimeout = useRef(null);

    const hasUserScrolled = useRef(false);
    const onEndReachedCalledDuringMomentum = useRef(false);

    const {
        data: songs = [],
        isFetchingNextPage,
        fetchNextPage,
        hasNextPage,
        isLoading,
        isFetching
    } = useInfiniteQuery({
        queryKey: [`SEARCH-${debouncedText}`],
        queryFn: ({ pageParam, signal }) =>
            searchSongs({
                text: debouncedText,
                pageParam,
                limit: LIMIT,
                signal
            }),
        initialPageParam: 1,
        getNextPageParam: lastPage => {
            if (!lastPage?.musics || lastPage.musics.length < LIMIT) {
                return undefined;
            }
            return lastPage.nextPage ?? undefined;
        },
        select: data =>
            data.pages.flatMap(page => normalizeSongs(page.musics)),
        enabled: debouncedText.length >= 3
    });

    const searchControllerId =
        debouncedText && debouncedText.length >= 3
            ? `SEARCH-${debouncedText}`
            : null;

    usePlaylistControllerRegistration(searchControllerId, {
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage
    });

    useEffect(() => {
        if (debouncedText && debouncedText.length >= 3 && songs && songs.length > 0) {
            usePlayer.getState().appendToQueue(`SEARCH-${debouncedText}`, songs);
        }
    }, [songs, debouncedText]);

    useEffect(() => {
        return () => {
            if (typingTimeout.current) clearTimeout(typingTimeout.current);
        };
    }, []);

    useEffect(() => {
        hasUserScrolled.current = false;
        onEndReachedCalledDuringMomentum.current = false;
    }, [debouncedText]);

    useEffect(() => {
        if (!isFetchingNextPage) {
            onEndReachedCalledDuringMomentum.current = false;
        }
    }, [isFetchingNextPage]);

    const handleChangeText = txt => {
        const val = typeof txt === "string" ? txt : "";
        hasUserScrolled.current = false;
        onEndReachedCalledDuringMomentum.current = false;
        if (typingTimeout.current) clearTimeout(typingTimeout.current);
        if (!val.trim()) {
            setDebouncedText("");
        } else {
            typingTimeout.current = setTimeout(() => setDebouncedText(val.trim()), 400);
        }
    };

    const handleScrollBeginDrag = () => {
        hasUserScrolled.current = true;
        onEndReachedCalledDuringMomentum.current = false;
    };

    const handleMomentumScrollBegin = () => {
        onEndReachedCalledDuringMomentum.current = false;
    };

    const handleLoadMore = () => {
        if (
            !hasUserScrolled.current ||
            onEndReachedCalledDuringMomentum.current ||
            !hasNextPage ||
            isFetchingNextPage ||
            isLoading ||
            isFetching ||
            songs.length <= 1
        ) {
            return;
        }
        onEndReachedCalledDuringMomentum.current = true;
        fetchNextPage();
    };

    return (
        <SafeAreaView top={true} style={styles.container}>
            <View style={styles.searchContainer}>
                <Host
                    colorScheme="dark"
                    matchContents={{ vertical: true }}
                    style={styles.searchHost}
                >
                    <DockedSearchBar
                        onQueryChange={handleChangeText}
                        modifiers={[fillMaxWidth()]}
                    >
                        <DockedSearchBar.Placeholder>
                            <ComposeText color="#8e8e93">
                                Search songs...
                            </ComposeText>
                        </DockedSearchBar.Placeholder>
                    </DockedSearchBar>
                </Host>
            </View>

            <SearchSelectionBar debouncedText={debouncedText} />

            <FlashList
                keyExtractor={item => item.id || item._id}
                data={songs}
                renderItem={({ item }) => (
                    <ListItem
                        ID={`SEARCH-${debouncedText}`}
                        item={item}
                        text={debouncedText}
                    />
                )}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingTop: 10, paddingBottom: 20 }}
                onEndReached={handleLoadMore}
                onEndReachedThreshold={0.2}
                onScrollBeginDrag={handleScrollBeginDrag}
                onMomentumScrollBegin={handleMomentumScrollBegin}
                ListFooterComponent={
                    isFetchingNextPage && songs.length > 1 ? (
                        <Host matchContents style={{ alignSelf: "center", marginVertical: 10 }}>
                            <Loader />
                        </Host>
                    ) : null
                }
                ListEmptyComponent={
                    isLoading ? (
                        <Host matchContents style={{ alignSelf: "center", marginTop: 20 }}>
                            <Loader />
                        </Host>
                    ) : debouncedText.length >= 3 ? (
                        <Text style={styles.statusText}>No Songs Found!</Text>
                    ) : null
                }
            />
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        position: "relative",
        top: 0,
        backgroundColor: "black"
    },
    searchContainer: {
        width: "100%",
        paddingHorizontal: 16,
        paddingBottom: 6
    },
    searchHost: {
        width: "100%"
    },
    statusText: {
        color: "#fac3ec",
        fontWeight: "900",
        textAlign: "center",
        marginTop: 10
    }
});

export default Search;
