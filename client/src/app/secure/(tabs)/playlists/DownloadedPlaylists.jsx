import React, { useState, useCallback, useRef, useEffect } from "react";
import { View, StyleSheet, Animated } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useFocusEffect } from "expo-router";

import Header from "@components/ListHeader.jsx";
import ListFeedbackState from "@components/ListFeedbackState.jsx";
import MiniPlayerSpacer from "@components/MiniPlayerSpacer.jsx";
import ListItem from "@components/playlists/ListItem.jsx";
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

const mergePlaylistsIfChanged = (prev, next) =>
    getPlaylistsSignature(prev) === getPlaylistsSignature(next) ? prev : next;

const DownloadedPlaylists = () => {
    const [scrollY] = useState(() => new Animated.Value(0));
    const [playlists, setPlaylists] = useState([]);
    const inFlightRef = useRef(false);
    const reloadQueuedRef = useRef(false);

    const loadPlaylists = async () => {
        if (inFlightRef.current) {
            reloadQueuedRef.current = true;
            return;
        }
        inFlightRef.current = true;
        let caughtError = null;
        do {
            reloadQueuedRef.current = false;
            try {
                const playlistsWithCovers =
                    await fetchDownloadedPlaylistsWithStats();
                setPlaylists((prev) =>
                    mergePlaylistsIfChanged(prev, playlistsWithCovers),
                );
            } catch (err) {
                caughtError = err;
                break;
            }
        } while (reloadQueuedRef.current);
        inFlightRef.current = false;
        if (caughtError) throw caughtError;
    };

    // Load on screen focus
    useFocusEffect(
        useCallback(() => {
            loadPlaylists();
        }, [loadPlaylists]),
    );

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
                onScroll={Animated.event(
                    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
                    { useNativeDriver: true },
                )}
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

export default DownloadedPlaylists;
