import { useEffect, useRef, useState } from "react";
import {
    Animated,
    Dimensions,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import {
    formatSongCountLabel,
    getGroupCover,
} from "@utils/smartSearchUtils.js";

const DEFAULT_IMAGE = require("@assets/images/DefaultImage.jpeg");
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);
const AnimatedExpoImage = Animated.createAnimatedComponent(Image);

const { width: vw } = Dimensions.get("window");
const CARD_WIDTH = Math.round(Math.min(Math.max(vw * 0.85, 186), 224));
const CARD_HEIGHT = Math.round(CARD_WIDTH * 1.52);
const CARD_GAP = 8;
const CARD_STRIDE = CARD_WIDTH + CARD_GAP;
const LIST_PADDING = 16;
const PARALLAX_X = 34;
const PARALLAX_Y = 18;

const PlaylistCard = ({ item, index, scrollX, scrollY, onPress }) => {
    const coverUri = getGroupCover(item);
    const count = Array.isArray(item?.songs) ? item.songs.length : 0;
    const isAll = item?.id === "all";

    const cardX = LIST_PADDING + index * CARD_STRIDE;
    const translateX = scrollX.interpolate({
        inputRange: [cardX - vw, cardX + CARD_WIDTH],
        outputRange: [-PARALLAX_X, PARALLAX_X],
        extrapolate: "clamp",
    });

    const translateY = scrollY
        ? scrollY.interpolate({
              inputRange: [0, 260],
              outputRange: [-PARALLAX_Y, PARALLAX_Y],
              extrapolate: "clamp",
          })
        : 0;

    return (
        <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => onPress(item)}
            style={[styles.card]}
        >
            <View style={styles.coverWrap}>
                <AnimatedExpoImage
                    source={coverUri ? { uri: coverUri } : DEFAULT_IMAGE}
                    placeholder={{ blurhash: "L10U~q%M00t7%MRj00of00RjRjRj" }}
                    contentFit="cover"
                    transition={200}
                    recyclingKey={`smart-card-${item.id}-${coverUri || "default"}`}
                    style={[
                        styles.parallaxImage,
                        { transform: [{ translateX }, { translateY }] },
                    ]}
                />

                
                <View style={[styles.badge, isAll && styles.allBadge]}>
                    <Ionicons
                        name={isAll ? "albums" : "musical-notes"}
                        size={14}
                        color={isAll ? "#000000" : "#ffffff"}
                    />
                </View>

                <LinearGradient
                    pointerEvents="none"
                    colors={[
                        "rgba(0,0,0,0.08)",
                        "rgba(0,0,0,0.28)",
                        "rgba(0,0,0,0.9)",
                    ]}
                    locations={[0, 0.48, 1]}
                    style={styles.overlay}
                />
                <View style={styles.cardOverlayBody}>
                    <Text numberOfLines={1} style={styles.cardTitle}>
                        {item.label}
                    </Text>
                    <Text numberOfLines={1} style={styles.cardSubtitle}>
                        {formatSongCountLabel(count)}
                    </Text>
                </View>
            </View>
        </TouchableOpacity>
    );
};

const SmartPlaylistCarousel = ({
    groupedPlaylists,
    scrollY,
    onSelectPlaylist,
}) => {
    const [scrollX] = useState(() => new Animated.Value(0));
    const carouselRef = useRef(null);

    useEffect(() => {
        scrollX.setValue(0);
        try {
            carouselRef.current?.scrollToOffset?.({ offset: 0, animated: false });
        } catch (_) {}
    }, [groupedPlaylists, scrollX]);

    if (!Array.isArray(groupedPlaylists) || groupedPlaylists.length <= 1) {
        return null;
    }

    return (
        <View style={styles.section}>
            <Text style={styles.sectionTitle}>Smart Playlists</Text>
            <View style={styles.carouselFrame}>
                <AnimatedFlashList
                    ref={carouselRef}
                    horizontal
                    data={groupedPlaylists}
                    estimatedItemSize={CARD_STRIDE}
                    keyExtractor={(item) => String(item.id)}
                    renderItem={({ item, index }) => (
                        <PlaylistCard
                            item={item}
                            index={index}
                            scrollX={scrollX}
                            scrollY={scrollY}
                            onPress={onSelectPlaylist}
                        />
                    )}
                    onScroll={Animated.event(
                        [{ nativeEvent: { contentOffset: { x: scrollX } } }],
                        { useNativeDriver: true },
                    )}
                    scrollEventThrottle={16}
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.listContent}
                />
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    section: {
        marginTop: 8,
        marginBottom: 14,
    },
    sectionTitle: {
        color: "#ffffff",
        fontSize: 16,
        fontWeight: "700",
        letterSpacing: -0.2,
        paddingHorizontal: 16,
        marginBottom: 10,
    },
    carouselFrame: {
        height: CARD_HEIGHT,
        width: "100%",
    },
    listContent: {
        paddingHorizontal: LIST_PADDING,
    },
    card: {
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        marginRight: CARD_GAP,
        borderRadius: 18,
        overflow: "hidden",
        backgroundColor: "#141418",
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.1)",
    },
    coverWrap: {
        width: "100%",
        height: "100%",
        overflow: "hidden",
        position: "relative",
        justifyContent: "flex-end",
    },
    parallaxImage: {
        position: "absolute",
        width: CARD_WIDTH + PARALLAX_X * 2,
        height: CARD_HEIGHT + PARALLAX_Y * 2,
        left: -PARALLAX_X,
        top: -PARALLAX_Y,
        
    },
    overlay: {
        position: "absolute",
        right: 0,
        top: 0,
        width: "100%",
        height: "100%",
    },
    badge: {
        position: "absolute",
        right: 12,
        top: 12,
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: "rgba(0,0,0,0.65)",
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.16)",
    },
    allBadge: {
        backgroundColor: "#22f97e",
        borderColor: "#22f97e",
    },
    cardOverlayBody: {
        paddingHorizontal: 14,
        paddingBottom: 14,
        paddingTop: 18,
    },
    cardTitle: {
        color: "#ffffff",
        fontSize: 17,
        fontWeight: "800",
        marginBottom: 3,
        textShadowColor: "rgba(0,0,0,0.8)",
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 6,
    },
    cardSubtitle: {
        color: "#d1d5db",
        fontSize: 13,
        fontWeight: "600",
    },
});

export default SmartPlaylistCarousel;
