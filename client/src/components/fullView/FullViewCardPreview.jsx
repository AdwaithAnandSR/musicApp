import { View, Text, StyleSheet, Dimensions, ActivityIndicator } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import Entypo from "@react-native-vector-icons/entypo/static";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import AntDesign from "@react-native-vector-icons/ant-design/static";
import Feather from "@react-native-vector-icons/feather/static";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons/static";
import MaterialIcons from "@react-native-vector-icons/material-icons/static";

import { isDarkColor, makeLightColor } from "@services/colors";

const { height: vh, width: vw } = Dimensions.get("window");

const SLIDER_WIDTH = vw * 0.65;
const blurhash =
    "|rF?hV%2WCj[ayj[a|j[az_NaeWBj@ayfRayfQfQM{M|azj[azf6fQfQfQIpWXofj[ayj[j[fQayWCoeoeaya}j[ayfQa{oLj?j[WVj[ayayj[fQoff7azayj[ayj[j[ayofayayayj[fQj[ayayj[ayfjj[j[ayjuayj[";
const blurhashPlaceholder = { blurhash };

const formatTime = seconds => {
    if (!seconds || seconds < 0) return "00:00";
    const minutes = Math.floor(seconds / 60);
    const secs = Math.floor(seconds - minutes * 60);
    return (
        (minutes < 10 ? `0${minutes}` : minutes) +
        ":" +
        (secs < 10 ? `0${secs}` : secs)
    );
};

/**
 * Non-interactive stacked Full View page rendered directly under the active
 * Full View card. Drives its own UI-thread parallax transforms and depth scrim
 * directly from shared values so there is zero frame lag or transparent gap.
 */
