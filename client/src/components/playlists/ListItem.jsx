import { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Dimensions,
  TouchableOpacity,
} from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";
import Entypo from "@react-native-vector-icons/entypo/static";
import { router } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";

import { useMultiSelect, useAppStatus } from "@store/appState.store.js";
import addSongsToPlaylist from "@controllers/playlists/addSongsToPlaylist.js";
import LongPressOptions from "./LongPressOptions.jsx";

const { height: vh, width: vw } = Dimensions.get("window");
const DEFAULT_IMAGE = require("@assets/images/DefaultImage.jpeg");

const CARD_HEIGHT = 150;
const CARD_MARGIN = 15;
const HEADER_OFFSET = 250; // approx header height
const PARALLAX = 35;
const RECENTLY_ADDED_ID = "6a3e689cfba948ae55682fe3";

const AddToPlaylistButton = ({ playlistId }) => {
  const isSelecting = useMultiSelect((state) => state.selectedSongs.length > 0);

  if (!isSelecting) return null;

  return (
    <TouchableOpacity
      onPress={() =>
        addSongsToPlaylist({
          id: playlistId,
          selectedSongs: useMultiSelect.getState().selectedSongs,
          reset: () => useMultiSelect.getState().reset(),
        })
      }
      style={styles.btn}
    >
      <Entypo name="plus" size={15} color="#000000" />
      <Text style={styles.text}>Add</Text>
    </TouchableOpacity>
  );
};

const ListItem = ({ item, index = 0, scrollY }) => {
  const [showOptions, setShowOptions] = useState(false);

  // Hooks must run before the early return below.
  // Parallax runs on the UI thread: scrolling never re-renders this card.
  const itemOffset = HEADER_OFFSET + (CARD_HEIGHT + CARD_MARGIN) * index;
  const parallaxStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: scrollY
          ? interpolate(
              scrollY.get(),
              [itemOffset - vh, itemOffset + CARD_HEIGHT],
              [-PARALLAX, PARALLAX],
              Extrapolation.CLAMP,
            )
          : 0,
      },
    ],
  }));

  if (!item?._id) return null;

  const isSpecial =
    item.isLocalDownloadsFolder ||
    item._id === RECENTLY_ADDED_ID ||
    item._id === "ARTISTS_PLAYLIST_ID" ||
    item.isArtistPlaylist;

  const handleLongPress = () => {
    if (isSpecial) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setShowOptions(true);
  };

  const handleRoute = () => {
    if (item.isLocalDownloadsFolder) {
      router.push({ pathname: "secure/playlists/DownloadedPlaylists" });
      return;
    }

    if (item.isArtistsFolder) {
      router.push({ pathname: "secure/playlists/ArtistsPlaylists" });
      return;
    }

    useAppStatus.getState().setCurrentSelectedPlaylist(item);
    if (item.isLocalFolder) {
      router.push({
        pathname: "secure/playlists/DownloadedPlaylistSongs",
        params: { playlistId: item._id || item.id, playlistName: item.name },
      });
      return;
    }

    if (item.isArtistPlaylist) {
      router.push({
        pathname: "secure/playlists/PlaylistSongs",
        params: { playlistName: item.name, artistName: item.name },
      });
      return;
    }

    router.push({
      pathname: "secure/playlists/PlaylistSongs",
      params: { playlistId: item._id, playlistName: item.name },
    });
  };

  return (
    <>
      <TouchableOpacity
        onPress={handleRoute}
        onLongPress={handleLongPress}
        style={styles.cardContainer}
        activeOpacity={0.9}
      >
        <View style={styles.imageContainer}>
          {/* Transform on a wrapper view, so expo-image stays a plain
              (non-animated) component. */}
          <Animated.View style={[styles.parallaxImage, parallaxStyle]}>
            <Image
              source={item.cover ? { uri: item.cover } : DEFAULT_IMAGE}
              placeholder={{ blurhash: "L10U~q%M00t7%MRj00of00RjRjRj" }}
              contentFit="cover"
              transition={200}
              recyclingKey={item._id || item.id}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>

          {/* Overlay for text readability */}
          <LinearGradient
            colors={["transparent", "rgba(0,0,0,0.52)", "rgba(0,0,0,0.9)"]}
            locations={[0, 0.45, 1]}
            style={styles.overlay}
          >
            <Text style={styles.name}>{item.name}</Text>
            {!isSpecial && <AddToPlaylistButton playlistId={item._id} />}
          </LinearGradient>
        </View>
      </TouchableOpacity>

      {showOptions && (
        <LongPressOptions
          id={item._id}
          visible={showOptions}
          onClose={() => setShowOptions(false)}
          isLocal={item.isLocalFolder}
          playlistName={item.name}
        />
      )}
    </>
  );
};

const styles = StyleSheet.create({
  cardContainer: {
    height: CARD_HEIGHT,
    marginHorizontal: vw * 0.05,
    marginBottom: CARD_MARGIN,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#1e1e1e",
  },
  imageContainer: {
    width: "100%",
    height: "100%",
    overflow: "hidden",
  },
  parallaxImage: {
    width: "100%",
    height: CARD_HEIGHT + PARALLAX * 2,
    position: "absolute",
    top: -PARALLAX,
  },
  overlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    padding: 16,
    paddingTop: 28,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
  },
  name: {
    color: "white",
    fontSize: vw * 0.055,
    fontWeight: "bold",
    textShadowColor: "rgba(0, 0, 0, 0.9)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 10,
    flex: 1,
    marginRight: 10,
  },
  btn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    backgroundColor: "#22f97e",
    borderRadius: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  text: {
    color: "#000000",
    fontWeight: "bold",
    fontSize: 13,
  },
});

export default ListItem;