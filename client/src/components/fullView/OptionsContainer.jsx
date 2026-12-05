import { useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons/static";
import Feather from "@react-native-vector-icons/feather/static";

import { useStatus } from "@store/appState.store.js";
import { usePlayer } from "@store/player";
import {
    OPTIONS_CONTAINER_HEIGHT,
    OPTIONS_LYRIC_ICON_SIZE,
    OPTIONS_PADDING_X,
    OPTIONS_PILL_PADDING_X,
    OPTIONS_PILL_PADDING_Y,
    OPTIONS_PILL_RADIUS,
    OPTIONS_RIGHT_GAP,
    OPTIONS_TEXT_LINE_HEIGHT,
    OPTIONS_TEXT_SIZE,
    OPTIONS_USER_ICON_SIZE,
    getTrackArtists,
} from "./fullViewLayout.js";

const ArtistPill = ({ lightVibrant }) => {
    const [artistIndex, setArtistIndex] = useState(0);
    const artist = usePlayer((state) => state.currentTrack?.artist);

    const artists = getTrackArtists(artist);
    const displayedArtist =
        artists.length > 0 ? artists[artistIndex % artists.length] : null;

    if (!displayedArtist) return null;

    const handleShowArtist = () => {
        if (artistIndex < artists.length - 1) {
            setArtistIndex((prev) => prev + 1);
        } else {
            setArtistIndex(0);
        }
    };

    const activeLyricColor = lightVibrant ?? "rgb(246,7,135)";

    return (
        <TouchableOpacity
            onPress={handleShowArtist}
            style={[styles.options, { borderColor: activeLyricColor }]}
        >
            <Feather name="user" size={OPTIONS_USER_ICON_SIZE} color="white" />
            <Text
                adjustsFontSizeToFit
                numberOfLines={1}
                style={styles.optionsText}
            >
                {displayedArtist}
            </Text>
        </TouchableOpacity>
    );
};

const LyricTogglePills = ({ lightVibrant }) => {
    const isSynced = usePlayer((state) => Boolean(state.currentTrack?.synced));
    const hasLyrics1 = usePlayer((state) =>
        Boolean(state.currentTrack?.lyrics?.length),
    );
    const hasLyrics2 = usePlayer((state) =>
        Boolean(state.currentTrack?.lyricsAsText?.length),
    );

    const showLyrics1 = useStatus((state) => state.showLyrics1);
    const showLyrics2 = useStatus((state) => state.showLyrics2);
    const showSyncedLyric = useStatus((state) => state.showSyncedLyric);

    const activeLyricColor = lightVibrant ?? "rgb(246,7,135)";

    return (
        <View style={styles.right}>
            {isSynced && showLyrics1 && (
                <TouchableOpacity
                    onPress={() => useStatus.getState().setShowSyncedLyric()}
                    style={[
                        styles.options,
                        {
                            borderColor: showSyncedLyric
                                ? activeLyricColor
                                : "white",
                        },
                    ]}
                >
                    <MaterialCommunityIcons
                        name="music-circle"
                        size={OPTIONS_LYRIC_ICON_SIZE}
                        color="white"
                    />
                    <Text
                        adjustsFontSizeToFit
                        numberOfLines={1}
                        style={styles.optionsText}
                    >
                        sync
                    </Text>
                </TouchableOpacity>
            )}

            {hasLyrics1 && (
                <TouchableOpacity
                    onPress={() => useStatus.getState().setShowLyrics1()}
                    style={[
                        styles.options,
                        {
                            borderColor: showLyrics1
                                ? activeLyricColor
                                : "white",
                        },
                    ]}
                >
                    <MaterialCommunityIcons
                        name="music-circle"
                        size={OPTIONS_LYRIC_ICON_SIZE}
                        color="white"
                    />
                    <Text
                        adjustsFontSizeToFit
                        numberOfLines={1}
                        style={styles.optionsText}
                    >
                        Lyric 1
                    </Text>
                </TouchableOpacity>
            )}

            {hasLyrics2 && (
                <TouchableOpacity
                    onPress={() => useStatus.getState().setShowLyrics2()}
                    style={[
                        styles.options,
                        {
                            borderColor: showLyrics2
                                ? activeLyricColor
                                : "white",
                        },
                    ]}
                >
                    <MaterialCommunityIcons
                        name="music-circle"
                        size={OPTIONS_LYRIC_ICON_SIZE}
                        color={showLyrics2 ? activeLyricColor : "white"}
                    />
                    <Text
                        adjustsFontSizeToFit
                        numberOfLines={1}
                        style={styles.optionsText}
                    >
                        lyric 2
                    </Text>
                </TouchableOpacity>
            )}
        </View>
    );
};

const OptionsContainer = ({ lightVibrant }) => {
    return (
        <View style={styles.optionsContainer}>
            <View>
                <ArtistPill lightVibrant={lightVibrant} />
            </View>
            <LyricTogglePills lightVibrant={lightVibrant} />
        </View>
    );
};

const styles = StyleSheet.create({
    optionsContainer: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: OPTIONS_PADDING_X,
        height: OPTIONS_CONTAINER_HEIGHT,
    },
    right: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: OPTIONS_RIGHT_GAP,
    },
    options: {
        paddingHorizontal: OPTIONS_PILL_PADDING_X,
        paddingVertical: OPTIONS_PILL_PADDING_Y,
        borderWidth: 1,
        borderRadius: OPTIONS_PILL_RADIUS,
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
    },
    optionsText: {
        color: "white",
        fontSize: OPTIONS_TEXT_SIZE,
        lineHeight: OPTIONS_TEXT_LINE_HEIGHT,
        includeFontPadding: false,
        fontWeight: "600",
    },
});

export default OptionsContainer;
