import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import Animated, {
  useAnimatedScrollHandler,
  useComposedEventHandler,
  useSharedValue,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { Host, LoadingIndicator as Loader } from "@expo/ui/jetpack-compose";

import ListItem from "@components/ListItem.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";
import SearchSelectionBar from "@components/search/SearchSelectionBar.jsx";
import SmartPlaylistCarousel from "@components/search/SmartPlaylistCarousel.jsx";
import searchSongs from "@controllers/search.controller.js";
import { usePlaylistControllerRegistration } from "@hooks/usePlaylistControllerRegistration.js";
import { useTabBarScrollHandler } from "@hooks/useTabBarScroll";
import queryClient from "@services/queryClient";
import {
  clearRecentSearches,
  getRecentSearches,
  removeRecentSearch,
  saveRecentSearch,
  storage,
} from "@services/storage.js";
import { useAppStatus, useMultiSelect } from "@store/appState.store.js";
import {
  getDownloadedPlaylists,
  getDownloadedSongs,
} from "@services/downloads/downloadService";
import {
  collectDownloadedSongs,
  filterSongsByQuery,
  normalizeSong,
} from "@utils/playlistUtils.js";
import {
  QUICK_SEARCH_CHIPS,
  assignDistinctGroupCovers,
  buildVirtualPlaylistPayload,
  formatDetectedEntityLabel,
  formatSongCountLabel,
} from "@utils/smartSearchUtils.js";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);
const LIMIT = 25;
const DEBOUNCE_MS = 350;
const EMPTY_ARRAY = [];
const QUICK_CHIP_SNAPSHOTS_KEY = "smart_quick_chip_snapshots_v1";
const QUICK_CHIP_KEYS = new Set(
  QUICK_SEARCH_CHIPS.map((chip) => chip.toLowerCase()),
);

function readQuickChipSnapshot(query) {
  const key = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (!key || !QUICK_CHIP_KEYS.has(key)) return undefined;

  try {
    const raw = storage.getString(QUICK_CHIP_SNAPSHOTS_KEY);
    if (!raw) return undefined;
    const all = JSON.parse(raw);
    const entry = all?.[key];
    if (!entry || !Array.isArray(entry.songs) || entry.songs.length === 0) {
      return undefined;
    }

    const songMap = new Map();
    const songs = entry.songs
      .map((s) => {
        const normalized = normalizeSong(s);
        const id = normalized?.id || normalized?._id;
        if (id) songMap.set(String(id), normalized);
        return normalized;
      })
      .filter(Boolean);

    const groupedPlaylists = Array.isArray(entry.groupedPlaylists)
      ? entry.groupedPlaylists.map((group) => {
          const resolved = Array.isArray(group?.songIds)
            ? group.songIds
                .map((id) => songMap.get(String(id)))
                .filter(Boolean)
            : [];
          return {
            ...group,
            count:
              typeof group?.count === "number" ? group.count : resolved.length,
            hasMore: Boolean(group?.hasMore),
            nextOffset:
              typeof group?.nextOffset === "number" ? group.nextOffset : null,
            songs: resolved,
          };
        })
      : [];

    return {
      pages: [
        {
          songs,
          hasMore: Boolean(entry.hasMore),
          nextPage: entry.nextPage ?? null,
          nextOffset:
            typeof entry.nextOffset === "number" ? entry.nextOffset : null,
          totalCount:
            typeof entry.totalCount === "number" ? entry.totalCount : null,
          detectedEntity: entry.detectedEntity ?? null,
          groupedPlaylists,
        },
      ],
      pageParams: [1],
    };
  } catch (_) {
    return undefined;
  }
}

