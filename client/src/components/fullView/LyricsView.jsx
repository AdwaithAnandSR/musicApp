import { useRef, useEffect } from "react";
import { View, Text, StyleSheet } from "react-native";
import { FlashList } from "@shopify/flash-list";

import SyncedRenderItem from "@components/fullView/LyricRenderItem.jsx";
import { useStatus } from "@store/appState.store.js";
import { usePlayer, useProgress } from "@store/player";
import { getTrackId } from "../../player/trackNormalizer.js";
import { findActiveLyricIndex } from "@utils/lyricsUtils.js";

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

    // Track lyric progress without subscribing React state to 2 Hz position ticks
    useEffect(() => {
        if (
            !showSyncedLyric ||
            !Array.isArray(lyricsData) ||
            lyricsData.length === 0
        ) {
            return;
        }

        const lyrics = lyricsData;

        const unsubscribe = useProgress.subscribe((state, prevState) => {
            if (state.position === prevState?.position) return;

            const index = findActiveLyricIndex(
                lyrics,
                state.position,
                lastIndexRef.current,
            );

            if (index !== -1 && index !== useStatus.getState().currentLyricIndex) {
                lastIndexRef.current = index;
                useStatus.getState().setCurrentLyricIndex(index);
            }
        });

        return () => {
            unsubscribe();
        };
    }, [lyricsData, showSyncedLyric]);

    useEffect(() => {
        if (!showSyncedLyric) return;

        const scrollToCurrentIndex = (index) => {
            if (index < 0) return;
            lyricsRef.current?.scrollToIndex({
                index: index + 1,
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
    }, [showSyncedLyric]);

    useEffect(() => {
        lastIndexRef.current = -1;
        if (!trackId) {
            useStatus.getState().resetShowLyrics();
        }
    }, [trackId]);

    if (!showLyrics1 && !showLyrics2 && !showSyncedLyric) return null;

    const data =
        showLyrics1 || showSyncedLyric
            ? lyricsData?.length
                ? [
                      { end: -1, start: -1, line: "" },
                      ...lyricsData,
                      { end: -1, start: -1, line: "" },
                  ]
                : []
            : showLyrics2
              ? lyricsTextData?.length
                  ? ["", ...lyricsTextData, ""]
                  : []
              : [];

    if (data.length === 0) return null;

    return (
        <View
            style={[
                styles.container,
                {
                    backgroundColor: !showVideo
                        ? "rgba(8, 12, 20, 0.74)"
                        : "transparent",
                },
            ]}
        >
            <FlashList
                ref={lyricsRef}
                data={data}
                showsVerticalScrollIndicator={false}
                keyExtractor={(item, index) =>
                    `${item?._id ?? "blank"}-${index}`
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
        zIndex: 10,
        top: 0,
        left: 0,
        paddingTop: 34,
        paddingHorizontal: "2%",
    },
    lyricCont: {
        width: "100%",
        height: 100,
        justifyContent: "center",
    },
    lyricText: {
        color: "white",
        textAlign: "center",
        fontWeight: "bold",
        fontSize: 28,
    },
});

export default LyricsView;
