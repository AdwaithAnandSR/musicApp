import { TouchableOpacity, Text, StyleSheet, Animated } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import { useMultiSelect } from "@store/appState.store.js";

const PlaylistActionBar = ({
    isPlaylist,
    isRecentlyAdded,
    isRandom,
    onToggleRandom,
    onReshuffle,
    onPlayShuffled,
    onDownload,
    onDelete,
    shuffleOpacity,
    shuffleTranslateY,
}) => {
    const isNotSelecting = useMultiSelect(
        (state) => state.selectedSongs.length === 0,
    );

    if (!isPlaylist || isRecentlyAdded || !isNotSelecting) return null;

    return (
        <Animated.View
            style={[
                styles.shuffleRow,
                {
                    opacity: shuffleOpacity,
                    transform: [{ translateY: shuffleTranslateY }],
                },
            ]}
        >
            {onToggleRandom && (
                <TouchableOpacity
                    style={[
                        styles.shuffleToggleBtn,
                        isRandom && styles.shuffleToggleBtnActive,
                    ]}
                    onPress={onToggleRandom}
                    activeOpacity={0.7}
                >
                    <Ionicons
                        name="shuffle"
                        size={18}
                        color={isRandom ? "#ffffff" : "#b0b0b0"}
                    />
                    <Text
                        style={[
                            styles.shuffleBtnText,
                            isRandom && styles.shuffleBtnTextActive,
                        ]}
                    >
                        {isRandom ? "Shuffled" : "Shuffle"}
                    </Text>
                </TouchableOpacity>
            )}

            {isRandom && (
                <TouchableOpacity
                    style={styles.reshuffleBtn}
                    onPress={onReshuffle}
                    activeOpacity={0.7}
                >
                    <Ionicons name="refresh" size={15} color="#ffffff" />
                    <Text style={styles.reshuffleBtnText}>Reshuffle</Text>
                </TouchableOpacity>
            )}

            <TouchableOpacity
                style={styles.playShuffledBtn}
                onPress={onPlayShuffled}
                activeOpacity={0.8}
            >
                <Ionicons name="play" size={15} color="#000000" />
                <Text style={styles.playShuffledBtnText}>Shuffle Play</Text>
            </TouchableOpacity>

            {onDownload && (
                <TouchableOpacity
                    style={styles.shuffleToggleBtn}
                    onPress={onDownload}
                    activeOpacity={0.8}
                >
                    <Ionicons
                        name="download-outline"
                        size={18}
                        color="#ffffff"
                    />
                </TouchableOpacity>
            )}
            {onDelete && (
                <TouchableOpacity
                    style={[styles.shuffleToggleBtn, styles.deleteActionBtn]}
                    onPress={onDelete}
                    activeOpacity={0.8}
                >
                    <Ionicons name="trash-outline" size={18} color="#ff4d4d" />
                </TouchableOpacity>
            )}
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    shuffleRow: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 10,
        marginTop: 6,
    },
    shuffleToggleBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 13,
        paddingVertical: 6,
        borderRadius: 18,
        backgroundColor: "rgba(255,255,255,0.12)",
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.2)",
    },
    shuffleToggleBtnActive: {
        backgroundColor: "#f60787",
        borderColor: "#f60787",
    },
    deleteActionBtn: {
        borderColor: "#ff4d4d",
        backgroundColor: "rgba(255,77,77,0.1)",
    },
    shuffleBtnText: {
        color: "#b0b0b0",
        fontWeight: "bold",
        fontSize: 13,
    },
    shuffleBtnTextActive: {
        color: "#ffffff",
    },
    reshuffleBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 18,
        backgroundColor: "#2a2a2a",
        borderWidth: 1,
        borderColor: "#444",
    },
    reshuffleBtnText: {
        color: "#ffffff",
        fontWeight: "bold",
        fontSize: 13,
    },
    playShuffledBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 18,
        backgroundColor: "#22f97e",
    },
    playShuffledBtnText: {
        color: "#000000",
        fontWeight: "bold",
        fontSize: 13,
    },
});

export default PlaylistActionBar;
