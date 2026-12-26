import { useRef, useEffect } from "react";
import { View, Text, StyleSheet } from "react-native";
import { FlashList } from "@shopify/flash-list";

import SyncedRenderItem from "@components/fullView/LyricRenderItem.jsx";
import { useStatus } from "@store/appState.store.js";
import { usePlayer, useProgress } from "@store/player";
import { getTrackId } from "../../player/trackNormalizer.js";
import { findActiveLyricIndex } from "@utils/lyricsUtils.js";
import { ARTWORK_SIZE } from "./fullViewLayout.js";

const LyricItemAsText = ({ item }) => {
    return (
        <View style={styles.lyricCont}>
            <Text style={styles.lyricText}>{item}</Text>
        </View>
    );
};

const LyricsView = ({ track: propTrack = null, lightVibrant, showVideo }) => {
    const storeTrackId = usePlayer((state) => getTrackId(state.currentTrack));
    const storeLyrics = usePlayer((state) => state.currentTrack?.lyrics);
    const storeLyricsAsText = usePlayer(
        (state) => state.currentTrack?.lyricsAsText,
    );

    const trackId = propTrack ? getTrackId(propTrack) : storeTrackId;
    const lyricsData = propTrack?.lyrics ?? storeLyrics;
    const lyricsTextData = propTrack?.lyricsAsText ?? storeLyricsAsText;

    const showLyrics1 = useStatus((state) => state.showLyrics1);
    const showLyrics2 = useStatus((state) => state.showLyrics2);
    const showSyncedLyric = useStatus((state) => state.showSyncedLyric);

    const lyricsRef = useRef();
    const lastIndexRef = useRef(-1);

    useEffect(() => {
        lastIndexRef.current = -1;

        if (!trackId) {
            useStatus.getState().resetShowLyrics();
            return;
        }

        if (useStatus.getState().currentLyricIndex !== -1) {
            useStatus.getState().setCurrentLyricIndex(-1);
        }
    }, [trackId]);

    // Track lyric progress without subscribing React state to 2 Hz position ticks
    useEffect(() => {
        const clearActiveIndex = () => {
            lastIndexRef.current = -1;
            if (useStatus.getState().currentLyricIndex !== -1) {
                useStatus.getState().setCurrentLyricIndex(-1);
            }
        };

        if (
            !trackId ||
            !showSyncedLyric ||
            !Array.isArray(lyricsData) ||
            lyricsData.length === 0
        ) {
            clearActiveIndex();
            return;
        }

        const lyrics = lyricsData;
        lastIndexRef.current = -1;

        const syncActiveIndex = (position) => {
            const index = findActiveLyricIndex(
                lyrics,
                position,
                lastIndexRef.current,
            );
            lastIndexRef.current = index;
            if (index !== useStatus.getState().currentLyricIndex) {
                useStatus.getState().setCurrentLyricIndex(index);
            }
        };

        syncActiveIndex(useProgress.getState().position);

        const unsubscribe = useProgress.subscribe((state, prevState) => {
            if (state.position === prevState?.position) return;
            syncActiveIndex(state.position);
        });

        return () => {
            unsubscribe();
        };
    }, [lyricsData, showSyncedLyric, trackId]);

    useEffect(() => {
        if (!showSyncedLyric) return;

        const scrollToCurrentIndex = (index) => {
            if (index < 0) return;
            lyricsRef.current?.scrollToIndex({
                index,
                animated: true,
                viewPosition: 0.3,
            });
        };

        scrollToCurrentIndex(useStatus.getState().currentLyricIndex);
        const unsubscribe = useStatus.subscribe((state, prevState) => {
            if (state.currentLyricIndex === prevState?.currentLyricIndex) return;
            scrollToCurrentIndex(state.currentLyricIndex);
        });

        return unsubscribe;
    }, [showSyncedLyric, trackId, lyricsData]);

    useEffect(() => {
        const anySelected = showLyrics1 || showLyrics2 || showSyncedLyric;
        if (!anySelected) return;

        const hasLyrics =
            (showLyrics1 || showSyncedLyric) &&
            Array.isArray(lyricsData) &&
            lyricsData.length > 0;
        const hasTextLyrics =
            showLyrics2 &&
            Array.isArray(lyricsTextData) &&
            lyricsTextData.length > 0;

        if (!hasLyrics && !hasTextLyrics) {
            useStatus.getState().resetShowLyrics();
        }
    }, [
        showLyrics1,
        showLyrics2,
        showSyncedLyric,
        lyricsData,
        lyricsTextData,
    ]);

    if (!showLyrics1 && !showLyrics2 && !showSyncedLyric) return null;

    const data =
        showLyrics1 || showSyncedLyric
            ? Array.isArray(lyricsData)
                ? lyricsData
                : []
            : showLyrics2
              ? Array.isArray(lyricsTextData)
                  ? lyricsTextData
                  : []
              : [];

    if (data.length === 0) return null;

    return (
        <View
            style={[
                styles.container,
                {
                    backgroundColor: !showVideo ? "#000000b0" : "transparent",
                },
            ]}
        >
            <FlashList
                ref={lyricsRef}
                data={data}
                showsVerticalScrollIndicator={false}
                ListHeaderComponent={
                    <View
                        style={
                            showSyncedLyric
                                ? styles.syncedTopSpacer
                                : styles.edgeSpacer
                        }
                    />
                }
                ListFooterComponent={
                    <View
                        style={
                            showSyncedLyric
                                ? styles.syncedBottomSpacer
                                : styles.edgeSpacer
                        }
                    />
                }
                keyExtractor={(item, index) =>
                    `${item?._id ?? "lyric"}-${index}`
                }
                renderItem={({ item, index }) =>
                    showLyrics1 || showSyncedLyric ? (
                        <SyncedRenderItem
                            item={item}
                            index={index}
                            lightVibrant={lightVibrant}
                        />
                    ) : showLyrics2 ? (
                        <LyricItemAsText item={item} />
                    ) : null
                }
            />
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        width: "100%",
        height: "100%",
        position: "absolute",
        zIndex: 9999,
        top: "50%",
        left: "50%",
        transform: [{ translateX: "-50%" }, { translateY: "-50%" }],
        paddingHorizontal: "2%",
    },
    lyricCont: {
        width: "100%",
        paddingVertical: 20,
        justifyContent: "center",
    },
    lyricText: {
        color: "white",
        textAlign: "center",
        fontWeight: "bold",
        fontSize: 28,
    },
    syncedTopSpacer: {
        height: ARTWORK_SIZE * 0.3,
    },
    syncedBottomSpacer: {
        height: ARTWORK_SIZE * 0.7,
    },
    edgeSpacer: {
        height: 20,
    },
});

export default LyricsView;
