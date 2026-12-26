import { useCallback, useRef, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  runOnJS,
  useAnimatedScrollHandler,
  useComposedEventHandler,
  useSharedValue,
} from "react-native-reanimated";
import { useLocalSearchParams } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  Host,
  LoadingIndicator as Loader,
  DockedSearchBar,
  Text as ComposeText,
} from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";

import DownloadOptionsModal from "@components/playlists/DownloadOptionsModal.jsx";
import { downloadPendingPlaylistSongs } from "@controllers/downloads/downloadActions.js";
import { usePlaylistControllerRegistration } from "@hooks/usePlaylistControllerRegistration.js";
import { useTabBarScrollHandler } from "@hooks/useTabBarScroll";
import { useAppStatus } from "@store/appState.store.js";
import { usePlayer } from "@store/player";
import { getPlaylistSongs } from "@controllers/playlists/fetch";
import searchSongs from "@controllers/search.controller.js";
import queryClient from "@services/queryClient";
import {
  filterSongsByQuery,
  getRecentlyAddedHeaderLabel,
  normalizeSongs,
} from "@utils/playlistUtils.js";
import {
  buildSmartVirtualSongs,
  derivePageSeed,
  shuffleSongsWithSeed,
} from "@utils/smartSearchUtils.js";

import ListFeedbackState from "@components/ListFeedbackState.jsx";
import ListItem from "@components/ListItem.jsx";
import Header from "@components/ListHeader.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);

const PAGE_LIMIT = 50;
const SMART_PAGE_LIMIT = 50;
const HEADER_HEIGHT = 250;
const SEARCH_DEBOUNCE_MS = 300;
const SCROLLED_PAST_PX = 20;
const RECENTLY_ADDED_ID = "6a3e689cfba948ae55682fe3";
const EMPTY_ARRAY = [];

const songKey = (s) => s?.id || s?._id;

// impactAsync returns a promise, so a try/catch around it never caught
// anything; swallow the rejection on the promise instead.
const haptic = (style) => {
  Haptics.impactAsync(style).catch(() => {});
};

