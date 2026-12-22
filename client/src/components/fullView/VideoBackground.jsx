import { useEffect, useState } from "react";
import { View, StyleSheet, AppState } from "react-native";
import { VideoView, useVideoPlayer } from "expo-video";
import { usePlayer, useProgress } from "@store/player";

const applyVideoPlaybackRate = (videoPlayer, rate) => {
    if (!videoPlayer) return;
    try {
        videoPlayer.playbackRate = rate || 1.0;
    } catch {}
};

const syncVideoPosition = (videoPlayer, position) => {
    if (
        !videoPlayer ||
        videoPlayer.status === "loading" ||
        videoPlayer.status === "idle"
    ) {
        return;
    }
    const diff = Math.abs(videoPlayer.currentTime - position);
    if (diff > 1.5) {
        videoPlayer.currentTime = position;
    }
};

const ActiveVideoBackground = ({ videoUrl }) => {
    const isPlaying = usePlayer(state => state.isPlaying);
    const isBuffering = usePlayer(state => state.isBuffering);

    const [appState, setAppState] = useState(AppState.currentState);

    useEffect(() => {
        const subscription = AppState.addEventListener("change", nextAppState => {
            setAppState(nextAppState);
        });

        return () => {
            subscription.remove();
        };
    }, []);

    const player = useVideoPlayer(videoUrl, p => {
        p.loop = true;
        p.muted = true;
    });

    const isForeground = appState === "active";

    useEffect(() => {
        if (player) {
            if (isPlaying && !isBuffering && isForeground) {
                player.play();
            } else {
                player.pause();
            }
        }
    }, [isPlaying, isBuffering, isForeground, player]);

    useEffect(() => {
        if (!player) return;
        applyVideoPlaybackRate(player, usePlayer.getState().playbackRate);
        const unsubscribe = usePlayer.subscribe((state, prevState) => {
            if (state.playbackRate !== prevState?.playbackRate) {
                applyVideoPlaybackRate(player, state.playbackRate);
            }
        });
        return () => {
            unsubscribe();
        };
    }, [player]);

    useEffect(() => {
        if (!player || !isPlaying || isBuffering || !isForeground) return;

        const syncTime = (position) => {
            syncVideoPosition(player, position);
        };

        syncTime(useProgress.getState().position);

        const unsubscribe = useProgress.subscribe((state, prevState) => {
            if (state.position === prevState?.position) return;
            syncTime(state.position);
        });

        return () => {
            unsubscribe();
        };
    }, [player, isPlaying, isBuffering, isForeground]);

    return (
        <>
            <VideoView
                player={player}
                style={[StyleSheet.absoluteFill, styles.fill]}
                contentFit="cover"
                nativeControls={false}
		allowsPictureInPicture
            />
            <View
                style={[StyleSheet.absoluteFill, styles.fill, styles.overlay]}
            />
        </>
    );
};

const VideoBackground = ({ videoUrl, showVideo }) => {
    if (!showVideo || !videoUrl) return null;
    return <ActiveVideoBackground videoUrl={videoUrl} />;
};

const styles = StyleSheet.create({
    fill: {
        width: "100%",
        height: "100%"
    },
    overlay: {
        backgroundColor: "#00000040"
    }
});

export default VideoBackground;
