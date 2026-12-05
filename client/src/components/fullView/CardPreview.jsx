import { View, Text, StyleSheet, Dimensions } from "react-native";
import Animated, {
  useAnimatedStyle,
  interpolate,
  Extrapolation,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import Entypo from "@react-native-vector-icons/entypo/static";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import AntDesign from "@react-native-vector-icons/ant-design/static";
import Feather from "@react-native-vector-icons/feather/static";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons/static";
import MaterialIcons from "@react-native-vector-icons/material-icons/static";

const { height: vh } = Dimensions.get("window");

import { usePlayer } from "@store/player";
import { isDarkColor, makeLightColor } from "@services/colors";
import {
  ARTWORK_MARGIN_Y,
  ARTWORK_RADIUS,
  ARTWORK_SIZE,
  BLURHASH_PLACEHOLDER,
  CARD_BORDER_RADIUS,
  CONTROLS_BTN_PADDING,
  CONTROLS_HEIGHT,
  CONTROLS_MARGIN_Y,
  CONTROLS_PLAY_ICON_SIZE,
  CONTROLS_PAUSE_ICON_SIZE,
  CONTROLS_ROW_WIDTH,
  CONTROLS_SKIP_ICON_SIZE,
  FOOTER_BUTTON_SIZE,
  FOOTER_GAP,
  FOOTER_HEART_ICON_SIZE,
  FOOTER_ICON_SIZE,
  FOOTER_MARGIN_TOP,
  FOOTER_PADDING_X,
  NAVBAR_GAP,
  NAVBAR_HEIGHT,
  NAVBAR_ICON_SIZE,
  NAVBAR_PADDING_X,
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
  SLIDER_HIT_HEIGHT,
  SLIDER_MARGIN_Y,
  SLIDER_THUMB_SIZE,
  SLIDER_TIME_FONT_SIZE,
  SLIDER_TIME_LINE_HEIGHT,
  SLIDER_TIME_WIDTH,
  SLIDER_TRACK_HEIGHT,
  SLIDER_WIDTH,
  TITLE_FONT_SIZE,
  TITLE_LINE_HEIGHT,
  TITLE_ROW_GAP,
  TITLE_ROW_MARGIN_TOP,
  TITLE_VIDEO_ICON_SIZE,
  TITLE_WRAPPER_HEIGHT,
  formatTrackTime,
  getTrackArtists,
} from "./fullViewLayout.js";

/**
 * Non-interactive stacked Full View page rendered directly under the active
 * Full View card, matching the front card's exact vertical section geometry.
 */

const FullViewCardPreview = ({ track, colors, repeatMode, cardAngle }) => {
  const isPlaying = usePlayer((state) => state.isPlaying);
  const resolvedColors =
    colors ||
    (track?.colors && Object.keys(track.colors).length > 0
      ? track.colors
      : null);
  const topColor =
    resolvedColors?.darkVibrant ||
    resolvedColors?.dominant ||
    resolvedColors?.average ||
    "#111111";

  const lightColor = isDarkColor(resolvedColors?.lightVibrant)
    ? makeLightColor(resolvedColors?.lightVibrant)
    : resolvedColors?.lightVibrant;

  const activeLyricColor = lightColor ?? "rgb(246,7,135)";
  const accentColor = lightColor || "#FFFFFF";
  const shadowColor = resolvedColors?.lightMuted;

  const coverUrl = track?.cover || track?.artwork;
  const firstArtist = getTrackArtists(track?.artist)[0];
  const isFav = Boolean(track?.isFav);

  const cardAnim = useAnimatedStyle(() => {
    "worklet";
    const absDeg = Math.abs(cardAngle.get());
    const opacity = interpolate(absDeg, [0, 80], [1, 0], Extrapolation.CLAMP);

    return { opacity };
  });

  return (
    <Animated.View
      pointerEvents="none"
      collapsable={false}
      style={[styles.cardStyle]}
    >
      <Animated.View style={[styles.overlay, cardAnim]} />
      <LinearGradient colors={[topColor, "#000000"]} style={styles.container}>
        {/* NavBar */}
        <View style={styles.navbar}>
          <View style={styles.navbarRight}>
            <Entypo name="chevron-down" size={NAVBAR_ICON_SIZE} color="white" />
            <Entypo
              name="dots-three-vertical"
              size={NAVBAR_ICON_SIZE}
              color="white"
            />
          </View>
        </View>

        {/* TrackTitle */}
        <View style={styles.titleWrapper}>
          <View style={styles.titleRow}>
            {track?.videoUrl ? (
              <Ionicons
                name="videocam"
                size={TITLE_VIDEO_ICON_SIZE}
                color="rgba(255,255,255,0.7)"
                style={styles.videoIcon}
              />
            ) : null}
            <Text numberOfLines={2} style={styles.title}>
              {track?.title || ""}
            </Text>
          </View>
        </View>

        {/* OptionsContainer */}
        <View style={styles.optionsContainer}>
          <View>
            {firstArtist && (
              <View style={[styles.options, { borderColor: activeLyricColor }]}>
                <Feather
                  name="user"
                  size={OPTIONS_USER_ICON_SIZE}
                  color="white"
                />
                <Text
                  adjustsFontSizeToFit
                  numberOfLines={1}
                  style={styles.optionsText}
                >
                  {firstArtist}
                </Text>
              </View>
            )}
          </View>
          <View style={styles.optionsRight}>
            {track?.lyrics?.length > 0 && (
              <View style={[styles.options, { borderColor: "white" }]}>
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
              </View>
            )}
            {track?.lyricsAsText?.length > 0 && (
              <View style={[styles.options, { borderColor: "white" }]}>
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
                  lyric 2
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* CoverArtwork */}
        <View style={styles.imageContainer}>
          <Image
            source={
              coverUrl
                ? { uri: coverUrl }
                : require("@assets/images/images.jpeg")
            }
            placeholder={BLURHASH_PLACEHOLDER}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={0}
            filter="contrast(1.25) brightness(0.8)"
            style={[
              styles.imageFill,
              {
                boxShadow: shadowColor
                  ? `0px 30px 40px ${shadowColor}b0`
                  : "none",
              },
            ]}
          />
        </View>

        {/* SliderContainer */}
        <View style={styles.sliderContainer}>
          <Text style={styles.timeText}>00:00</Text>
          <View style={styles.sliderHitSlop}>
            <View style={styles.sliderBackgroundTrack} />
            <View
              style={[
                styles.thumb,
                { backgroundColor: accentColor, left: -SLIDER_THUMB_SIZE / 2 },
              ]}
            />
          </View>
          <Text style={styles.timeText}>
            {formatTrackTime(track?.duration ? track.duration : -1)}
          </Text>
        </View>

        {/* Controllers */}
        <View style={styles.controlsOuter}>
          <View style={styles.controlsRow}>
            <View style={styles.ctrlBtn}>
              <AntDesign
                name="step-backward"
                size={CONTROLS_SKIP_ICON_SIZE}
                color="white"
              />
            </View>
            <View style={styles.ctrlBtn}>
              <Ionicons
                name={isPlaying ? "pause" : "play"}
                size={
                  isPlaying ? CONTROLS_PAUSE_ICON_SIZE : CONTROLS_PLAY_ICON_SIZE
                }
                color="white"
              />
            </View>
            <View style={styles.ctrlBtn}>
              <AntDesign
                name="step-forward"
                size={CONTROLS_SKIP_ICON_SIZE}
                color="white"
              />
            </View>
          </View>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <View style={styles.footerIconBtn}>
            {repeatMode === "one" ? (
              <MaterialIcons
                name="repeat-one"
                size={FOOTER_ICON_SIZE}
                color="#22c55e"
              />
            ) : repeatMode === "off" ? (
              <MaterialCommunityIcons
                name="repeat-off"
                size={FOOTER_ICON_SIZE}
                color="#64748b"
              />
            ) : (
              <Feather name="repeat" size={FOOTER_ICON_SIZE} color="#22c55e" />
            )}
          </View>
          <View style={styles.footerIconBtn}>
            <Entypo
              name={isFav ? "heart" : "heart-outlined"}
              size={FOOTER_HEART_ICON_SIZE}
              color={isFav ? "#ef4444" : "white"}
            />
          </View>
          <View style={styles.footerIconBtn}>
            <Feather name="clock" size={FOOTER_ICON_SIZE} color="white" />
          </View>
        </View>
      </LinearGradient>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  cardStyle: {
    flex: 1,
    height: vh,
  },
  overlay:{
    position:"absolute",
    top:0,
    left:0,
    height:vh,
    width: "100%",
    zIndex: 999,
    backgroundColor: "black"
  },
  container: {
    flex: 1,
    justifyContent: "space-between",
    borderRadius: CARD_BORDER_RADIUS,
  },
  navbar: {
    width: "100%",
    height: NAVBAR_HEIGHT,
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "flex-end",
    paddingHorizontal: NAVBAR_PADDING_X,
  },
  navbarRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: NAVBAR_GAP,
  },
  titleWrapper: {
    height: TITLE_WRAPPER_HEIGHT,
    justifyContent: "center",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    width: "80%",
    alignSelf: "center",
    marginTop: TITLE_ROW_MARGIN_TOP,
    gap: TITLE_ROW_GAP,
  },
  title: {
    color: "white",
    fontSize: TITLE_FONT_SIZE,
    lineHeight: TITLE_LINE_HEIGHT,
    includeFontPadding: false,
    fontWeight: "bold",
    textAlign: "center",
    flexShrink: 1,
  },
  videoIcon: {
    marginTop: 1,
  },
  optionsContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: OPTIONS_PADDING_X,
    height: OPTIONS_CONTAINER_HEIGHT,
  },
  optionsRight: {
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
  optionsText: {
    color: "white",
    fontSize: OPTIONS_TEXT_SIZE,
    lineHeight: OPTIONS_TEXT_LINE_HEIGHT,
    includeFontPadding: false,
    fontWeight: "600",
  },
  imageContainer: {
    width: ARTWORK_SIZE,
    height: ARTWORK_SIZE,
    borderRadius: ARTWORK_RADIUS,
    overflow: "hidden",
    alignSelf: "center",
    marginVertical: ARTWORK_MARGIN_Y,
    justifyContent: "center",
  },
  imageFill: {
    width: "100%",
    height: "100%",
  },
  sliderContainer: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginVertical: SLIDER_MARGIN_Y,
  },
  sliderHitSlop: {
    width: SLIDER_WIDTH,
    height: SLIDER_HIT_HEIGHT,
    justifyContent: "center",
    marginHorizontal: 15,
  },
  sliderBackgroundTrack: {
    width: "100%",
    height: SLIDER_TRACK_HEIGHT,
    backgroundColor: "#a6a5a5",
    borderRadius: SLIDER_TRACK_HEIGHT / 2,
    position: "absolute",
  },
  thumb: {
    width: SLIDER_THUMB_SIZE,
    height: SLIDER_THUMB_SIZE,
    borderRadius: SLIDER_THUMB_SIZE / 2,
    position: "absolute",
  },
  timeText: {
    color: "white",
    width: SLIDER_TIME_WIDTH,
    textAlign: "center",
    fontSize: SLIDER_TIME_FONT_SIZE,
    lineHeight: SLIDER_TIME_LINE_HEIGHT,
    includeFontPadding: false,
  },
  controlsOuter: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    height: CONTROLS_HEIGHT,
    marginVertical: CONTROLS_MARGIN_Y,
  },
  controlsRow: {
    width: CONTROLS_ROW_WIDTH,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    alignSelf: "center",
  },
  ctrlBtn: {
    padding: CONTROLS_BTN_PADDING,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 40,
  },
  footer: {
    flex: 1,
    height: "100%",
    justifyContent: "space-around",
    alignItems: "center",
    flexDirection: "row",
    paddingHorizontal: FOOTER_PADDING_X,
    gap: FOOTER_GAP,
    marginTop: FOOTER_MARGIN_TOP,
  },
  footerIconBtn: {
    width: FOOTER_BUTTON_SIZE,
    height: FOOTER_BUTTON_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
});

export default FullViewCardPreview;
