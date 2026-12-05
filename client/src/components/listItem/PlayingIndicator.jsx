import { StyleSheet } from "react-native";
import LottieView from "lottie-react-native";

import { usePlayer } from "@store/player.js";

const PlayingIndicator = ({ songId }) => {
    const isCurrentTrack = usePlayer(
        (state) => state.currentTrackId === songId,
    );

    if (!isCurrentTrack) return null;

    return (
        <LottieView
            autoPlay
            source={require("@assets/animations/musicPlayingAnim.json")}
            loop
            style={styles.anim}
        />
    );
};

const styles = StyleSheet.create({
    anim: {
        width: 40,
        height: 40,
        marginLeft: -10,
    },
});

export default PlayingIndicator;
