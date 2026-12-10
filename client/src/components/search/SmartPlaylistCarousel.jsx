import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import Ionicons from "@react-native-vector-icons/ionicons/static";

import {
    formatSongCountLabel,
    getGroupCover,
} from "@utils/smartSearchUtils.js";

const DEFAULT_IMAGE = require("@assets/images/DefaultImage.jpeg");
const CARD_WIDTH = 144;
const CARD_HEIGHT = 186;

const PlaylistCard = ({ item, onPress }) => {
    const coverUri = getGroupCover(item);
    const count = Array.isArray(item?.songs) ? item.songs.length : 0;
    const isAll = item?.id === "all";

    return (
        <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => onPress(item)}
            style={[styles.card, isAll && styles.allCard]}
        >
            <View style={styles.coverWrap}>
                <Image
                    source={coverUri ? { uri: coverUri } : DEFAULT_IMAGE}
                    placeholder={{ blurhash: "L10U~q%M00t7%MRj00of00RjRjRj" }}
                    contentFit="cover"
                    transition={200}
                    recyclingKey={`smart-card-${item.id}`}
                    style={styles.coverImage}
                />
                <View style={[styles.badge, isAll && styles.allBadge]}>
                    <Ionicons
                        name={isAll ? "albums" : "musical-notes"}
                        size={12}
                        color={isAll ? "#000000" : "#ffffff"}
                    />
                </View>
            </View>

            <View style={styles.cardBody}>
                <Text numberOfLines={1} style={styles.cardTitle}>
                    {item.label}
                </Text>
                <Text numberOfLines={1} style={styles.cardSubtitle}>
                    {formatSongCountLabel(count)}
                </Text>
            </View>
        </TouchableOpacity>
    );
};

const SmartPlaylistCarousel = ({ groupedPlaylists, onSelectPlaylist }) => {
    if (!Array.isArray(groupedPlaylists) || groupedPlaylists.length <= 1) {
        return null;
    }

    return (
        <View style={styles.section}>
            <Text style={styles.sectionTitle}>Smart Playlists</Text>
            <View style={styles.carouselFrame}>
                <FlashList
                    horizontal
                    data={groupedPlaylists}
                    estimatedItemSize={CARD_WIDTH + 12}
                    keyExtractor={(item) => String(item.id)}
                    renderItem={({ item }) => (
                        <PlaylistCard item={item} onPress={onSelectPlaylist} />
                    )}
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
        paddingHorizontal: 16,
    },
    card: {
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        marginRight: 12,
        borderRadius: 16,
        overflow: "hidden",
        backgroundColor: "#141418",
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.08)",
    },
    allCard: {
        borderColor: "rgba(34,249,126,0.45)",
    },
    coverWrap: {
        width: "100%",
        height: 126,
        backgroundColor: "#1e1e24",
        position: "relative",
    },
    coverImage: {
        width: "100%",
        height: "100%",
    },
    badge: {
        position: "absolute",
        right: 8,
        bottom: 8,
        width: 24,
        height: 24,
        borderRadius: 12,
        backgroundColor: "rgba(0,0,0,0.68)",
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.14)",
    },
    allBadge: {
        backgroundColor: "#22f97e",
        borderColor: "#22f97e",
    },
    cardBody: {
        flex: 1,
        paddingHorizontal: 10,
        paddingVertical: 8,
        justifyContent: "center",
    },
    cardTitle: {
        color: "#ffffff",
        fontSize: 14,
        fontWeight: "700",
        marginBottom: 2,
    },
    cardSubtitle: {
        color: "#9ca3af",
        fontSize: 12,
        fontWeight: "500",
    },
});

export default SmartPlaylistCarousel;
