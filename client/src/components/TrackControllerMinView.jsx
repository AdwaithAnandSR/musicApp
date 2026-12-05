import React, { useRef } from "react";
import {
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  View,
} from "react-native";
import { Image } from "expo-image";

import handleSwipe from "@controllers/handleMinViewSwipes.js";
import { useTrackTheme } from "@hooks/fullView/useTrackTheme.js";
import { getTrackId } from "@services/trackColorsService.js";
import { usePlayer } from "@store/player";
import { useStatus } from "@store/appState.store.js";
import Equalizer from "./Equalizer.jsx";

const { height: vh, width: vw } = Dimensions.get("window");

const IMG_SIZE = Math.max(40, vh * 0.06);
const IMG_RADIUS = IMG_SIZE / 2;
const TAB_BAR_HEIGHT = 110;

const MiniPlayOverlay = ({ eqColor }) => {
  const isPlaying = usePlayer(
    (state) => state.isPlaying || state.isBuffering,
  );

  return (
    <View style={styles.anim}>
      <Equalizer isPlaying={isPlaying} color={eqColor} size={35} />
    </View>
  );
};

const TrackControllerMinView = () => {
  const isFullViewOpen = useStatus((state) => state.isFullViewOpen);
  const swipeStartPosRef = useRef({});

  const trackId = usePlayer((state) => getTrackId(state.currentTrack));
  const coverUrl = usePlayer(
    (state) => state.currentTrack?.cover || state.currentTrack?.artwork,
  );
  const title = usePlayer((state) => state.currentTrack?.title);
  const hasUrl = usePlayer((state) => Boolean(state.currentTrack?.url));
  const isStopped = usePlayer((state) => state.isStopped);

  const { colors } = useTrackTheme(trackId, coverUrl, {
    prefetchAdjacent: false,
    fallback: "#712958",
  });

  if (!trackId || !hasUrl || isStopped) return null;

  const eqColor = colors?.lightVibrant || colors?.dominant || "white";
  const bgColor =
    colors?.darkVibrant || colors?.dominant || colors?.average || "#51847c";

  return (
    <TouchableOpacity
      pointerEvents={isFullViewOpen ? "none" : "auto"}
      activeOpacity={0.9}
      onPressIn={(e) => {
        swipeStartPosRef.current = {
          x: e.nativeEvent.pageX,
          y: e.nativeEvent.pageY,
        };
      }}
      onPressOut={(e) => handleSwipe(e, swipeStartPosRef.current)}
      style={[
        styles.container,
        { bottom: TAB_BAR_HEIGHT, backgroundColor: bgColor },
      ]}
    >
      <TouchableOpacity
        style={styles.artworkBtn}
        onPress={() => usePlayer.getState().playPause()}
        activeOpacity={0.85}
      >
        <Image
          source={
            coverUrl
              ? { uri: coverUrl }
              : require("../assets/images/images.jpeg")
          }
          style={styles.artworkImg}
          placeholder={{ blurhash: "LKO2?U%2Tw=w]~RBVZRi};RPxuwH" }}
          contentFit="cover"
          transition={1000}
        />

        <MiniPlayOverlay eqColor={eqColor} />
      </TouchableOpacity>

      <Text numberOfLines={2} style={styles.title}>
        {title}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    width: "98%",
    height: vh * 0.083,
    minHeight: 60,
    marginLeft: "1%",
    alignItems: "center",
    flexDirection: "row",
    gap: vw * 0.03,
    borderRadius: vw,
    position: "absolute",
    zIndex: 99999,
    paddingHorizontal: 8,
  },
  artworkBtn: {
    alignItems: "center",
    justifyContent: "center",
  },
  artworkImg: {
    width: IMG_SIZE,
    height: IMG_SIZE,
    borderRadius: IMG_RADIUS,
  },
  anim: {
    width: 35,
    height: 35,
    opacity: 0.8,
    position: "absolute",
  },
  title: {
    flex: 1,
    marginRight: vw * 0.04,
    fontWeight: "bold",
    fontFamily: "Sans",
    fontSize: vw * 0.0385,
    color: "#fff",
  },
});

export default TrackControllerMinView;
