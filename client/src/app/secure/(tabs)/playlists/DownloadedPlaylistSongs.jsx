import { useCallback, useEffect, useRef, useState } from "react";
import { View, StyleSheet, Alert } from "react-native";
import Animated, {
  useAnimatedScrollHandler,
  useComposedEventHandler,
  useSharedValue,
} from "react-native-reanimated";
import { FlashList } from "@shopify/flash-list";
import { useLocalSearchParams, router, useFocusEffect } from "expo-router";
import {
  Host,
  DockedSearchBar,
  Text as ComposeText,
} from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";

import Header from "@components/ListHeader.jsx";
import ListFeedbackState from "@components/ListFeedbackState.jsx";
import ListItem from "@components/ListItem.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";
import { useTabBarScrollHandler } from "@hooks/useTabBarScroll";
import { usePlaylistControllerRegistration } from "@hooks/usePlaylistControllerRegistration.js";
import {
  getDownloadedSongs,
  deleteDownloadedPlaylist,
} from "@services/downloads/downloadService.js";
import { usePlayer } from "@store/player.js";
import { useAppStatus, useDownloadStatus } from "@store/appState.store.js";
import { filterSongsByQuery } from "@utils/playlistUtils.js";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);
const HEADER_HEIGHT = 250;
const SEARCH_DEBOUNCE_MS = 300;
const EMPTY_ARRAY = [];

const songKey = (s) => s.id || s._id;