function saveQuickChipSnapshot(query, firstPage) {
  const key = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (
    !key ||
    !QUICK_CHIP_KEYS.has(key) ||
    !Array.isArray(firstPage?.songs) ||
    firstPage.songs.length === 0
  ) {
    return;
  }

  try {
    const raw = storage.getString(QUICK_CHIP_SNAPSHOTS_KEY);
    const existing = raw ? JSON.parse(raw) : {};
    const snapshotSongs = firstPage.songs.slice(0, 25);
    const compactGroups = Array.isArray(firstPage.groupedPlaylists)
      ? firstPage.groupedPlaylists.map((g) => ({
          id: g.id,
          label: g.label,
          count: g.count ?? g.songs?.length ?? 0,
          hasMore: Boolean(g.hasMore),
          nextOffset: typeof g.nextOffset === "number" ? g.nextOffset : null,
          cover: g.cover ?? null,
          songIds: Array.isArray(g.songIds)
            ? g.songIds.slice(0, 25)
            : (g.songs || [])
                .slice(0, 25)
                .map((s) => s?.id || s?._id)
                .filter(Boolean),
        }))
      : [];

    const next = {
      ...(existing && typeof existing === "object" ? existing : {}),
      [key]: {
        savedAt: Date.now(),
        songs: snapshotSongs,
        hasMore: Boolean(firstPage.hasMore),
        nextPage: firstPage.nextPage ?? null,
        nextOffset:
          typeof firstPage.nextOffset === "number"
            ? firstPage.nextOffset
            : null,
        totalCount:
          typeof firstPage.totalCount === "number"
            ? firstPage.totalCount
            : null,
        detectedEntity: firstPage.detectedEntity ?? null,
        groupedPlaylists: compactGroups,
      },
    };
    storage.set(QUICK_CHIP_SNAPSHOTS_KEY, JSON.stringify(next));
  } catch (_) {}
}

function getSearchErrorReason(error) {
  if (!error) return "Connection failed";
  const status = error?.response?.status;
  if (status >= 500) return `Server error (${status})`;
  if (status) return `Request failed (${status})`;
  if (
    error?.code === "ECONNABORTED" ||
    /timeout/i.test(String(error?.message || ""))
  ) {
    return "Request timed out";
  }
  if (error?.message === "Network Error" || error?.code === "ERR_NETWORK") {
    return "No network connection";
  }
  return typeof error?.message === "string" && error.message.trim()
    ? error.message.trim()
    : "Connection failed";
}

/**
 * Owns the text being typed, so a keystroke re-renders only this component,
 * not the whole screen / list. The parent only hears about the debounced
 * query (or a submit).
 */
