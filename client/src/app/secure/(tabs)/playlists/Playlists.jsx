import { View, StyleSheet } from "react-native";
import Animated, {
  useAnimatedScrollHandler,
  useComposedEventHandler,
  useSharedValue,
} from "react-native-reanimated";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Host, LoadingIndicator as Loader } from "@expo/ui/jetpack-compose";

import ListFeedbackState from "@components/ListFeedbackState.jsx";
import ListItem from "@components/playlists/ListItem.jsx";
import CreatePlaylistCard from "@components/playlists/CreatePlaylistCard.jsx";
import Header from "@components/ListHeader.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";
import { SeasonalSkiaBackground } from "@components/SeasonalSkiaBackground";
import { useOptionalTheme } from "@context/ThemeContext";

import { fetchPlaylists } from "@controllers/playlists/fetch";
import { useTabBarScrollHandler } from "@hooks/useTabBarScroll";

import queryClient from "@services/queryClient";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);
const HEADER_HEIGHT = 200;

// Always-present rows, defined once at module level.
const FIXED_ROWS = [
  { _id: "CREATE_PLAYLIST", isCreateButton: true },
  {
    _id: "LOCAL_DOWNLOADS",
    name: "Downloads",
    isLocalDownloadsFolder: true,
    cover: null,
  },
];

const Playlists = () => {
  const theme = useOptionalTheme();
  // Scroll: shared values only, so scrolling never re-renders React.
  const scrollY = useSharedValue(0);
  const headerScroll = useAnimatedScrollHandler((e) => {
    scrollY.set(e.contentOffset.y);
  });
  const tabBarScroll = useTabBarScrollHandler();
  const onScroll = useComposedEventHandler([headerScroll, tabBarScroll]);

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
  const playlists = [...FIXED_ROWS, ...apiPlaylists];

  const handleRefresh = () => {
    queryClient.resetQueries({ queryKey: ["playlists"] });
  };

  const renderItem = ({ item, index }) => {
    if (item.isCreateButton) {
      return <CreatePlaylistCard index={index} scrollY={scrollY} />;
    }
    return <ListItem item={item} index={index} scrollY={scrollY} />;
  };

  // The list always has the 2 fixed rows, so ListEmptyComponent would never
  // show. Loading / error feedback goes in the footer instead.
  const renderStatus = () => {
    if (apiPlaylists.length > 0) return null;
    if (isLoading) {
      return (
        <Host matchContents style={styles.loader}>
          <Loader />
        </Host>
      );
    }
    if (isError) {
      return (
        <ListFeedbackState
          isError
          icon="albums-outline"
          title="Couldn't load playlists"
          subtitle="Check your connection and try again."
          onRetry={refetch}
        />
      );
    }
    return null;
  };

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme?.colors.background ?? "#0B0E14" },
      ]}
    >
      <SeasonalSkiaBackground particleCountOverride={52} />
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
        ListFooterComponent={
          <>
            {renderStatus()}
            {isFetchingNextPage && (
              <Host matchContents style={styles.loader}>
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
  loader: {
    alignSelf: "center",
    marginVertical: 14,
  },
});

export default Playlists;