import { useCallback, useEffect, useRef, useState } from "react";
import { View, StyleSheet } from "react-native";
import Animated, {
  useAnimatedScrollHandler,
  useComposedEventHandler,
  useSharedValue,
} from "react-native-reanimated";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  Host,
  LoadingIndicator as Loader,
  DockedSearchBar,
  Text as ComposeText,
} from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";

import ListFeedbackState from "@components/ListFeedbackState.jsx";
import ListItem from "@components/playlists/ListItem.jsx";
import Header from "@components/ListHeader.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";
import { useTabBarScrollHandler } from "@hooks/useTabBarScroll";

import { fetchArtists } from "@controllers/playlists/fetch";

import queryClient from "@services/queryClient";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);
const HEADER_HEIGHT = 200;
const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;
const SCROLLED_PAST_PX = 20;

const matchesName = (item, needle) =>
  item?.name?.toLowerCase().includes(needle);

const ArtistsPlaylists = () => {
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const searchTimeout = useRef(null);
  const needle = debouncedSearch.toLowerCase();

  // --- Scroll state: all shared values, written on the UI thread. ---
  // No per-frame JS listener any more; handleEndReached just reads them.
  const scrollY = useSharedValue(0);
  const hasUserScrolled = useSharedValue(false);
  const endReachedLocked = useSharedValue(false); // once per drag / momentum

  const listScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      const y = e.contentOffset.y;
      scrollY.set(y);
      if (y > SCROLLED_PAST_PX) hasUserScrolled.set(true);
    },
    onBeginDrag: () => {
      hasUserScrolled.set(true);
      endReachedLocked.set(false);
    },
    onMomentumBegin: () => {
      endReachedLocked.set(false);
    },
  });
  const tabBarScroll = useTabBarScrollHandler();
  const onScroll = useComposedEventHandler([listScroll, tabBarScroll]);

  const resetPagingGuards = useCallback(() => {
    hasUserScrolled.set(false);
    endReachedLocked.set(false);
  }, [hasUserScrolled, endReachedLocked]);

  // DockedSearchBar is uncontrolled, so the typed text doesn't need to live
  // in state: typing no longer re-renders the screen, only the debounced
  // value does.
  const handleSearchChange = (query) => {
    const text = typeof query === "string" ? query.trim() : "";
    resetPagingGuards();
    clearTimeout(searchTimeout.current);
    if (!text) {
      setDebouncedSearch("");
    } else {
      searchTimeout.current = setTimeout(
        () => setDebouncedSearch(text),
        SEARCH_DEBOUNCE_MS,
      );
    }
  };

  useEffect(() => () => clearTimeout(searchTimeout.current), []);

  useEffect(() => {
    resetPagingGuards();
  }, [debouncedSearch, resetPagingGuards]);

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
    queryKey: ["artists_playlists", debouncedSearch],
    queryFn: ({ pageParam = 1, signal }) =>
      fetchArtists({ pageParam, search: debouncedSearch, signal }),
    getNextPageParam: (lastPage, allPages) => {
      // Fewer than a full page → no more pages
      if (!lastPage?.playlists || lastPage.playlists.length < PAGE_SIZE) {
        return undefined;
      }

      if (needle) {
        const isServerFiltered = lastPage.playlists.every((p) =>
          matchesName(p, needle),
        );
        // Server returned unfiltered results and we already have matches:
        // stop paginating.
        if (!isServerFiltered) {
          const hasMatches = (allPages || []).some((p) =>
            (p.playlists || []).some((item) => matchesName(item, needle)),
          );
          if (hasMatches) return undefined;
        }
      }

      return lastPage.nextPage ?? undefined;
    },
  });

  useEffect(() => {
    if (!isFetchingNextPage) endReachedLocked.set(false);
  }, [isFetchingNextPage, endReachedLocked]);

  const rawPlaylists = data?.pages.flatMap((page) => page.playlists) || [];
  const playlists = needle
    ? rawPlaylists.filter((p) => matchesName(p, needle))
    : rawPlaylists;

  const handleRefresh = () => {
    resetPagingGuards();
    // resetQueries already refetches the active query; an extra refetch()
    // here would fire a second request.
    queryClient.resetQueries({ queryKey: ["artists_playlists"] });
  };

  const handleEndReached = () => {
    // Load the next page only when the user really scrolled down to it
    // (never on mount / layout), once per gesture, and only if there is one.
    if (
      !hasUserScrolled.get() ||
      scrollY.get() <= SCROLLED_PAST_PX ||
      endReachedLocked.get() ||
      !hasNextPage ||
      isFetchingNextPage ||
      isLoading ||
      isFetching ||
      playlists.length <= 1
    ) {
      return;
    }

    endReachedLocked.set(true);
    fetchNextPage();
  };

  return (
    <View style={styles.container}>
      <Header
        title="Artists"
        scrollY={scrollY}
        showBackButton={true}
        containerStyles={{ height: HEADER_HEIGHT }}
      />

      <AnimatedFlashList
        data={playlists}
        keyExtractor={(item, index) => item._id || String(index)}
        renderItem={({ item, index }) => (
          <ListItem item={item} index={index} scrollY={scrollY} />
        )}
        showsVerticalScrollIndicator={false}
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
                    Search artist name...
                  </ComposeText>
                </DockedSearchBar.Placeholder>
              </DockedSearchBar>
            </Host>
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <Host matchContents style={{ alignSelf: "center" }}>
              <Loader />
            </Host>
          ) : (
            <ListFeedbackState
              isError={isError}
              icon="people-outline"
              title={
                isError
                  ? "Couldn't load artists"
                  : debouncedSearch
                    ? `No artists found for "${debouncedSearch}"`
                    : "No artists found"
              }
              subtitle={
                isError ? "Check your connection and try again." : undefined
              }
              onRetry={isError ? refetch : undefined}
            />
          )
        }
        ListFooterComponent={
          <>
            {isFetchingNextPage && playlists.length > 1 ? (
              <Host
                matchContents
                style={{ alignSelf: "center", marginVertical: 10 }}
              >
                <Loader />
              </Host>
            ) : null}
            <MiniPlayerSpacer />
          </>
        }
        contentContainerStyle={{
          paddingTop: HEADER_HEIGHT,
          paddingBottom: 12,
        }}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.2}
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
    backgroundColor: "transparent",
  },
  searchContainer: {
    width: "100%",
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  searchHost: {
    width: "100%",
  },
});

export default ArtistsPlaylists;