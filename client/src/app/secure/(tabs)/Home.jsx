import { useRef, useState } from "react";
import { View, Animated } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Host, LoadingIndicator as Loader } from '@expo/ui/jetpack-compose';

import { fetchSongs } from "@controllers/song.controller.js";
import ListFeedbackState from "@components/ListFeedbackState.jsx";
import ListItem from "@components/ListItem.jsx";
import Header from "@components/ListHeader.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";

import { usePlaylistControllerRegistration } from "@hooks/usePlaylistControllerRegistration.js";
import { usePlayer } from "@store/player";
import queryClient from "@services/queryClient";
import { normalizeSong } from "@utils/playlistUtils.js";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);
const HEADER_HEIGHT = 200;

const Home = () => {
    const [scrollY] = useState(() => new Animated.Value(0));
    const flashListRef = useRef();

    const {
        data: allSongs = [],
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage,
        isLoading,
        isError,
        refetch,
        isFetching
    } = useInfiniteQuery({
        queryKey: ["HOME"],
        queryFn: fetchSongs,
        initialPageParam: { startAt: 0 },
        getNextPageParam: lastPage =>
            lastPage?.hasMore && lastPage?.nextCursor != null
                ? { startAt: 0, cursor: lastPage.nextCursor }
                : undefined,
        select: data => [
            ...new Map(
                data.pages
                    .flatMap(p => p.musics || [])
                    .map(song => [song._id, normalizeSong(song)])
            ).values()
        ]
    });

    usePlaylistControllerRegistration("HOME", {
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage
    });

    const handleRefresh = () => {
        queryClient.resetQueries({ queryKey: ["HOME"] });
    };

    const scrollToMiddle = targetIndex => {
        if (typeof targetIndex === "number") {
            if (targetIndex === 0) {
                flashListRef.current?.scrollToOffset({ offset: 0, animated: true });
            } else {
                flashListRef.current?.scrollToIndex({ index: targetIndex, viewPosition: 0.3 });
            }
            return;
        }
        const { currentTrackId, currentPlaylistId } = usePlayer.getState();
        if (currentPlaylistId === "HOME" && currentTrackId) {
            const index = allSongs.findIndex(s => (s.id || s._id) === currentTrackId);
            if (index !== -1) {
                flashListRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.3 });
            }
        }
    };

    return (
        <View style={{ flex: 1, backgroundColor: "black" }}>
            <Header
                title="Musics"
                scrollY={scrollY}
                scrollToMiddle={scrollToMiddle}
                ID={"HOME"}
                showAccountButton={true}
                containerStyles={{ height: HEADER_HEIGHT }}
            />

            <AnimatedFlashList
                ref={flashListRef}
                data={allSongs}
                renderItem={({ item }) => <ListItem ID="HOME" item={item} />}
                showsVerticalScrollIndicator={false}
                keyExtractor={item => item.id || item._id}
                onEndReachedThreshold={0.5}
                onEndReached={() => {
                    if (!isFetchingNextPage && hasNextPage) fetchNextPage();
                }}
                contentContainerStyle={{
                    paddingBottom: 12,
                    paddingTop: HEADER_HEIGHT + 10
                }}
                ListEmptyComponent={
                    isLoading ? (
                        <Host matchContents style={{ alignSelf: "center" }}>
                            <Loader />
                        </Host>
                    ) : (
                        <ListFeedbackState
                            isError={isError}
                            title={isError ? "Couldn't load songs" : "No songs yet"}
                            subtitle={
                                isError
                                    ? "Check your connection and try again."
                                    : "Pull down to refresh your library."
                            }
                            onRetry={isError ? refetch : undefined}
                        />
                    )
                }
                ListFooterComponent={
                    <>
                        {isFetchingNextPage && (
                            <Host matchContents style={{ alignSelf: "center" }}>
                                <Loader />
                            </Host>
                        )}
                        <MiniPlayerSpacer />
                    </>
                }
                onScroll={Animated.event(
                    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
                    { useNativeDriver: true }
                )}
                refreshing={isFetching && !isFetchingNextPage && !isLoading}
                onRefresh={handleRefresh}
            />
        </View>
    );
};

export default Home;
