import { useEffect, useRef, useState } from "react";
import { View, StyleSheet } from "react-native";
import Animated, {
  useAnimatedScrollHandler,
  useComposedEventHandler,
  useSharedValue,
} from "react-native-reanimated";
import { FlashList } from "@shopify/flash-list";
import { useFocusEffect } from "expo-router";

import Header from "@components/ListHeader.jsx";
import ListFeedbackState from "@components/ListFeedbackState.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";
import ListItem from "@components/playlists/ListItem.jsx";
import { useTabBarScrollHandler } from "@hooks/useTabBarScroll";
import {
  fetchDownloadedPlaylistsWithStats,
  formatByteSize,
} from "@services/downloads/downloadQueries.js";
import { useDownloadStatus } from "@store/appState.store.js";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);
const HEADER_HEIGHT = 250;

const getPlaylistsSignature = (list) =>
  list
    .map(
      (p) =>
        `${p.id || p._id}:${p.songCount || 0}:${p.sizeBytes || 0}:${p.cover || ""}`,
    )
    .join("|");

// Keeps the old array (same reference → no re-render) when nothing changed.
const mergePlaylistsIfChanged = (prev, next) =>
  getPlaylistsSignature(prev) === getPlaylistsSignature(next) ? prev : next;

const DownloadedPlaylists = () => {
  // Scroll: shared values only, so scrolling never re-renders React.
  const scrollY = useSharedValue(0);
  const headerScroll = useAnimatedScrollHandler((e) => {
    scrollY.set(e.contentOffset.y);
  });
  const tabBarScroll = useTabBarScrollHandler();
  const onScroll = useComposedEventHandler([headerScroll, tabBarScroll]);

  const [playlists, setPlaylists] = useState([]);
  const inFlightRef = useRef(false);
  const reloadQueuedRef = useRef(false);

  // Coalesces overlapping reloads: if one is running, queue exactly one more.
  const loadPlaylists = async () => {
    if (inFlightRef.current) {
      reloadQueuedRef.current = true;
      return;
    }
    inFlightRef.current = true;
    try {
      do {
        reloadQueuedRef.current = false;
        const next = await fetchDownloadedPlaylistsWithStats();
        setPlaylists((prev) => mergePlaylistsIfChanged(prev, next));
      } while (reloadQueuedRef.current);
    } catch (err) {
      console.warn("Failed to load downloaded playlists", err);
    } finally {
      inFlightRef.current = false;
    }
  };

  // Load on screen focus. React Compiler keeps this callback stable, so it
  // runs on focus only (no useCallback needed).
  useFocusEffect(() => {
    loadPlaylists();
  });

  // Reload when a download finishes / is removed (skip the initial value,
  // the focus effect already loaded).
  const downloadVersion = useDownloadStatus((state) => state.downloadVersion);
  const lastDownloadVersionRef = useRef(downloadVersion);

  useEffect(() => {
    if (lastDownloadVersionRef.current === downloadVersion) return;
    lastDownloadVersionRef.current = downloadVersion;
    loadPlaylists();
  }, [downloadVersion]);

  const totalBytes = playlists.reduce((acc, p) => acc + (p.sizeBytes || 0), 0);
  const formattedSpace = formatByteSize(totalBytes);

  return (
    <View style={styles.container}>
      <Header
        title="Downloads"
        scrollY={scrollY}
        showBackButton={true}
        containerStyles={{ height: HEADER_HEIGHT }}
        total={formattedSpace ? `Space used: ${formattedSpace}` : " "}
      />

      <AnimatedFlashList
        data={playlists}
        keyExtractor={(item) => item.id || item._id}
        renderItem={({ item, index }) => (
          <ListItem item={item} index={index} scrollY={scrollY} />
        )}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <ListFeedbackState
            icon="download-outline"
            title="No downloaded playlists"
            subtitle="Download songs or playlists for offline playback."
          />
        }
        ListFooterComponent={<MiniPlayerSpacer />}
        contentContainerStyle={{
          paddingTop: HEADER_HEIGHT,
          paddingBottom: 12,
        }}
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
});

export default DownloadedPlaylists;
