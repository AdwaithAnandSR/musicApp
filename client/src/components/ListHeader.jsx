import { useState } from "react";
import { TouchableOpacity, Text, StyleSheet, Animated } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { router } from "expo-router";

import AccountMenuButton from "@components/AccountMenuButton.jsx";
import PlaylistActionBar from "@components/listHeader/PlaylistActionBar.jsx";
import SelectionActionBar from "@components/listHeader/SelectionActionBar.jsx";
import { formatHeaderTotalLabel } from "@utils/playlistUtils.js";
import { useMultiSelect } from "../store/appState.store.js";

const HeaderBackButton = () => {
    const insets = useSafeAreaInsets();
    const isSelecting = useMultiSelect(
        (state) => state.selectedSongs.length > 0,
    );

    if (isSelecting) return null;

    const top = Math.max(insets.top + 8, 36);

    const handleBack = () => {
        if (router.canGoBack()) {
            router.back();
        } else {
            router.replace("/secure/(tabs)/playlists/Playlists");
        }
    };

    return (
        <TouchableOpacity
            onPress={handleBack}
            activeOpacity={0.75}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={[styles.backBtn, { top }]}
        >
            <Ionicons name="chevron-back" size={22} color="#ffffff" />
        </TouchableOpacity>
    );
};

const HeaderTitle = ({ title, onPress, onLongPress, onLayout }) => (
    <TouchableOpacity
        activeOpacity={0.3}
        style={styles.textCont}
        onPress={onPress}
        onLongPress={onLongPress}
        onLayout={onLayout}
    >
        <Text
            numberOfLines={2}
            adjustsFontSizeToFit
            style={[styles.headerText, styles.headerTextFlex]}
        >
            {title + " "}
        </Text>
    </TouchableOpacity>
);

const Header = ({
    title,
    containerStyles,
    total,
    scrollY,
    scrollToMiddle,
    ID,
    isRandom = false,
    showAccountButton = false,
    showBackButton = false,
    onToggleRandom,
    onReshuffle,
    onPlayShuffled,
    onDownload,
    onDelete,
    HEADER_HEIGHT = 200,
}) => {
    const [textHeight, setTextHeight] = useState(60);
    const isSelecting = useMultiSelect(
        (state) => state.selectedSongs.length > 0,
    );

    const MIN_HEADER_HEIGHT = Math.max(0, HEADER_HEIGHT - (textHeight + 30));
    const translateY = scrollY?.interpolate({
        inputRange: [0, MIN_HEADER_HEIGHT],
        outputRange: [0, -MIN_HEADER_HEIGHT],
        extrapolate: "clamp",
    });

    const isPlaylist =
        typeof ID === "string" &&
        ID !== "HOME" &&
        ID !== "SEARCH" &&
        !ID.startsWith("SEARCH-");

    const isRecentlyAdded = ID === "6a3e689cfba948ae55682fe3";

    const handleShortPress = () =>
        typeof scrollToMiddle === "function" && scrollToMiddle();

    const handleLongPress = () =>
        typeof scrollToMiddle === "function" && scrollToMiddle(0);

    const shuffleOpacity = scrollY
        ? scrollY.interpolate({
              inputRange: [0, MIN_HEADER_HEIGHT],
              outputRange: [1, 0],
              extrapolate: "clamp",
          })
        : 1;

    const shuffleTranslateY = scrollY
        ? scrollY.interpolate({
              inputRange: [0, 50],
              outputRange: [0, -10],
              extrapolate: "clamp",
          })
        : 0;

    const totalLabel = formatHeaderTotalLabel(total);

    return (
        <Animated.View
            style={[
                styles.header,
                containerStyles,
                {
                    transform: [{ translateY }],
                    marginTop: isSelecting ? 23 : 0,
                },
            ]}
        >
            {showBackButton && (
                <Animated.View
                    pointerEvents="box-none"
                    style={[styles.accountSlot, { opacity: shuffleOpacity }]}
                >
                    <HeaderBackButton />
                </Animated.View>
            )}
            {showAccountButton && (
                <Animated.View
                    pointerEvents="box-none"
                    style={[styles.accountSlot, { opacity: shuffleOpacity }]}
                >
                    <AccountMenuButton />
                </Animated.View>
            )}

            <PlaylistActionBar
                isPlaylist={isPlaylist}
                isRecentlyAdded={isRecentlyAdded}
                isRandom={isRandom}
                onToggleRandom={onToggleRandom}
                onReshuffle={onReshuffle}
                onPlayShuffled={onPlayShuffled}
                onDownload={onDownload}
                onDelete={onDelete}
                shuffleOpacity={shuffleOpacity}
                shuffleTranslateY={shuffleTranslateY}
            />

            <HeaderTitle
                title={title}
                onPress={handleShortPress}
                onLongPress={handleLongPress}
                onLayout={(e) => {
                    const height = e.nativeEvent.layout.height;
                    if (height > 0) setTextHeight(height);
                }}
            />

            {Boolean(totalLabel && !isSelecting) && (
                <Text numberOfLines={1} style={styles.totalLabel}>
                    {totalLabel}
                </Text>
            )}

            <SelectionActionBar
                ID={ID}
                title={title}
                isPlaylist={isPlaylist}
                isRecentlyAdded={isRecentlyAdded}
            />
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    header: {
        overflow: "hidden",
        paddingBottom: 5,
        paddingHorizontal: 13,
        justifyContent: "flex-end",
        position: "absolute",
        alignSelf: "flex-start",
        top: 0,
        width: "100%",
        zIndex: 1,
    },
    textCont: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        alignSelf: "flex-start",
        paddingHorizontal: 10,
        gap: 20,
        width: "100%",
    },
    headerText: {
        color: "white",
        fontWeight: "bold",
        fontSize: 50,
        letterSpacing: -1,
        textShadowColor: "rgba(0,0,0,1)",
        textShadowOffset: { width: 3, height: 3 },
        textShadowRadius: 5,
    },
    headerTextFlex: {
        flexShrink: 1,
        width: "100%",
    },
    totalLabel: {
        color: "#94a3b8",
        fontSize: 13,
        fontWeight: "600",
        paddingHorizontal: 12,
        marginTop: 2,
    },
    accountSlot: {
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 5,
    },
    backBtn: {
        position: "absolute",
        left: 16,
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: "rgba(255,255,255,0.08)",
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.14)",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 5,
    },
});

export default Header;
