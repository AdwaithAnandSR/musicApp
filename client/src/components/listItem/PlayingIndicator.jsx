import { StyleSheet, View } from "react-native";

import { SkiaMicroVisualizer } from "@components/kinetic/SkiaMicroVisualizer";
import { useOptionalTheme } from "@context/ThemeContext";
import { usePlayer } from "@store/player.js";

const hashSeed = (input) => {
    const str = String(input ?? "");
    let hash = 0;
    for (let i = 0; i < str.length; i += 1) {
        hash = (hash * 31 + str.charCodeAt(i)) | 0;
    }
    return Math.abs(hash);
};

const PlayingIndicator = ({ songId }) => {
    const theme = useOptionalTheme();
    const isCurrentTrack = usePlayer(
        (state) => state.currentTrackId === songId,
    );
    const isPlaying = usePlayer(
        (state) => state.currentTrackId === songId && Boolean(state.isPlaying),
    );

    if (!isCurrentTrack) return null;

    return (
        <View style={styles.container}>
            <SkiaMicroVisualizer
                isPlaying={isPlaying}
                variant="inline"
                width={26}
                height={20}
                color={theme?.colors.accent}
                seed={hashSeed(songId)}
            />
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        width: 30,
        height: 24,
        alignItems: "center",
        justifyContent: "center",
        marginLeft: 4,
    },
});

export default PlayingIndicator;