const closePopUp = () => {
  const { popUpOption, setPopUpOption } = useAppStatus.getState();
  if (popUpOption.y !== -1) setPopUpOption(-1, null, null);
};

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
  // --- Scroll state: all shared values, written on the UI thread. ---
  // No per-frame JS listener; handleEndReached just reads them.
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
      runOnJS(closePopUp)(); // once per drag, not every frame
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

  const flashListRef = useRef(null);
  const {
    playlistId,
    playlistName,
    artistName,
    isVirtual,
    smartQuery,
    smartGroupId,
    smartHasMore,
    smartNextOffset,
    smartTotalCount,
    songs: songsParam,
  } = useLocalSearchParams();
  const computedPlaylistId = artistName ? `artist_${artistName}` : playlistId;

  const [debouncedSearch, setDebouncedSearch] = useState("");
  const searchTimeout = useRef(null);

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
    (state) => state.currentSelectedPlaylist,
  );
  const selectedId =
    currentSelectedPlaylist?._id || currentSelectedPlaylist?.id;

  const isVirtualPlaylist =
    isVirtual === "true" ||
    Boolean(
      currentSelectedPlaylist?.isVirtualPlaylist &&
      selectedId === computedPlaylistId,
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
  const isSmartVirtualPlaylist = Boolean(
    isVirtualPlaylist && resolvedSmartQuery,
  );

  const cachedPlaylist = (
    queryClient
      .getQueryData(["playlists"])
      ?.pages?.flatMap((page) => page.playlists) || []
  ).find((p) => (p._id || p.id) === playlistId);

  const resolvedPlaylistName =
    playlistName ||
    currentSelectedPlaylist?.name ||
    cachedPlaylist?.name ||
    "Playlist";

  const description =
    currentSelectedPlaylist?.desc ||
    currentSelectedPlaylist?.description ||
    cachedPlaylist?.desc ||
    cachedPlaylist?.description;

  const displayFooterText = description?.trim()
    ? description.trim()
    : resolvedPlaylistName;

  const queryKey = isRandom
    ? [computedPlaylistId, "random", seed]
    : [computedPlaylistId];

  // --- Remote (normal) playlist ---
  const {
    data: remoteSongs = EMPTY_ARRAY,
    isLoading: isRemoteLoading,
    isError: isRemoteError,
    refetch: refetchRemote,
    fetchNextPage: fetchRemoteNextPage,
    hasNextPage: hasRemoteNextPage,
    isFetchingNextPage: isFetchingRemoteNextPage,
    isFetching: isRemoteFetching,
  } = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam = null }) =>
      getPlaylistSongs({
        limit: PAGE_LIMIT,
        playlistId,
        artistName,
        pageParam,
        random: isRandom,
        seed,
      }),
    getNextPageParam: (lastPage) => lastPage?.nextCursor ?? undefined,
    select: (data) => data.pages.flatMap((page) => normalizeSongs(page.musics)),
    enabled: !isVirtualPlaylist,
  });

  // --- Virtual playlist (React Compiler caches these, no useMemo) ---
  let virtualBaseSongs = EMPTY_ARRAY;
  if (isVirtualPlaylist) {
    if (
      selectedId === computedPlaylistId &&
      Array.isArray(currentSelectedPlaylist?.songs)
    ) {
      // Shared normalized references from search.controller / Search stay intact without re-cloning.
      virtualBaseSongs = normalizeSongs(currentSelectedPlaylist.songs);
    } else if (typeof songsParam === "string" && songsParam.trim()) {
      try {
        virtualBaseSongs = normalizeSongs(JSON.parse(songsParam));
      } catch (_) {
        virtualBaseSongs = EMPTY_ARRAY;
      }
    } else {
      const cachedVirtual = queryClient.getQueryData([computedPlaylistId]);
      virtualBaseSongs = normalizeSongs(
        cachedVirtual?.pages?.flatMap((page) => page.musics || []),
      );
    }
  }

  const parsedParamOffset =
    typeof smartNextOffset === "string" && smartNextOffset.trim()
      ? Number.parseInt(smartNextOffset, 10)
      : NaN;
  const initialSmartNextOffset =
    Number.isFinite(parsedParamOffset) && parsedParamOffset >= 0
      ? parsedParamOffset
      : typeof currentSelectedPlaylist?.smartNextOffset === "number" &&
          currentSelectedPlaylist.smartNextOffset >= 0
        ? currentSelectedPlaylist.smartNextOffset
        : virtualBaseSongs.length;

  const parsedParamTotal =
    typeof smartTotalCount === "string" && smartTotalCount.trim()
      ? Number.parseInt(smartTotalCount, 10)
      : NaN;
  const initialSmartTotalCount =
    Number.isFinite(parsedParamTotal) && parsedParamTotal >= 0
      ? parsedParamTotal
      : typeof currentSelectedPlaylist?.smartTotalCount === "number" &&
          currentSelectedPlaylist.smartTotalCount >= 0
        ? currentSelectedPlaylist.smartTotalCount
        : null;

  const initialSmartHasMore =
    smartHasMore === "true" ||
    Boolean(currentSelectedPlaylist?.smartHasMore) ||
    (resolvedSmartGroupId === "all" &&
      ((initialSmartTotalCount !== null &&
        initialSmartTotalCount > virtualBaseSongs.length) ||
        virtualBaseSongs.length >= 100));

  const initialSeedSignature = `${virtualBaseSongs.length}:${initialSmartNextOffset}:${initialSmartTotalCount ?? ""}:${initialSmartHasMore ? 1 : 0}`;

  const smartQueryKey = [
    "SMART_VIRTUAL_PLAYLIST",
    computedPlaylistId,
    resolvedSmartQuery,
    resolvedSmartGroupId,
    initialSeedSignature,
  ];

  const smartVirtualQuery = useInfiniteQuery({
    queryKey: smartQueryKey,
    queryFn: async ({ pageParam, signal }) => {
      const offset =
        pageParam &&
        typeof pageParam === "object" &&
        typeof pageParam.offset === "number"
          ? pageParam.offset
          : initialSmartNextOffset;
      const page =
        pageParam &&
        typeof pageParam === "object" &&
        typeof pageParam.page === "number"
          ? pageParam.page
          : 1;
      const pageData = await searchSongs({
        query: resolvedSmartQuery,
        page,
        offset,
        limit: SMART_PAGE_LIMIT,
        group: resolvedSmartGroupId,
        signal,
      });

      const queueState = usePlayer.getState();
      if (
        queueState.currentPlaylistId === computedPlaylistId &&
        Array.isArray(pageData?.songs) &&
        pageData.songs.length > 0
      ) {
        const existingPages =
          queryClient.getQueryData(smartQueryKey)?.pages || [];
        const seenIds = new Set();
        for (const existingPage of existingPages) {
          for (const existingSong of existingPage?.songs || []) {
            const id = songKey(existingSong);
            if (id) seenIds.add(id);
          }
        }
        const pageUnique = [];
        for (const song of pageData.songs) {
          const id = songKey(song);
          if (!id || seenIds.has(id)) continue;
          seenIds.add(id);
          pageUnique.push(song);
        }
        if (pageUnique.length > 0) {
          const pageRandom = Boolean(queueState.isRandomPlaylist);
          const pageSeed = pageRandom ? queueState.randomSeed : null;
          const pageTracks = pageRandom
            ? shuffleSongsWithSeed(
                pageUnique,
                derivePageSeed(pageSeed, existingPages.length),
              )
            : pageUnique;
          await queueState.appendToQueue(
            computedPlaylistId,
            pageTracks,
            pageRandom,
            pageSeed,
          );
        }
      }

      return pageData;
    },
    initialPageParam: { offset: 0 },
    initialData: isSmartVirtualPlaylist
      ? {
          pages: [
            {
              songs: virtualBaseSongs,
              hasMore: initialSmartHasMore,
              nextPage: initialSmartHasMore ? 2 : null,
              nextOffset: initialSmartHasMore ? initialSmartNextOffset : null,
              totalCount: initialSmartTotalCount,
            },
          ],
          pageParams: [{ offset: 0 }],
        }
      : undefined,
    getNextPageParam: (lastPage) => {
      if (!lastPage?.hasMore) return undefined;
      if (
        typeof lastPage?.nextOffset === "number" &&
        Number.isFinite(lastPage.nextOffset) &&
        lastPage.nextOffset >= 0
      ) {
        return { offset: lastPage.nextOffset };
      }
      return lastPage?.nextPage ? { page: lastPage.nextPage } : undefined;
    },
    enabled: isSmartVirtualPlaylist,
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });

  const smartLoadedSongs = isSmartVirtualPlaylist
    ? buildSmartVirtualSongs(smartVirtualQuery.data?.pages, virtualBaseSongs, {
        isRandom,
        seed,
      })
    : EMPTY_ARRAY;

  const songs = !isVirtualPlaylist
    ? remoteSongs
    : isSmartVirtualPlaylist
      ? smartLoadedSongs
      : isRandom
        ? shuffleSongsWithSeed(virtualBaseSongs, seed)
        : virtualBaseSongs;

  // --- Unified paging state for whichever source is active ---
  const isLoading = isVirtualPlaylist ? false : isRemoteLoading;
  const fetchNextPage = isSmartVirtualPlaylist
    ? smartVirtualQuery.fetchNextPage
    : fetchRemoteNextPage;
  const hasNextPage = isSmartVirtualPlaylist
    ? Boolean(smartVirtualQuery.hasNextPage)
    : !isVirtualPlaylist && Boolean(hasRemoteNextPage);
  const isFetchingNextPage = isSmartVirtualPlaylist
    ? smartVirtualQuery.isFetchingNextPage
    : !isVirtualPlaylist && isFetchingRemoteNextPage;
  const isFetching = isSmartVirtualPlaylist
    ? smartVirtualQuery.isFetching
    : !isVirtualPlaylist && isRemoteFetching;

  const isLocalPlaylistParam =
    typeof computedPlaylistId === "string" &&
    computedPlaylistId.startsWith("local-");
  const remoteQueryData = !isVirtualPlaylist
    ? queryClient.getQueryData(queryKey)
    : null;
  const lastRemotePage =
    remoteQueryData?.pages?.[remoteQueryData.pages.length - 1];
  const smartPages = smartVirtualQuery.data?.pages;
  const lastSmartPage = smartPages?.[smartPages.length - 1];
  let smartNextPageParam = null;
  if (lastSmartPage?.hasMore) {
    if (
      typeof lastSmartPage.nextOffset === "number" &&
      Number.isFinite(lastSmartPage.nextOffset) &&
      lastSmartPage.nextOffset >= 0
    ) {
      smartNextPageParam = { offset: lastSmartPage.nextOffset };
    } else if (lastSmartPage.nextPage) {
      smartNextPageParam = { page: lastSmartPage.nextPage };
    }
  }

  const activePagination = isSmartVirtualPlaylist
    ? {
        source: "smart-search",
        query: resolvedSmartQuery,
        group: resolvedSmartGroupId,
        limit: SMART_PAGE_LIMIT,
        random: Boolean(isRandom),
        seed: isRandom ? seed : null,
        search: debouncedSearch || null,
        nextPageParam: smartNextPageParam,
      }
    : isVirtualPlaylist
      ? null
      : isLocalPlaylistParam
        ? {
            source: "local",
            playlistId: String(computedPlaylistId).replace(/^local-/, ""),
            random: Boolean(isRandom),
            seed: isRandom ? seed : null,
            nextPageParam: null,
            search: debouncedSearch || null,
          }
        : computedPlaylistId
          ? {
              source: artistName ? "artist" : "playlist",
              playlistId: computedPlaylistId,
              artistName: artistName || null,
              random: Boolean(isRandom),
              seed: isRandom ? seed : null,
              limit: PAGE_LIMIT,
              search: debouncedSearch || null,
              nextPageParam:
                hasRemoteNextPage && lastRemotePage?.nextCursor != null
                  ? lastRemotePage.nextCursor
                  : null,
            }
          : null;

  const lastSyncedVirtualRef = useRef({ key: null, signature: null });

  // Keep the player queue / cache in sync for virtual playlists.
  useEffect(() => {
    if (!isVirtualPlaylist || !computedPlaylistId) return;
    const targetKey = isRandom
      ? [computedPlaylistId, "random", seed]
      : [computedPlaylistId];
    const keyId = `${computedPlaylistId}:${isRandom ? 1 : 0}:${isRandom ? seed : ""}`;
    const signature = songs.map(songKey).join(",");

    if (
      lastSyncedVirtualRef.current.key === keyId &&
      lastSyncedVirtualRef.current.signature === signature
    ) {
      return;
    }
    lastSyncedVirtualRef.current = { key: keyId, signature };

    queryClient.setQueryData(targetKey, {
      pages: [{ musics: songs, nextCursor: null }],
      pageParams: [null],
    });

    const playerState = usePlayer.getState();
    if (playerState.currentPlaylistId !== computedPlaylistId) return;
    const existingIds = new Set(
      playerState.queue.map((t) => t?._id || t?.id).filter(Boolean),
    );
    const unseenSongs = songs.filter((s) => {
      const id = songKey(s);
      return id && !existingIds.has(id);
    });
    if (unseenSongs.length > 0) {
      playerState.appendToQueue(
        computedPlaylistId,
        unseenSongs,
        isRandom,
        seed,
      );
    }
  }, [isVirtualPlaylist, computedPlaylistId, isRandom, seed, songs]);

  // --- Search (DockedSearchBar is uncontrolled: only the debounced value
  // is state, so typing doesn't re-render the screen) ---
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

  useEffect(() => {
    if (!isFetchingNextPage) endReachedLocked.set(false);
  }, [isFetchingNextPage, endReachedLocked]);

  const cleanSearch = debouncedSearch.toLowerCase();

  // 1. Search the already-loaded songs first
  const localMatches = cleanSearch
    ? filterSongsByQuery(songs, cleanSearch)
    : EMPTY_ARRAY;

  // 2. Ask the server when nothing loaded matches OR when < 10 local matches exist
  // and unloaded remote pages (2..N) remain so later pages aren't missed.
  const isSearchingServer = Boolean(
    !isVirtualPlaylist &&
      cleanSearch &&
      (localMatches.length === 0 ||
        (localMatches.length < 10 && hasRemoteNextPage)),
  );

  const {
    data: serverSearchResults = EMPTY_ARRAY,
    isLoading: isServerSearchLoading,
    isError: isServerSearchError,
    refetch: refetchServerSearch,
  } = useQuery({
    queryKey: ["playlist_song_search", computedPlaylistId, cleanSearch],
    queryFn: async ({ signal }) => {
      const data = await getPlaylistSongs({
        limit: PAGE_LIMIT,
        playlistId,
        artistName,
        search: cleanSearch,
        signal,
      });
      return normalizeSongs(data?.musics);
    },
    enabled: isSearchingServer,
  });

  let displayedSongs = !cleanSearch ? songs : localMatches;
  if (cleanSearch && isSearchingServer && serverSearchResults.length > 0) {
    if (localMatches.length === 0) {
      displayedSongs = serverSearchResults;
    } else {
      const seen = new Set();
      const merged = [];
      for (const s of [...localMatches, ...serverSearchResults]) {
        const id = songKey(s);
        if (id && !seen.has(id)) {
          seen.add(id);
          merged.push(s);
        }
      }
      displayedSongs = merged;
    }
  }

  const hasLoadError =
    isSearchingServer && localMatches.length === 0
      ? isServerSearchError
      : !isVirtualPlaylist && isRemoteError;

  // --- Shuffle ---
  const handleToggleRandom = () => {
    haptic(Haptics.ImpactFeedbackStyle.Medium);
    if (!isRandom) {
      setSeed(Math.random());
      setIsRandom(true);
    } else {
      setIsRandom(false);
    }
  };

  const handleReshuffle = () => {
    haptic(Haptics.ImpactFeedbackStyle.Light);
    setSeed(Math.random());
  };

  const playShuffled = (tracks, newSeed) => {
    if (tracks.length === 0) return;
    usePlayer.getState().changePlaylistAndPlay({
      playlistId: computedPlaylistId,
      trackId: songKey(tracks[0]),
      tracksOverride: tracks,
      isRandomPlaylist: true,
      randomSeed: newSeed,
    });
  };

  const handlePlayShuffled = async () => {
    haptic(Haptics.ImpactFeedbackStyle.Heavy);

    const newSeed = Math.random();
    const newQueryKey = [computedPlaylistId, "random", newSeed];

    if (isVirtualPlaylist) {
      const targetTracks = isSmartVirtualPlaylist
        ? buildSmartVirtualSongs(
            smartVirtualQuery.data?.pages,
            virtualBaseSongs,
            { isRandom: true, seed: newSeed },
          )
        : shuffleSongsWithSeed(virtualBaseSongs, newSeed);
      queryClient.setQueryData(newQueryKey, {
        pages: [{ musics: targetTracks, nextCursor: null }],
        pageParams: [null],
      });
      setSeed(newSeed);
      setIsRandom(true);
      playShuffled(targetTracks, newSeed);
      return;
    }

    let targetTracks = EMPTY_ARRAY;
    try {
      const data = await queryClient.fetchInfiniteQuery({
        queryKey: newQueryKey,
        queryFn: ({ pageParam = null }) =>
          getPlaylistSongs({
            limit: PAGE_LIMIT,
            playlistId,
            artistName,
            pageParam,
            random: true,
            seed: newSeed,
          }),
        initialPageParam: null,
        getNextPageParam: (lastPage) => lastPage?.nextCursor ?? undefined,
      });
      targetTracks = normalizeSongs(data?.pages?.[0]?.musics);
    } catch (err) {
      console.warn("handlePlayShuffled: fetch failed", err);
    }

    setSeed(newSeed);
    setIsRandom(true);

    // Offline / failed fetch: shuffle what's already loaded.
    if (!targetTracks.length && songs.length > 0) {
      targetTracks = shuffleSongsWithSeed(songs, newSeed);
    }

    playShuffled(targetTracks, newSeed);
  };

  const handleRefresh = () => {
    resetPagingGuards();
    if (isRandom) {
      setSeed(Math.random());
    } else if (!isVirtualPlaylist) {
      queryClient.resetQueries({ queryKey });
    }
  };

  usePlaylistControllerRegistration(computedPlaylistId, {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    pagination: activePagination,
  });

  // New shuffle order → back to the top.
  useEffect(() => {
    flashListRef.current?.scrollToOffset?.({ offset: 0, animated: true });
  }, [isRandom, seed]);

  const isRecentlyAdded = playlistId === RECENTLY_ADDED_ID;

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
    if (currentPlaylistId === computedPlaylistId && currentTrackId) {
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

  const handleDownloadSelect = (
    numSongs,
    concurrency = 1,
    downloadVideo = false,
  ) =>
    downloadPendingPlaylistSongs({
      computedPlaylistId,
      playlistName: resolvedPlaylistName,
      description,
      artistName,
      cover: currentSelectedPlaylist?.cover || null,
      songs,
      numSongs,
      concurrency,
      downloadVideo,
    });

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

    // Normal playlists: only after a real downward scroll, once per gesture.
    if (
      !isSmartVirtualPlaylist &&
      (!hasUserScrolled.get() ||
        scrollY.get() <= SCROLLED_PAST_PX ||
        endReachedLocked.get())
    ) {
      return;
    }

    endReachedLocked.set(true);
    fetchNextPage();
  };

  const resolvedSmartTotalCount = isSmartVirtualPlaylist
    ? (smartVirtualQuery.data?.pages?.reduce(
        (latest, p) =>
          typeof p?.totalCount === "number" ? p.totalCount : latest,
        initialSmartTotalCount,
      ) ?? initialSmartTotalCount)
    : null;

  const headerTotal =
    isSmartVirtualPlaylist &&
    !cleanSearch &&
    hasNextPage &&
    typeof resolvedSmartTotalCount === "number" &&
    resolvedSmartTotalCount > displayedSongs.length
      ? `${displayedSongs.length} / ${resolvedSmartTotalCount} songs`
      : displayedSongs.length;

  return (
    <View style={styles.container}>
      <Header
        title={resolvedPlaylistName}
        HEADER_HEIGHT={HEADER_HEIGHT}
        total={headerTotal}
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
        keyExtractor={songKey}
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
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          <>
            {isFetchingNextPage && displayedSongs.length > 1 ? (
              <Host
                matchContents
                style={{ alignSelf: "center", marginVertical: 10 }}
              >
                <Loader />
              </Host>
            ) : !cleanSearch && songs.length > 8 && !hasNextPage ? (
              <Text style={styles.footerText}>
                {`• ${displayFooterText} •`}
              </Text>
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
              isError={hasLoadError}
              title={
                hasLoadError
                  ? "Couldn't load songs"
                  : cleanSearch
                    ? `No songs found for "${debouncedSearch}"`
                    : "No songs found"
              }
              subtitle={
                hasLoadError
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
          paddingBottom: 12,
        }}
        onScroll={onScroll}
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
    backgroundColor: "transparent",
    height: "100%",
  },
  searchContainer: {
    width: "100%",
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  searchHost: {
    width: "100%",
  },
  headerContainer: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    marginTop: 10,
  },
  headerText: {
    color: "gray",
    fontSize: 16,
    fontWeight: "bold",
  },
  footerText: {
    color: "white",
    textAlign: "center",
    marginTop: 10,
    fontWeight: "bold",
    paddingHorizontal: 30,
    lineHeight: 25,
  },
});

export default PlaylistSongsScreen;