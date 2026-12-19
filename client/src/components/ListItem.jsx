import { Text, View, StyleSheet } from "react-native";
import { Image } from "expo-image";

import { GlassCard } from "@components/kinetic/GlassCard";
import { SkiaMicroVisualizer } from "@components/kinetic/SkiaMicroVisualizer";
import DownloadProgressText from "@components/listItem/DownloadProgressText.jsx";
import PlayingIndicator from "@components/listItem/PlayingIndicator.jsx";
import SelectionCheckmark from "@components/listItem/SelectionCheckmark.jsx";
import TrackTitleRow from "@components/listItem/TrackTitleRow.jsx";
import { useOptionalTheme } from "@context/ThemeContext";

import {
  useMultiSelect,
  useStatus,
  useAppStatus,
} from "../store/appState.store.js";
import { usePlayer } from "../store/player.js";

const hashSeed = (input) => {
  const str = String(input ?? "");
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
};

const ThumbnailWaveOverlay = ({ songId, accentColor }) => {
  const isCurrentTrack = usePlayer(
    (state) => state.currentTrackId === songId,
  );
  const isPlaying = usePlayer(
    (state) => state.currentTrackId === songId && Boolean(state.isPlaying),
  );

  if (!isCurrentTrack) return null;

  return (
    <SkiaMicroVisualizer
      isPlaying={isPlaying}
      variant="thumbnail"
      width={28}
      height={20}
      color={accentColor}
      seed={hashSeed(songId)}
      style={styles.thumbOverlay}
    />
  );
};

const ListItem = ({
  item,
  ID,
  text = "",
  isRandomPlaylist = false,
  randomSeed = null,
}) => {
  const theme = useOptionalTheme();
  const songId = item?.id || item?._id;
  const isCurrentTrack = usePlayer(
    (state) => Boolean(songId) && state.currentTrackId === songId,
  );

  if (!item?.url) return null;

  const accentColor = theme?.colors.accent;
  const borderRadius = 18;

  const handleShortPress = () => {
    useAppStatus.getState().setPopUpOption(-1, null, null);
    const { selectedSongs, updateSelectedSongs } = useMultiSelect.getState();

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

  const handleOpenOptions = (event) => {
    const y = Math.max(0, (event?.absoluteY ?? 0) - (event?.y ?? 0));
    useAppStatus.getState().setPopUpOption(y, songId, ID, item);
  };

  return (
    <GlassCard
      elevation={isCurrentTrack ? "medium" : "subtle"}
      borderRadius={borderRadius}
      active={isCurrentTrack}
      accentColor={accentColor}
      onPress={handleShortPress}
      onLongPress={handleOpenOptions}
      style={styles.cardOuter}
      contentStyle={styles.cardInner}
      accessibilityRole="button"
      accessibilityLabel={item.title || "Play track"}
    >
      <SelectionCheckmark songId={songId} />

      <View
        style={[
          styles.imageContainer,
          isCurrentTrack && accentColor
            ? { borderColor: accentColor, borderWidth: 1 }
            : null,
        ]}
      >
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
        <ThumbnailWaveOverlay songId={songId} accentColor={accentColor} />
      </View>

      <View style={styles.content}>
        <TrackTitleRow songId={songId} title={item.title} search={text} />
        {item.artist &&
        typeof item.artist === "string" &&
        item.artist.trim().toLowerCase() !== "unknown" ? (
          <Text
            numberOfLines={1}
            style={[
              styles.artistText,
              { color: theme?.colors.textSecondary ?? "#8E9AA8" },
            ]}
          >
            {item.artist.trim()}
          </Text>
        ) : null}
        <DownloadProgressText songId={songId} />
      </View>

      <PlayingIndicator songId={songId} />
    </GlassCard>
  );
};

const styles = StyleSheet.create({
  cardOuter: {
    marginHorizontal: 12,
    marginVertical: 5,
  },
  cardInner: {
    minHeight: 72,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  imageContainer: {
    width: 50,
    height: 50,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    flexShrink: 0,
  },
  image: {
    width: "100%",
    height: "100%",
  },
  thumbOverlay: {
    borderRadius: 14,
  },
  content: {
    flex: 1,
    gap: 2,
    justifyContent: "center",
  },
  artistText: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: "500",
    paddingRight: 4,
  },
});

export default ListItem;