const DownloadedPlaylistSongs = () => {
  // Scroll: shared values only, so scrolling never re-renders React.
  const scrollY = useSharedValue(0);
  const headerScroll = useAnimatedScrollHandler((e) => {
    scrollY.set(e.contentOffset.y);
  });
  const tabBarScroll = useTabBarScrollHandler();
  const onScroll = useComposedEventHandler([headerScroll, tabBarScroll]);

  const flashListRef = useRef(null);
  const params = useLocalSearchParams();
  const currentSelectedPlaylist = useAppStatus(
    (state) => state.currentSelectedPlaylist,
  );
  const rawPlaylistId = String(
    params.playlistId ||
      currentSelectedPlaylist?._id ||
      currentSelectedPlaylist?.id ||
      "",
  );
  const playlistId = rawPlaylistId.replace(/^local-/, "");
  const listId = `local-${playlistId}`;
  const playlistName =
    params.playlistName ||
    currentSelectedPlaylist?.name ||
    "Downloaded Playlist";

  const [downloadedSongsState, setDownloadedSongsState] = useState(EMPTY_ARRAY);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const searchTimeout = useRef(null);

  // Progress updates keep this array reference stable. Only add/remove
  // operations replace it, so this subscription ignores progress ticks.
  const downloadingPlaylistSongs = useDownloadStatus(
    (state) =>
      state.downloadingPlaylists[playlistId] ||
      state.downloadingPlaylists[listId] ||
      EMPTY_ARRAY,
  );
  const [syncedDownloading, setSyncedDownloading] = useState(
    downloadingPlaylistSongs,
  );

  // De-duplicates concurrent loads for the same playlist. Never rejects:
  // errors are logged here, so callers (effects, focus, refresh) are safe.
  const loadPromiseRef = useRef(null);
  const loadSongs = useCallback(() => {
    if (!playlistId) return Promise.resolve();
    if (loadPromiseRef.current?.playlistId === playlistId) {
      return loadPromiseRef.current.promise;
    }

    const request = { playlistId, promise: null };
    request.promise = (async () => {
      try {
        const fetched = await getDownloadedSongs(playlistId);
        if (loadPromiseRef.current === request) {
          setDownloadedSongsState(fetched);
        }
      } catch (err) {
        console.warn("Failed to load downloaded songs", err);
      } finally {
        if (loadPromiseRef.current === request) {
          loadPromiseRef.current = null;
        }
      }
    })();
    loadPromiseRef.current = request;
    return request.promise;
  }, [playlistId]);

  // Load on screen focus. React Compiler keeps this callback stable, so it
  // runs on focus only (no useCallback needed).
  useFocusEffect(() => {
    loadSongs();
  });

  // Reload when a download finishes / is removed, or the playlist changes
  // (skip the initial values, the focus effect already loaded).
  const downloadVersion = useDownloadStatus((state) => state.downloadVersion);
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
  }, [downloadVersion, playlistId, loadSongs]);

  // Songs being downloaded: show additions immediately during render; on
  // removals (a song finished), reload first so it doesn't flicker out and back in.
  const displayDownloading =
    downloadingPlaylistSongs.length > syncedDownloading.length
      ? downloadingPlaylistSongs
      : syncedDownloading;

  useEffect(() => {
    if (downloadingPlaylistSongs === syncedDownloading) return;
    if (downloadingPlaylistSongs.length > syncedDownloading.length) return;

    let isMounted = true;
    loadSongs().then(() => {
      if (isMounted) setSyncedDownloading(downloadingPlaylistSongs);
    });
    return () => {
      isMounted = false;
    };
  }, [downloadingPlaylistSongs, syncedDownloading, playlistId, loadSongs]);

  useEffect(() => () => clearTimeout(searchTimeout.current), []);

  const downloadedIds = new Set(downloadedSongsState.map(songKey));
  const songs = [
    ...downloadedSongsState,
    ...displayDownloading.filter((s) => !downloadedIds.has(songKey(s))),
  ];

  const cleanSearch = debouncedSearch.toLowerCase();
  const displayedSongs = filterSongsByQuery(songs, cleanSearch);

  usePlaylistControllerRegistration(playlistId ? listId : null, {
    fetchNextPage: async () => {},
    hasNextPage: false,
    isFetchingNextPage: false,
    pagination: playlistId
      ? {
          source: "local",
          playlistId,
          nextPageParam: null,
          search: debouncedSearch || null,
        }
      : null,
  });

  // DockedSearchBar is uncontrolled: only the debounced value is state.
  const handleSearchChange = (query) => {
    const text = typeof query === "string" ? query.trim() : "";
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

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadSongs();
    } finally {
      setRefreshing(false);
    }
  };

  const scrollToMiddle = (targetIndex) => {
    if (typeof targetIndex === "number") {
      if (targetIndex === 0) {
        flashListRef.current?.scrollToOffset({ offset: 0, animated: true });
      } else {
        flashListRef.current?.scrollToIndex({
          index: targetIndex,
          animated: true,
          viewPosition: 0.3,
        });
      }
      return;
    }

    const { currentTrackId, currentPlaylistId } = usePlayer.getState();
    if (currentPlaylistId === listId && currentTrackId) {
      const index = displayedSongs.findIndex(
        (s) => songKey(s) === currentTrackId,
      );
      if (index !== -1) {
        flashListRef.current?.scrollToIndex({
          index,
          animated: true,
          viewPosition: 0.3,
        });
      }
    }
  };

  const handleDeletePlaylist = () => {
    Alert.alert(
      "Delete Download",
      "Remove this playlist and all downloaded songs from device?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteDownloadedPlaylist(playlistId);
              router.back();
            } catch (err) {
              console.warn("Failed to delete downloaded playlist", err);
              Alert.alert("Couldn't delete", "Please try again.");
            }
          },
        },
      ],
    );
  };

  const handlePlayShuffled = () => {
    if (!songs.length) return;
    usePlayer.getState().changePlaylistAndPlay({
      playlistId: listId,
      trackId: null,
      tracksOverride: songs,
      isLocal: true,
      isLocalPlaylist: true,
      isRandomPlaylist: true,
      randomSeed: Math.random(),
    });
  };

  return (
    <View style={styles.container}>
      <Header
        title={playlistName}
        scrollY={scrollY}
        scrollToMiddle={scrollToMiddle}
        ID={listId}
        showBackButton={true}
        containerStyles={{ height: HEADER_HEIGHT }}
        onPlayShuffled={handlePlayShuffled}
        onDelete={handleDeletePlaylist}
      />

      <AnimatedFlashList
        ref={flashListRef}
        data={displayedSongs}
        keyExtractor={songKey}
        renderItem={({ item }) => (
          <ListItem ID={listId} item={item} text={debouncedSearch} />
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
          paddingBottom: 12,
        }}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        onScroll={onScroll}
        scrollEventThrottle={16}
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

export default DownloadedPlaylistSongs;