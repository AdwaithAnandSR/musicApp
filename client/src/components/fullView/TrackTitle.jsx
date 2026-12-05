import { View, Text, StyleSheet } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { usePlayer } from "@store/player";
import {
    TITLE_FONT_SIZE,
    TITLE_LINE_HEIGHT,
    TITLE_ROW_GAP,
    TITLE_ROW_MARGIN_TOP,
    TITLE_VIDEO_ICON_SIZE,
    TITLE_WRAPPER_HEIGHT
} from "./fullViewLayout.js";

const TrackTitle = () => {
    const title = usePlayer(state => state.currentTrack?.title);
    const videoUrl = usePlayer(state => state.currentTrack?.videoUrl);

    return (
        <View style={styles.titleWrapper}>
            <View style={styles.titleRow}>
                {videoUrl ? (
                    <Ionicons
                        name="videocam"
                        size={TITLE_VIDEO_ICON_SIZE}
                        color="rgba(255,255,255,0.7)"
                        style={styles.videoIcon}
                    />
                ) : null}
                <Text numberOfLines={2} style={styles.title}>
                    {title || ""}
                </Text>
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    titleWrapper: {
        height: TITLE_WRAPPER_HEIGHT,
        justifyContent: "center"
    },
    titleRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        width: "80%",
        alignSelf: "center",
        marginTop: TITLE_ROW_MARGIN_TOP,
        gap: TITLE_ROW_GAP
    },
    title: {
        color: "white",
        fontSize: TITLE_FONT_SIZE,
        lineHeight: TITLE_LINE_HEIGHT,
        includeFontPadding: false,
        fontWeight: "bold",
        textAlign: "center",
        flexShrink: 1
    },
    videoIcon: {
        marginTop: 1
    }
});

export default TrackTitle;

