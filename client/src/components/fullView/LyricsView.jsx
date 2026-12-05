import { useRef, useEffect } from "react";
import { View, Text, StyleSheet } from "react-native";
import { FlashList } from "@shopify/flash-list";

import SyncedRenderItem from "@components/fullView/LyricRenderItem.jsx";
import { useStatus } from "@store/appState.store.js";
import { useProgress } from "@store/player";
import { findActiveLyricIndex } from "@utils/lyricsUtils.js";

const LyricItemAsText = ({ item }) => {
    return (
        <View style={styles.lyricCont}>
            <Text style={styles.lyricText}>{item}</Text>
        </View>
    );
};

const LyricsView = ({ track = {}, lightVibrant, showVideo }) => {
    const showLyrics1 = useStatus((state) => state.showLyrics1);
    const showLyrics2 = useStatus((state) => state.showLyrics2);
    const showSyncedLyric = useStatus((state) => state.showSyncedLyric);

    const lyricsRef = useRef();
    const lastIndexRef = useRef(-1);

    // Track lyric progress without subscribing React state to 2 Hz position ticks
    useEffect(() => {
        if (
            !showSyncedLyric ||
            !Array.isArray(track?.lyrics) ||
            track.lyrics.length === 0
        ) {
            return;
        }

        const lyrics = track.lyrics;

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
    }, [track?.lyrics, showSyncedLyric]);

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
        if (!track?._id && !track?.id) {
            useStatus.getState().resetShowLyrics();
        }
    }, [track?._id, track?.id]);

    if (!showLyrics1 && !showLyrics2 && !showSyncedLyric) return null;

    const data =
        showLyrics1 || showSyncedLyric
            ? track?.lyrics?.length
                ? [
                      { end: -1, start: -1, line: "" },
                      ...track.lyrics,
                      { end: -1, start: -1, line: "" },
                  ]
                : []
            : showLyrics2
              ? track?.lyricsAsText?.length
                  ? ["", ...track.lyricsAsText, ""]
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
        zIndex: 9999,
        top: "50%",
        left: "50%",
        transform: [{ translateX: "-50%" }, { translateY: "-50%" }],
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
