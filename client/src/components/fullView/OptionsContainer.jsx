import { useState } from "react";
import {
    ActivityIndicator,
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
} from "react-native";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons/static";
import Feather from "@react-native-vector-icons/feather/static";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import * as Haptics from "expo-haptics";

import { triggerVideoDownload } from "@controllers/admin.js";
import Toast from "@services/Toast.js";
import { getTrackId } from "@services/trackColorsService.js";
import { useAppStatus, useStatus } from "@store/appState.store.js";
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
            accessibilityRole="button"
            accessibilityLabel={`Artist ${displayedArtist}`}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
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
                    accessibilityRole="button"
                    accessibilityLabel="Synced lyrics"
                    accessibilityState={{ selected: showSyncedLyric }}
                    hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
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
                    accessibilityRole="button"
                    accessibilityLabel="Lyric 1"
                    accessibilityState={{ selected: showLyrics1 }}
                    hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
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
                    accessibilityRole="button"
                    accessibilityLabel="Lyric 2"
                    accessibilityState={{ selected: showLyrics2 }}
                    hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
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

const SmartQueuePill = ({ lightVibrant }) => {
    const smartQueueEnabled = usePlayer((state) =>
        Boolean(state.smartQueueEnabled),
    );
    const activeAccent = lightVibrant ?? "#22f97e";

    const handleToggleSmartQueue = () => {
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch {}
        const nextEnabled = usePlayer.getState().toggleSmartQueue();
        Toast.show(
            nextEnabled ? "Smart Queue enabled" : "Smart Queue disabled",
            nextEnabled ? "success" : "info",
        );
    };

    return (
        <TouchableOpacity
            onPress={handleToggleSmartQueue}
            activeOpacity={0.75}
            accessibilityRole="switch"
            accessibilityState={{ checked: smartQueueEnabled }}
            accessibilityLabel="Toggle Smart Queue"
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            style={[
                styles.options,
                smartQueueEnabled
                    ? {
                          borderColor: activeAccent,
                          backgroundColor: "rgba(255, 255, 255, 0.14)",
                      }
                    : styles.inactiveSmartPill,
            ]}
        >
            <Ionicons
                name={smartQueueEnabled ? "sparkles" : "sparkles-outline"}
                size={OPTIONS_LYRIC_ICON_SIZE}
                color={smartQueueEnabled ? activeAccent : "rgba(255,255,255,0.75)"}
            />
            <Text
                adjustsFontSizeToFit
                numberOfLines={1}
                style={[
                    styles.optionsText,
                    !smartQueueEnabled && styles.inactivePillText,
                ]}
            >
                Smart
            </Text>
        </TouchableOpacity>
    );
};

const requestedVideoSongIds = new Set();