const SearchBar = ({ query, onQueryChange, onSubmit }) => {
  const [text, setText] = useState(query);
  const [syncedQuery, setSyncedQuery] = useState(query);
  const timer = useRef(null);

  // Parent changed the query (chip / recent search tapped): show it.
  if (query !== syncedQuery) {
    setSyncedQuery(query);
    if (text.trim() !== query) setText(query);
  }

  // A new query or unmount cancels any pending debounce, so a half-typed
  // word can't overwrite a chip that was just tapped.
  useEffect(() => () => clearTimeout(timer.current), [query]);

  const handleChangeText = (txt) => {
    const val = typeof txt === "string" ? txt : "";
    setText(val);
    clearTimeout(timer.current);

    const cleaned = val.trim();
    if (!cleaned) {
      onQueryChange("");
    } else {
      timer.current = setTimeout(() => onQueryChange(cleaned), DEBOUNCE_MS);
    }
  };

  const handleSubmit = () => {
    clearTimeout(timer.current);
    onSubmit(text.trim());
  };

  const handleClear = () => {
    clearTimeout(timer.current);
    setText("");
    onQueryChange("");
  };

  return (
    <View style={styles.searchContainer}>
      <View style={styles.searchBar}>
        <Ionicons
          name="search"
          size={18}
          color="#8e8e93"
          style={styles.searchIcon}
        />
        <TextInput
          value={text}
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
        {text.length > 0 && (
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
  );
};

const Search = () => {
  // Scroll: shared values only, so scrolling never re-renders React.
  const scrollY = useSharedValue(0);
  const carouselScroll = useAnimatedScrollHandler((e) => {
    scrollY.set(e.contentOffset.y);
  });
  const tabBarScroll = useTabBarScrollHandler();
  const onScroll = useComposedEventHandler([carouselScroll, tabBarScroll]);

  const routeParams = useLocalSearchParams();
  const routeQuery =
    typeof routeParams?.q === "string"
      ? routeParams.q.trim()
      : Array.isArray(routeParams?.q) && typeof routeParams.q[0] === "string"
        ? routeParams.q[0].trim()
        : "";
  const isVoiceFallbackParam =
    routeParams?.voiceFallback === "1" ||
    (Array.isArray(routeParams?.voiceFallback) &&
      routeParams.voiceFallback[0] === "1");

  const [debouncedText, setDebouncedText] = useState(routeQuery);
  const [showVoiceFallback, setShowVoiceFallback] = useState(
    isVoiceFallbackParam,
  );
  const appliedRouteKeyRef = useRef(
    routeQuery || isVoiceFallbackParam
      ? `${routeQuery}|${isVoiceFallbackParam ? "1" : "0"}`
      : "",
  );
  const [recentSearches, setRecentSearches] = useState(() =>
    getRecentSearches(),
  );

  useEffect(() => {
    const nextKey =
      routeQuery || isVoiceFallbackParam
        ? `${routeQuery}|${isVoiceFallbackParam ? "1" : "0"}`
        : "";
    if (!nextKey || nextKey === appliedRouteKeyRef.current) return;
    appliedRouteKeyRef.current = nextKey;
    useMultiSelect.getState().reset();
    setDebouncedText(routeQuery);
    setShowVoiceFallback(isVoiceFallbackParam);
  }, [routeQuery, isVoiceFallbackParam]);

  const trimmedQuery = debouncedText.trim();
  const hasQuery = trimmedQuery.length >= 2;
  const searchListId = hasQuery ? `SEARCH-${trimmedQuery}` : null;

  const [offlineFallback, setOfflineFallback] = useState({
    query: "",
    loading: false,
    songs: EMPTY_ARRAY,
  });

  const {
    data,
    error,
    isLoading,
    isFetching,
    isFetchingNextPage,
    isPlaceholderData,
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
    placeholderData: () => readQuickChipSnapshot(trimmedQuery),
    retry: 1,
    enabled: hasQuery,
  });

  // React Compiler caches these on `data`, no useMemo needed.
  let songs = EMPTY_ARRAY;
  if (data?.pages) {
    const deduped = new Map();
    for (const page of data.pages) {
      for (const song of page?.songs || []) {
        const songId = song?.id || song?._id;
        if (songId && !deduped.has(songId)) {
          deduped.set(songId, song);
        }
      }
    }
    songs = Array.from(deduped.values());
  }

  const firstPage = data?.pages?.[0];
  const detectedEntity = isError ? null : (firstPage?.detectedEntity ?? null);
  const groupedPlaylists = isError
    ? EMPTY_ARRAY
    : assignDistinctGroupCovers(firstPage?.groupedPlaylists);
  const entityLabel = formatDetectedEntityLabel(detectedEntity);

  // Offline search fallback whenever /api/search/smart fails
  useEffect(() => {
    if (!hasQuery || !isError) return;
    let cancelled = false;

    (async () => {
      try {
        const downloaded = await collectDownloadedSongs(
          getDownloadedPlaylists,
          getDownloadedSongs,
          { markIsLocal: false },
        );
        if (cancelled) return;
        const matches = filterSongsByQuery(downloaded, trimmedQuery);
        setOfflineFallback({
          query: trimmedQuery,
          loading: false,
          songs: matches,
        });
      } catch (_) {
        if (!cancelled) {
          setOfflineFallback({
            query: trimmedQuery,
            loading: false,
            songs: EMPTY_ARRAY,
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hasQuery, isError, trimmedQuery]);

  const isOfflineForCurrentQuery = offlineFallback.query === trimmedQuery;
  const offlineSongs =
    hasQuery && isError && isOfflineForCurrentQuery
      ? offlineFallback.songs
      : EMPTY_ARRAY;
  const offlineSearching =
    hasQuery &&
    isError &&
    (!isOfflineForCurrentQuery || offlineFallback.loading);
  const activeSongs = !hasQuery
    ? EMPTY_ARRAY
    : isError
      ? offlineSongs
      : songs;
  const errorReason = isError ? getSearchErrorReason(error) : "";

  // Persist MMKV quick-chip snapshot once live page-1 results settle
  useEffect(() => {
    if (
      !hasQuery ||
      isError ||
      isPlaceholderData ||
      !firstPage?.songs?.length
    ) {
      return;
    }
    saveQuickChipSnapshot(trimmedQuery, firstPage);
  }, [hasQuery, isError, isPlaceholderData, trimmedQuery, firstPage]);

  const lastSearchPage = data?.pages?.[data.pages.length - 1];
  const searchNextPageParam =
    hasQuery && !isError && hasNextPage && lastSearchPage?.nextPage != null
      ? lastSearchPage.nextPage
      : null;

  usePlaylistControllerRegistration(searchListId, {
    fetchNextPage,
    hasNextPage: Boolean(!isError && hasNextPage),
    isFetchingNextPage,
    pagination: hasQuery
      ? {
          source: "search",
          query: trimmedQuery,
          limit: LIMIT,
          nextPageParam: searchNextPageParam,
        }
      : null,
  });

  // Sync query cache for track-tap playback without touching the active player queue prematurely.
  useEffect(() => {
    if (!searchListId || activeSongs.length === 0) return;
    queryClient.setQueryData([searchListId], {
      pages: [{ musics: activeSongs }],
      pageParams: [1],
    });
  }, [activeSongs, searchListId]);

  useEffect(() => {
    if (
      !hasQuery ||
      isFetching ||
      isError ||
      isPlaceholderData ||
      songs.length === 0
    ) {
      return;
    }
    const timer = setTimeout(() => {
      setRecentSearches(saveRecentSearch(trimmedQuery));
    }, 1200);
    return () => clearTimeout(timer);
  }, [hasQuery, isFetching, isError, isPlaceholderData, songs.length, trimmedQuery]);

  const handleQueryChange = (q) => {
    setShowVoiceFallback(false);
    if (!q) useMultiSelect.getState().reset();
    setDebouncedText(q);
  };

  const handleSubmit = (q) => {
    setShowVoiceFallback(false);
    if (q.length >= 2) {
      setRecentSearches(saveRecentSearch(q));
    }
    setDebouncedText(q);
  };

  const handleQuickSearch = (chipQuery) => {
    setShowVoiceFallback(false);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (_) {}
    useMultiSelect.getState().reset();
    setDebouncedText(chipQuery); // SearchBar picks this up and shows it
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
      isError ||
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
    const lastLoadedPage = data?.pages?.[data.pages.length - 1];
    const allTotalCount =
      firstPage?.totalCount ??
      groupedPlaylists[0]?.count ??
      groupedPlaylists[0]?.songs?.length ??
      null;
    const useAccumulatedSearchSongs =
      isAllGroup && songs.length > group.songs.length;
    const effectiveGroup = useAccumulatedSearchSongs
      ? {
          ...group,
          songs,
          count: allTotalCount ?? songs.length,
        }
      : group;

    const smartHasMore = isAllGroup
      ? useAccumulatedSearchSongs
        ? Boolean(hasNextPage)
        : typeof group.hasMore === "boolean"
          ? group.hasMore
          : typeof group.count === "number"
            ? group.count > group.songs.length
            : Boolean(hasNextPage)
      : typeof group.hasMore === "boolean"
        ? group.hasMore
        : Boolean(
            groupedPlaylists[0]?.hasMore ||
              (typeof allTotalCount === "number" &&
                allTotalCount > (groupedPlaylists[0]?.songs?.length ?? 0)),
          );

    const smartNextOffset = !smartHasMore
      ? null
      : isAllGroup
        ? useAccumulatedSearchSongs
          ? (lastLoadedPage?.nextOffset ?? data.pages.length * LIMIT)
          : (group.nextOffset ?? group.songs.length)
        : (group.nextOffset ?? group.songs.length);

    const virtualPlaylist = buildVirtualPlaylistPayload({
      group: effectiveGroup,
      query: trimmedQuery,
      detectedEntity,
      smartHasMore,
      smartNextOffset,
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
        smartNextOffset:
          typeof smartNextOffset === "number" ? String(smartNextOffset) : "",
        smartTotalCount:
          typeof virtualPlaylist.smartTotalCount === "number"
            ? String(virtualPlaylist.smartTotalCount)
            : "",
      },
    });
  };

  const renderListHeader = () => {
    if (!hasQuery) return null;

    const showCarousel = !isError && groupedPlaylists.length > 1;
    const showTracksHeading = activeSongs.length > 0;

    if (!entityLabel && !showCarousel && !showTracksHeading) {
      return null;
    }

    const allGroupCount =
      groupedPlaylists[0]?.count ?? groupedPlaylists[0]?.songs?.length ?? 0;
    const headerCount = isError
      ? activeSongs.length
      : allGroupCount && !hasNextPage
        ? Math.max(songs.length, allGroupCount)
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
            <Text style={styles.tracksHeading}>
              {isError ? "Downloaded Matches" : "Songs"}
            </Text>
            <Text style={styles.tracksCount}>
              {!isError && hasNextPage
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
                <Text style={styles.discoveryTitle}>Recent Searches</Text>
                <TouchableOpacity
                  onPress={handleClearRecent}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel="Clear recent searches"
                >
                  <Text style={styles.clearRecentText}>Clear</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.chipGrid}>
                {recentSearches.map((term) => (
                  <View key={term} style={styles.recentChip}>
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => handleQuickSearch(term)}
                      accessibilityRole="button"
                      accessibilityLabel={`Search ${term}`}
                      style={styles.recentChipTap}
                    >
                      <Ionicons name="time-outline" size={14} color="#94a3b8" />
                      <Text style={styles.chipText}>{term}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleRemoveRecent(term)}
                      hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${term} from recent searches`}
                      style={styles.recentRemoveBtn}
                    >
                      <Ionicons name="close" size={13} color="#64748b" />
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
                <Ionicons name="sparkles-outline" size={14} color="#fac3ec" />
                <Text style={styles.chipText}>{chip}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      );
    }

    if (isLoading || (isError && offlineSearching)) {
      return (
        <Host matchContents style={{ alignSelf: "center", marginTop: 28 }}>
          <Loader />
        </Host>
      );
    }

    if (isError) {
      return (
        <View style={styles.feedbackWrap}>
          <Text style={styles.statusText}>
            {`Couldn't reach server (${errorReason})`}
          </Text>
          <Text style={styles.emptyHint}>
            No matching downloaded songs found offline.
          </Text>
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
        <Text style={styles.statusText}>
          {showVoiceFallback ? "No exact match" : "No Songs Found!"}
        </Text>
        <Text style={styles.emptyHint}>
          {showVoiceFallback
            ? "Try adjusting your search or picking a mood."
            : 'Try a mood like "Driving", "Romantic", or an artist/movie name.'}
        </Text>
      </View>
    );
  };

  return (
    <SafeAreaView top={true} style={styles.container}>
      <SearchBar
        query={debouncedText}
        onQueryChange={handleQueryChange}
        onSubmit={handleSubmit}
      />

      <SearchSelectionBar debouncedText={trimmedQuery} />

      {showVoiceFallback && (
        <View style={styles.voiceFallbackBanner}>
          <Ionicons name="mic-outline" size={14} color="#93c5fd" />
          <Text numberOfLines={1} style={styles.voiceFallbackText}>
            {trimmedQuery
              ? `No exact match for "${trimmedQuery}"`
              : "No exact match for your voice request"}
          </Text>
          <TouchableOpacity
            onPress={() => setShowVoiceFallback(false)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Dismiss voice fallback notice"
          >
            <Ionicons name="close" size={15} color="#94a3b8" />
          </TouchableOpacity>
        </View>
      )}

      {hasQuery && isError && (
        <View style={styles.offlineErrorBanner}>
          <Ionicons name="cloud-offline-outline" size={15} color="#fbbf24" />
          <View style={styles.offlineErrorTextWrap}>
            <Text numberOfLines={2} style={styles.offlineErrorText}>
              {offlineSongs.length > 0
                ? `Offline or server unreachable (${errorReason}) — showing matching downloaded songs`
                : offlineSearching
                  ? `Offline or server unreachable (${errorReason}) — checking downloads...`
                  : `Offline or server unreachable (${errorReason}) — no matching downloaded songs`}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => refetch()}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Retry remote search"
            style={styles.offlineRetryPill}
          >
            <Text style={styles.offlineRetryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      <AnimatedFlashList
        keyExtractor={(item) => item.id || item._id}
        data={activeSongs}
        renderItem={({ item }) => (
          <ListItem ID={searchListId} item={item} text={trimmedQuery} />
        )}
        
        ListHeaderComponent={renderListHeader()}
        ListFooterComponent={
          <>
            {isFetchingNextPage ? (
              <Host
                matchContents
                style={{ alignSelf: "center", marginVertical: 14 }}
              >
                <Loader />
              </Host>
            ) : null}
            <MiniPlayerSpacer />
          </>
        }
        ListEmptyComponent={renderEmptyState()}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.4}
        onScroll={onScroll}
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
    backgroundColor: "transparent",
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
  voiceFallbackBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: "rgba(59, 130, 246, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(147, 197, 253, 0.25)",
  },
  voiceFallbackText: {
    flex: 1,
    color: "#cbd5e1",
    fontSize: 12.5,
    fontWeight: "600",
  },
  offlineErrorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: "rgba(245, 158, 11, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(251, 191, 36, 0.34)",
  },
  offlineErrorTextWrap: {
    flex: 1,
  },
  offlineErrorText: {
    color: "#fde68a",
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 16,
  },
  offlineRetryPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: "rgba(251, 191, 36, 0.22)",
  },
  offlineRetryText: {
    color: "#fef3c7",
    fontSize: 11.5,
    fontWeight: "700",
  },
});

export default Search;