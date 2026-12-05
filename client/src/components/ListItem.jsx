import {
    View,
    Dimensions,
    TouchableOpacity,
    StyleSheet,
} from "react-native";
import { Image } from "expo-image";

import DownloadProgressText from "@components/listItem/DownloadProgressText.jsx";
import PlayingIndicator from "@components/listItem/PlayingIndicator.jsx";
import SelectionCheckmark from "@components/listItem/SelectionCheckmark.jsx";
import TrackTitleRow from "@components/listItem/TrackTitleRow.jsx";
import {
    useMultiSelect,
    useStatus,
    useAppStatus,
} from "../store/appState.store.js";
import { usePlayer } from "../store/player.js";

const { width: vw } = Dimensions.get("window");

const ListItem = ({
    item,
    ID,
    text = "",
    isRandomPlaylist = false,
    randomSeed = null,
}) => {
    if (!item?.url) return null;

    const songId = item.id || item._id;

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

    const handleLongPress = async ({ nativeEvent }) => {
        const y = nativeEvent.pageY - nativeEvent.locationY;
        useAppStatus.getState().setPopUpOption(y, songId, ID, item);
    };

    return (
        <TouchableOpacity
            activeOpacity={0.6}
            onPress={handleShortPress}
            onLongPress={handleLongPress}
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
        </TouchableOpacity>
    );
};

const styles = StyleSheet.create({
    container: {
        backgroundColor: "#030303",
        height: 80,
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
    },
});

export default ListItem;