const FullViewCardPreview = ({
    track,
    colors,
    repeatMode,
    isPlaying,
    isLoadingNext,
    slot, // "next" | "prev" | "both" | "committed"
    cardAngle,
    underAngle,
    underTranslateX,
    underScale,
    underScrim,
    cardSizeSV
}) => {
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
    const firstArtist = track?.artist?.split?.(",")?.[0]?.trim();
    const hasArtist = Boolean(
        firstArtist && firstArtist.toLowerCase() !== "unknown"
    );
    const isFav = Boolean(track?.isFav);

    const cardAnimatedStyle = useAnimatedStyle(() => {
        "worklet";
        const deg = cardAngle.value;
        const uDeg = underAngle.value;
        const tx = underTranslateX.value;
        const sc = underScale.value;

        let visible = false;
        if (slot === "committed" || slot === "both") {
            visible = true;
        } else if (slot === "next") {
            visible = deg <= 0;
        } else if (slot === "prev") {
            visible = deg > 0;
        }

        if (!visible) {
            return {
                opacity: 0,
                transform: [{ translateX: vw * 3 }]
            };
        }

        const absUDeg = Math.abs(uDeg);
        if (absUDeg < 0.01) {
            return {
                opacity: 1,
                transform: [{ translateX: tx }, { scale: sc }]
            };
        }

        const { width: w, height: h } = cardSizeSV.value;
        const px = uDeg < 0 ? -w / 2 : w / 2;
        const py = h / 2;

        return {
            opacity: 1,
            transform: [
                { translateX: tx },
                { scale: sc },
                { translateX: px },
                { translateY: py },
                { rotateZ: `${uDeg}deg` },
                { translateX: -px },
                { translateY: -py }
            ]
        };
    });

    const scrimAnimatedStyle = useAnimatedStyle(() => {
        "worklet";
        return {
            opacity: underScrim.value
        };
    });

    return (
        <Animated.View
            pointerEvents="none"
            collapsable={false}
            style={[styles.wrapper, cardAnimatedStyle]}
        >
            <LinearGradient
                colors={[topColor, "#000000"]}
                style={styles.container}
            >
                {isLoadingNext && !track ? (
                    <View style={styles.loadingFallback}>
                        <ActivityIndicator size="large" color="#ffffff" />
                        <Text style={styles.loadingText}>Loading next track...</Text>
                    </View>
                ) : (
                    <>
                        {/* NavBar placeholder matching NavBar.jsx */}
                        <View style={styles.navbar}>
                            <View style={styles.navbarRight}>
                                <Entypo name="chevron-down" size={24} color="white" />
                                <Entypo name="dots-three-vertical" size={24} color="white" />
                            </View>
                        </View>

                        {/* TrackTitle */}
                        <View style={styles.titleWrapper}>
                            <View style={styles.titleRow}>
                                {track?.videoUrl ? (
                                    <Ionicons
                                        name="videocam"
                                        size={vw * 0.04}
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
                                {hasArtist && (
                                    <View
                                        style={[
                                            styles.options,
                                            { borderColor: activeLyricColor }
                                        ]}
                                    >
                                        <Feather name="user" size={15} color="white" />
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
                                            size={12}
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
                                            size={12}
                                            color="white"
                                        />
                                        <Text style={styles.optionsText}>lyric 2</Text>
                                    </View>
                                )}
                            </View>
                        </View>

                        {/* CoverArtwork */}
                        <View style={styles.artworkRow}>
                            <View style={styles.imageContainer}>
                                <Image
                                    source={
                                        coverUrl
                                            ? { uri: coverUrl }
                                            : require("@assets/images/images.jpeg")
                                    }
                                    placeholder={blurhashPlaceholder}
                                    contentFit="cover"
                                    cachePolicy="memory-disk"
                                    transition={0}
                                    filter="contrast(1.25) brightness(0.8)"
                                    style={[
                                        styles.imageFill,
                                        {
                                            boxShadow: shadowColor
                                                ? `0px 30px 40px ${shadowColor}b0`
                                                : "none"
                                        }
                                    ]}
                                />
                            </View>
                        </View>

                        {/* SliderContainer */}
                        <View style={styles.sliderContainer}>
                            <Text style={styles.timeText}>00:00</Text>
                            <View style={styles.sliderHitSlop}>
                                <View style={styles.sliderBackgroundTrack} />
                                <View
                                    style={[
                                        styles.thumb,
                                        { backgroundColor: accentColor, left: -7.5 }
                                    ]}
                                />
                            </View>
                            <Text style={styles.timeText}>
                                {formatTime(track?.duration ? track.duration : -1)}
                            </Text>
                        </View>

                        {/* Controllers */}
                        <View style={styles.controlsOuter}>
                            <View style={styles.controlsRow}>
                                <View style={styles.ctrlBtn}>
                                    <AntDesign name="step-backward" size={33} color="white" />
                                </View>
                                <View style={styles.ctrlBtn}>
                                    <Ionicons
                                        name={isPlaying ? "pause" : "play"}
                                        size={isPlaying ? 33 : 28}
                                        color="white"
                                    />
                                </View>
                                <View style={styles.ctrlBtn}>
                                    <AntDesign name="step-forward" size={33} color="white" />
                                </View>
                            </View>
                        </View>

                        {/* Footer */}
                        <View style={styles.footer}>
                            <View style={styles.footerIconBtn}>
                                {repeatMode === "one" ? (
                                    <MaterialIcons
                                        name="repeat-one"
                                        size={25}
                                        color="#22c55e"
                                    />
                                ) : repeatMode === "off" ? (
                                    <MaterialCommunityIcons
                                        name="repeat-off"
                                        size={25}
                                        color="#64748b"
                                    />
                                ) : (
                                    <Feather name="repeat" size={25} color="#22c55e" />
                                )}
                            </View>
                            <View style={styles.footerIconBtn}>
                                <Entypo
                                    name={isFav ? "heart" : "heart-outlined"}
                                    size={30}
                                    color={isFav ? "#ef4444" : "white"}
                                />
                            </View>
                            <View style={styles.footerIconBtn}>
                                <Feather name="clock" size={25} color="white" />
                            </View>
                        </View>
                    </>
                )}
            </LinearGradient>

            {/* Subtle depth shadow lifted as the active card slides away */}
            <Animated.View
                pointerEvents="none"
                collapsable={false}
                style={[styles.scrim, scrimAnimatedStyle]}
            />
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    wrapper: {
        ...StyleSheet.absoluteFillObject,
        borderRadius: 26,
        overflow: "hidden",
        backgroundColor: "#000000"
    },
    container: {
        flex: 1,
        borderRadius: 26
    },
    loadingFallback: {
        flex: 1,
        justifyContent: "center",
        alignItems: "center",
        gap: 12
    },
    loadingText: {
        color: "rgba(255,255,255,0.7)",
        fontSize: 14,
        fontWeight: "600"
    },
    navbar: {
        width: "100%",
        height: "10%",
        flexDirection: "row",
        justifyContent: "flex-end",
        alignItems: "flex-end",
        paddingHorizontal: vw * 0.05
    },
    navbarRight: {
        flexDirection: "row",
        alignItems: "center",
        gap: vw * 0.05
    },
    titleWrapper: {
        minHeight: vh * 0.08,
        justifyContent: "center"
    },
    titleRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        width: "80%",
        alignSelf: "center",
        marginTop: vh * 0.03,
        gap: vw * 0.015
    },
    title: {
        color: "white",
        fontSize: vw * 0.045,
        fontWeight: "bold",
        textAlign: "center",
        flexShrink: 1
    },
    videoIcon: {
        marginTop: 1
    },
    optionsContainer: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: vw * 0.075,
        minHeight: vh * 0.05
    },
    optionsRight: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: vw * 0.03
    },
    options: {
        paddingHorizontal: vw * 0.02,
        paddingVertical: vh * 0.004,
        borderWidth: 1,
        borderRadius: 22,
        flexDirection: "row",
        alignItems: "center",
        gap: 3
    },
    optionsText: {
        color: "white",
        fontSize: 11,
        fontWeight: "600"
    },
    artworkRow: {
        width: "100%",
        paddingVertical: vh * 0.03
    },
    imageContainer: {
        width: vw * 0.85,
        height: vw * 0.85,
        borderRadius: vw * 0.1,
        overflow: "hidden",
        alignSelf: "center",
        justifyContent: "center"
    },
    imageFill: {
        width: "100%",
        height: "100%"
    },
    sliderContainer: {
        width: "100%",
        flexDirection: "row",
        justifyContent: "center",
        alignItems: "center",
        marginVertical: vh * 0.04
    },
    sliderHitSlop: {
        width: SLIDER_WIDTH,
        height: 40,
        justifyContent: "center",
        marginHorizontal: 15
    },
    sliderBackgroundTrack: {
        width: "100%",
        height: 4,
        backgroundColor: "#a6a5a5",
        borderRadius: 2,
        position: "absolute"
    },
    thumb: {
        width: 15,
        height: 15,
        borderRadius: 7.5,
        position: "absolute"
    },
    timeText: {
        color: "white",
        width: 45,
        textAlign: "center",
        fontSize: 12
    },
    controlsOuter: {
        width: "100%",
        alignItems: "center",
        justifyContent: "center",
        minHeight: 60,
        marginVertical: 10
    },
    controlsRow: {
        width: "70%",
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        alignSelf: "center"
    },
    ctrlBtn: {
        padding: 12,
        justifyContent: "center",
        alignItems: "center",
        borderRadius: 40
    },
    footer: {
        flex: 1,
        justifyContent: "space-around",
        alignItems: "center",
        flexDirection: "row",
        paddingHorizontal: 50,
        gap: 50,
        marginTop: 25
    },
    footerIconBtn: {
        width: 32,
        height: 32,
        alignItems: "center",
        justifyContent: "center"
    },
    scrim: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: "#000000"
    }
});

export default FullViewCardPreview;
