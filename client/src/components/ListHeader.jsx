import { useState } from "react";
import {
  TouchableOpacity,
  Text,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { router } from "expo-router";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";
import {
  Canvas,
  Paragraph,
  Skia,
  FontWeight,
  TileMode,
} from "@shopify/react-native-skia";

import AccountMenuButton from "@components/AccountMenuButton.jsx";
import PlaylistActionBar from "@components/listHeader/PlaylistActionBar.jsx";
import SelectionActionBar from "@components/listHeader/SelectionActionBar.jsx";
import { formatHeaderTotalLabel } from "@utils/playlistUtils.js";
import { useMultiSelect } from "../store/appState.store.js";
import { SEASONAL_THEMES } from "@constants/seasonalParticles";

const TITLE_GRADIENT_COLORS = SEASONAL_THEMES.gradient;
const TITLE_FONT_FAMILY = "sans-serif";
const TITLE_VERTICAL_PADDING = 6;
const TITLE_HORIZONTAL_PADDING = 26; // matches styles.header paddingHorizontal: 13 * 2
const TITLE_TIERS = [
  { fontSize: 65, heightMultiplier: 1.06, maxLines: 1 },
  { fontSize: 38, heightMultiplier: 1.08, maxLines: 2 },
  { fontSize: 28, heightMultiplier: 1.08, maxLines: 3 },
];

const buildTitleParagraph = (rawTitle, width) => {
  const text = typeof rawTitle === "string" ? rawTitle : String(rawTitle ?? "");
  if (!text || width <= 0) return null;

  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setShader(
    Skia.Shader.MakeLinearGradient(
      { x: 0, y: 0 },
      { x: Math.max(300, width), y: 0 },
      TITLE_GRADIENT_COLORS.map((color) => Skia.Color(color)),
      null,
      TileMode.Clamp,
    ),
  );

  for (let i = 0; i < TITLE_TIERS.length; i += 1) {
    const tier = TITLE_TIERS[i];
    const isLast = i === TITLE_TIERS.length - 1;
    // Leave maxLines unset on non-final tiers so getLineMetrics() reports the
    // true wrapped line count; cap + ellipsis only on the final tier.
    const paragraphStyle = isLast
      ? { maxLines: tier.maxLines, ellipsis: "…" }
      : undefined;

    const paragraph = Skia.ParagraphBuilder.Make(paragraphStyle)
      .pushStyle(
        {
          fontFamilies: [TITLE_FONT_FAMILY],
          fontSize: tier.fontSize,
          fontStyle: { weight: FontWeight.Bold },
          heightMultiplier: tier.heightMultiplier,
        },
        paint,
      )
      .addText(text)
      .pop()
      .build();

    paragraph.layout(width);

    if (isLast || paragraph.getLineMetrics().length <= tier.maxLines) {
      return paragraph;
    }
  }

  return null;
};

const HeaderBackButton = () => {
  const insets = useSafeAreaInsets();
  const isSelecting = useMultiSelect((state) => state.selectedSongs.length > 0);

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

const HeaderTitle = ({ title, onPress, onLongPress, onLayout }) => {
  const { width: windowWidth } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const availableWidth =
    measuredWidth > 0
      ? measuredWidth
      : Math.max(1, windowWidth - TITLE_HORIZONTAL_PADDING);

  const paragraph = buildTitleParagraph(title, availableWidth);
  const canvasHeight = paragraph
    ? Math.ceil(paragraph.getHeight()) + TITLE_VERTICAL_PADDING
    : 0;

  const handleLayout = (e) => {
    const nextWidth = e.nativeEvent.layout.width;
    if (nextWidth > 0 && Math.abs(nextWidth - measuredWidth) > 0.5) {
      setMeasuredWidth(nextWidth);
    }
    onLayout?.(e);
  };

  return (
    <TouchableOpacity
      activeOpacity={0.3}
      style={styles.textCont}
      onPress={onPress}
      onLongPress={onLongPress}
      onLayout={handleLayout}
    >
      {paragraph && (
        <Canvas style={{ width: "100%", height: canvasHeight }}>
          <Paragraph paragraph={paragraph} x={0} y={2} width={availableWidth} />
        </Canvas>
      )}
    </TouchableOpacity>
  );
};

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
  const isSelecting = useMultiSelect((state) => state.selectedSongs.length > 0);

  const MIN_HEADER_HEIGHT = Math.max(0, HEADER_HEIGHT - (textHeight + 30));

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

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(
          scrollY?.get() ?? 0, // some screens may not pass scrollY
          [0, HEADER_HEIGHT],
          [0, -HEADER_HEIGHT / 2],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  // Account / back button fade out as the header collapses
  const fadeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY?.get() ?? 0,
      [0, MIN_HEADER_HEIGHT],
      [1, 0],
      Extrapolation.CLAMP,
    ),
  }));

  // Action bar: same fade + a small lift
  const shuffleStyle = useAnimatedStyle(() => {
    const y = scrollY?.get() ?? 0;
    return {
      opacity: interpolate(
        y,
        [0, MIN_HEADER_HEIGHT],
        [1, 0],
        Extrapolation.CLAMP,
      ),
      transform: [
        { translateY: interpolate(y, [0, 50], [0, -10], Extrapolation.CLAMP) },
      ],
    };
  });

  const totalLabel = formatHeaderTotalLabel(total);

  return (
    <Animated.View
      style={[
        styles.header,
        containerStyles,
        animStyle,
        {
          marginTop: isSelecting ? 23 : 0,
        },
      ]}
    >
      {showBackButton && (
        <Animated.View
          pointerEvents="box-none"
          style={[styles.accountSlot, fadeStyle]}
        >
          <HeaderBackButton />
        </Animated.View>
      )}
      {showAccountButton && (
        <Animated.View
          pointerEvents="box-none"
          style={[styles.accountSlot, fadeStyle]}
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
        shuffleStyle={shuffleStyle}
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
    gap: 20,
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
