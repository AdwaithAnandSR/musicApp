import {
    View,
    Text,
    Dimensions,
    TouchableOpacity,
    StyleSheet,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { Image } from "expo-image";

import DownloadProgressText from "@components/listItem/DownloadProgressText.jsx";
import PlayingIndicator from "@components/listItem/PlayingIndicator.jsx";
import SelectionCheckmark from "@components/listItem/SelectionCheckmark.jsx";
import TrackTitleRow from "@components/listItem/TrackTitleRow.jsx";
import {
    formatTrackDuration,
    formatTrackSubtitle,
} from "@utils/playlistUtils.js";
import {
    useMultiSelect,
    useStatus,
    useAppStatus,
} from "../store/appState.store.js";
import { usePlayer } from "../store/player.js";

const { width: vw } = Dimensions.get("window");

// Isolated leaf subscriber: only this button re-renders when selection count toggles.
const MoreOptionsButton = ({ onOpen }) => {
    const isSelecting = useMultiSelect(
        (state) => state.selectedSongs.length > 0,
    );
    if (isSelecting) return null;

    return (
        <TouchableOpacity
            onPress={onOpen}
            activeOpacity={0.6}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Song options"
            style={styles.moreBtn}
        >
            <Ionicons name="ellipsis-vertical" size={18} color="#94a3b8" />
        </TouchableOpacity>
    );
};

const ListItem = ({
    item,
    ID,
    text = "",
    isRandomPlaylist = false,
    randomSeed = null,
}) => {
    if (!item?.url) return null;

    const songId = item.id || item._id;
    const subtitle = formatTrackSubtitle(item);
    const durationLabel = formatTrackDuration(item.duration);

    const handleShortPress = async () => {
        useAppStatus.getState().setPopUpOption(-1, null, null);
        const { selectedSongs, updateSelectedSongs } =
            useMultiSelect.getState();

        if (selectedSongs.length === 0) {
            useStatus.getState().resetShowLyrics();
            usePlayer.getState().changePlaylistAndPlay({
                playlistId: ID,
                trackId: songId,
                isLocal: !!item.isLocal,
                isRandomPlaylist,
                randomSeed,
            });
        } else {
            updateSelectedSongs(item);
        }
    };

    const handleOpenOptions = ({ nativeEvent }) => {
        const y = Math.max(
            0,
            (nativeEvent?.pageY ?? 0) - (nativeEvent?.locationY ?? 0),
        );
        useAppStatus.getState().setPopUpOption(y, songId, ID, item);
    };

    return (
        <TouchableOpacity
            activeOpacity={0.6}
            onPress={handleShortPress}
            onLongPress={handleOpenOptions}
            style={styles.container}
        >
            <SelectionCheckmark songId={songId} />

            <View style={styles.imageContainer}>
                <Image
                    placeholder={{ blurhash: "LKO2?U%2Tw=w]~RBVZRi};RPxuwH" }}
                    contentFit="cover"
                    transition={200}
                    recyclingKey={songId}
                    source={
                        item.artwork || item.cover
                            ? { uri: item.artwork || item.cover }
                            : require("@assets/images/images.jpeg")
                    }
                    style={styles.image}
                />
            </View>

            <View style={styles.content}>
                <TrackTitleRow
                    songId={songId}
                    title={item.title}
                    search={text}
                />
                
                <DownloadProgressText songId={songId} />
            </View>

            <PlayingIndicator songId={songId} />
            <MoreOptionsButton onOpen={handleOpenOptions} />
        </TouchableOpacity>
    );
};

const styles = StyleSheet.create({
    container: {
        backgroundColor: "#030303",
        minHeight: 80,
        paddingVertical: 10,
        flex: 1,
        paddingHorizontal: vw * 0.02,
        flexDirection: "row",
        alignItems: "center",
        gap: vw * 0.03,
    },
    imageContainer: {
        width: vw * 0.12,
        height: vw * 0.12,
        borderRadius: vw * 0.06,
        overflow: "hidden",
        backgroundColor: "#232323",
    },
    image: {
        width: "100%",
        height: "100%",
    },
    content: {
        flex: 1,
        gap: 3,
    },
    metaRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
    },
    subtitle: {
        color: "#94a3b8",
        fontSize: 12,
        fontWeight: "500",
        flexShrink: 1,
    },
    durationText: {
        color: "#64748b",
        fontSize: 11.5,
        fontWeight: "600",
        flexShrink: 0,
    },
    moreBtn: {
        paddingHorizontal: 6,
        paddingVertical: 10,
        justifyContent: "center",
        alignItems: "center",
    },
});

export default ListItem;