const GenerateVideoPill = ({ lightVibrant }) => {
    const isAdmin = useAppStatus((state) => state.user?.role === "admin");
    const trackId = usePlayer((state) => getTrackId(state.currentTrack));
    const ytId = usePlayer((state) => state.currentTrack?.ytId);
    const hasVideo = usePlayer((state) =>
        Boolean(state.currentTrack?.videoUrl),
    );
    const [requestState, setRequestState] = useState({
        songId: null,
        status: "idle",
    });

    if (!isAdmin || !trackId || hasVideo) return null;

    const status =
        requestState.songId === trackId
            ? requestState.status
            : requestedVideoSongIds.has(trackId)
              ? "started"
              : "idle";
    const isBusy = status === "loading";
    const isStarted = status === "started";
    const activeAccent = lightVibrant ?? "#22f97e";

    const handlePress = async () => {
        if (isBusy) return;
        if (isStarted) {
            Toast.show("Video generation already started", "info");
            return;
        }

        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch {}

        setRequestState({ songId: trackId, status: "loading" });
        try {
            const res = await triggerVideoDownload({ songId: trackId, ytId });
            requestedVideoSongIds.add(trackId);
            setRequestState({ songId: trackId, status: "started" });
            Toast.show(res?.message || "Video generation started", "success");
        } catch (error) {
            const statusCode = error?.response?.status;
            const data = error?.response?.data;
            const msg = data?.message || "Failed to start video generation";

            if (statusCode === 409 && data?.alreadyInProgress) {
                requestedVideoSongIds.add(trackId);
                setRequestState({ songId: trackId, status: "started" });
                Toast.show(msg, "info");
            } else if (statusCode === 409 && data?.alreadyExists) {
                if (data?.videoUrl) {
                    usePlayer.setState((state) => {
                        const curId = getTrackId(state.currentTrack);
                        const newQueue = state.queue.map((m) =>
                            getTrackId(m) === trackId
                                ? {
                                      ...m,
                                      videoUrl: data.videoUrl,
                                      cloudVideoUrl:
                                          m.cloudVideoUrl || data.videoUrl,
                                  }
                                : m,
                        );
                        const newCurrentTrack =
                            curId === trackId
                                ? {
                                      ...state.currentTrack,
                                      videoUrl: data.videoUrl,
                                      cloudVideoUrl:
                                          state.currentTrack.cloudVideoUrl ||
                                          data.videoUrl,
                                  }
                                : state.currentTrack;
                        return {
                            queue: newQueue,
                            currentTrack: newCurrentTrack,
                        };
                    });
                }
                setRequestState({ songId: trackId, status: "idle" });
                Toast.show(msg, "info");
            } else {
                setRequestState({ songId: trackId, status: "idle" });
                Toast.show(msg, "error");
            }
        }
    };

    return (
        <TouchableOpacity
            onPress={handlePress}
            disabled={isBusy}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={
                isStarted
                    ? "Video generation in progress"
                    : "Generate background video"
            }
            accessibilityState={{ busy: isBusy, disabled: isBusy }}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            style={[
                styles.options,
                isStarted || isBusy
                    ? {
                          borderColor: activeAccent,
                          backgroundColor: "rgba(255, 255, 255, 0.14)",
                      }
                    : styles.inactiveSmartPill,
            ]}
        >
            {isBusy ? (
                <ActivityIndicator
                    size="small"
                    color={activeAccent}
                    style={styles.spinner}
                />
            ) : (
                <Ionicons
                    name={isStarted ? "hourglass-outline" : "videocam-outline"}
                    size={OPTIONS_LYRIC_ICON_SIZE + 1}
                    color={isStarted ? activeAccent : "rgba(255,255,255,0.85)"}
                />
            )}
        </TouchableOpacity>
    );
};

const OptionsContainer = ({ lightVibrant }) => {
    return (
        <View style={styles.optionsContainer}>
            <View style={styles.left}>
                <ArtistPill lightVibrant={lightVibrant} />
            </View>
            <View style={styles.rightGroup}>
                <LyricTogglePills lightVibrant={lightVibrant} />
                <SmartQueuePill lightVibrant={lightVibrant} />
                <GenerateVideoPill lightVibrant={lightVibrant} />
            </View>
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
    left: {
        flexShrink: 1,
        marginRight: OPTIONS_RIGHT_GAP,
    },
    rightGroup: {
        flexDirection: "row",
        alignItems: "center",
        gap: OPTIONS_RIGHT_GAP,
        flexShrink: 0,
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
    inactiveSmartPill: {
        borderColor: "rgba(255, 255, 255, 0.48)",
    },
    optionsText: {
        color: "white",
        fontSize: OPTIONS_TEXT_SIZE,
        lineHeight: OPTIONS_TEXT_LINE_HEIGHT,
        includeFontPadding: false,
        fontWeight: "600",
    },
    inactivePillText: {
        color: "rgba(255, 255, 255, 0.8)",
    },
    spinner: {
        width: OPTIONS_LYRIC_ICON_SIZE + 1,
        height: OPTIONS_LYRIC_ICON_SIZE + 1,
        transform: [{ scale: 0.65 }],
    },
});

export default OptionsContainer;
