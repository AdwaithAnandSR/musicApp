import { useState } from "react";
import { View, StyleSheet, Animated } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Host, LoadingIndicator as Loader } from "@expo/ui/jetpack-compose";

import ListFeedbackState from "@components/ListFeedbackState.jsx";
import ListItem from "@components/playlists/ListItem.jsx";
import CreatePlaylistCard from "@components/playlists/CreatePlaylistCard.jsx";
import Header from "@components/ListHeader.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";

import { fetchPlaylists } from "@controllers/playlists/fetch";

import queryClient from "@services/queryClient";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);
const HEADER_HEIGHT = 200;

const Playlists = () => {
    const [scrollY] = useState(() => new Animated.Value(0));

    const onScroll = Animated.event(
        [{ nativeEvent: { contentOffset: { y: scrollY } } }],
        { useNativeDriver: true },
    );

    const {
        data,
        isLoading,
        isError,
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage,
        refetch,
        isFetching,
    } = useInfiniteQuery({
        queryKey: ["playlists"],
        queryFn: fetchPlaylists,
        getNextPageParam: (lastPage) => lastPage.nextPage,
    });

    const apiPlaylists = data?.pages.flatMap((page) => page.playlists) || [];

    const playlists = [
        { _id: "CREATE_PLAYLIST", isCreateButton: true },
        {
            _id: "LOCAL_DOWNLOADS",
            name: "Downloads",
            isLocalDownloadsFolder: true,
            cover: null,
        },
        ...apiPlaylists,
    ];

    const handleRefresh = () => {
        queryClient.resetQueries({ queryKey: ["playlists"] });
    };

    const renderItem = ({ item, index }) => {
        if (item.isCreateButton) {
            return <CreatePlaylistCard index={index} scrollY={scrollY} />;
        }
        return <ListItem item={item} index={index} scrollY={scrollY} />;
    };

    return (
        <View style={styles.container}>
            <Header
                title="Playlists"
                scrollY={scrollY}
                containerStyles={{ height: HEADER_HEIGHT }}
            />

            <AnimatedFlashList
                data={playlists}
                keyExtractor={(item, index) => item._id || String(index)}
                renderItem={renderItem}
                showsVerticalScrollIndicator={false}
                ListEmptyComponent={
                    isLoading ? (
                        <Host matchContents style={{ alignSelf: "center" }}>
                            <Loader />
                        </Host>
                    ) : (
                        <ListFeedbackState
                            isError={isError}
                            icon="albums-outline"
                            title={
                                isError
                                    ? "Couldn't load playlists"
                                    : "No playlists yet"
                            }
                            subtitle={
                                isError
                                    ? "Check your connection and try again."
                                    : undefined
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
                contentContainerStyle={{
                    paddingTop: HEADER_HEIGHT,
                    paddingBottom: 12,
                }}
                onEndReached={() => {
                    if (hasNextPage && !isFetchingNextPage) fetchNextPage();
                }}
                onEndReachedThreshold={0.5}
                onScroll={onScroll}
                scrollEventThrottle={16}
                refreshing={isFetching && !isFetchingNextPage && !isLoading}
                onRefresh={handleRefresh}
            />
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: "black",
    },
});

export default Playlists;
