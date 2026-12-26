import React, { useState } from "react";
import {
  View,
  TouchableOpacity,
  StyleSheet,
  Text,
  ScrollView,
  Modal,
  Pressable,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Entypo from "@react-native-vector-icons/entypo/static";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";

import { usePlayer } from "@store/player.js";
import { useAppStatus } from "@store/appState.store.js";
import queryClient from "@services/queryClient";
import Toast from "@services/Toast.js";
import { getTrackId } from "@services/trackColorsService.js";
import addSongsToPlaylist from "@controllers/playlists/addSongsToPlaylist.js";
import { triggerVideoDownload } from "@controllers/admin.js";
import { filterAddablePlaylists } from "@utils/playlistUtils.js";
import {
  NAVBAR_GAP,
  NAVBAR_HEIGHT,
  NAVBAR_ICON_SIZE,
  NAVBAR_PADDING_X,
  VIEWPORT_HEIGHT,
  VIEWPORT_WIDTH,
} from "./fullViewLayout.js";

import RecommendedNextSection from "./RecommendedNextSection.jsx";

const MenuItem = ({ label, icon, onPress }) => (
  <TouchableOpacity
    onPress={onPress}
    style={styles.menuItem}
    activeOpacity={0.7}
  >
    {icon}
    <Text style={styles.menuText}>{label}</Text>
  </TouchableOpacity>
);

const requestedVideoSongIds = new Set();

const GenerateVideoMenuItem = () => {
  const isAdmin = useAppStatus((state) => state.user?.role === "admin");
  const trackId = usePlayer((state) => getTrackId(state.currentTrack));
  const ytId = usePlayer((state) => state.currentTrack?.ytId);
  const hasVideo = usePlayer((state) => Boolean(state.currentTrack?.videoUrl));
  const [requestState, setRequestState] = useState({
    songId: null,
    status: "idle",
  });

  if (!isAdmin || !trackId || hasVideo) return null;

  const status =
    requestState.songId === trackId
      ? requestState.status
      : requestedVideoSongIds.has(trackId)
        ? "started"
        : "idle";
  const isBusy = status === "loading";
  const isStarted = status === "started";
  const activeAccent = "#22f97e";

  const handlePress = async () => {
    if (isBusy) return;
    if (isStarted) {
      Toast.show("Video generation already started", "info");
      return;
    }

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}

    setRequestState({ songId: trackId, status: "loading" });
    try {
      const res = await triggerVideoDownload({ songId: trackId, ytId });
      requestedVideoSongIds.add(trackId);
      setRequestState({ songId: trackId, status: "started" });
      Toast.show(res?.message || "Video generation started", "success");
    } catch (error) {
      const statusCode = error?.response?.status;
      const data = error?.response?.data;
      const msg = data?.message || "Failed to start video generation";

      if (statusCode === 409 && data?.alreadyInProgress) {
        requestedVideoSongIds.add(trackId);
        setRequestState({ songId: trackId, status: "started" });
        Toast.show(msg, "info");
      } else if (statusCode === 409 && data?.alreadyExists) {
        if (data?.videoUrl) {
          usePlayer.setState((state) => {
            const curId = getTrackId(state.currentTrack);
            const newQueue = state.queue.map((m) =>
              getTrackId(m) === trackId
                ? {
                    ...m,
                    videoUrl: data.videoUrl,
                    cloudVideoUrl: m.cloudVideoUrl || data.videoUrl,
                  }
                : m,
            );
            const newCurrentTrack =
              curId === trackId
                ? {
                    ...state.currentTrack,
                    videoUrl: data.videoUrl,
                    cloudVideoUrl:
                      state.currentTrack.cloudVideoUrl || data.videoUrl,
                  }
                : state.currentTrack;
            return {
              queue: newQueue,
              currentTrack: newCurrentTrack,
            };
          });
        }
        setRequestState({ songId: trackId, status: "idle" });
        Toast.show(msg, "info");
      } else {
        setRequestState({ songId: trackId, status: "idle" });
        Toast.show(msg, "error");
      }
    }
  };

  return (
    <TouchableOpacity
      onPress={handlePress}
      disabled={isBusy}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={
        isStarted ? "Video generation in progress" : "Generate background video"
      }
      accessibilityState={{ busy: isBusy, disabled: isBusy }}
      style={styles.menuItem}
    >
      {isBusy ? (
        <ActivityIndicator
          size="small"
          color={activeAccent}
          style={styles.menuSpinner}
        />
      ) : (
        <Ionicons
          name={isStarted ? "hourglass-outline" : "videocam-outline"}
          size={18}
          color={isStarted ? activeAccent : "white"}
        />
      )}
      <Text
        style={[
          styles.menuText,
          (isBusy || isStarted) && styles.menuTextActive,
        ]}
      >
        {isBusy
          ? "Generating video…"
          : isStarted
            ? "Video generation started"
            : "Generate Video"}
      </Text>
    </TouchableOpacity>
  );
};

const NavBar = () => {
  const insets = useSafeAreaInsets();
  const [showMenu, setShowMenu] = useState(false);
  const [showPlaylist, setShowPlaylist] = useState(false);
  const [queueOpenRequest, setQueueOpenRequest] = useState(0);

  const playlists =
    showMenu && showPlaylist ? filterAddablePlaylists(queryClient) : [];

  const handleClose = () => {
    setShowMenu(false);
    setShowPlaylist(false);
  };

  const handleOpenQueue = () => {
    handleClose();
    setQueueOpenRequest((prev) => prev + 1);
  };

  const navTopPadding = Math.max(insets.top + 4, 8);
  const menuTop = Math.max(insets.top + 48, VIEWPORT_HEIGHT * 0.08);

  return (
    <View style={[styles.navbar, { paddingTop: navTopPadding }]}>
      <View style={styles.left}>
        <RecommendedNextSection openRequest={queueOpenRequest} />
      </View>
      <View style={styles.right}>
        <TouchableOpacity
          onPress={() => router.back()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Minimize player"
        >
          <Entypo name="chevron-down" size={NAVBAR_ICON_SIZE} color="white" />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setShowMenu(true)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Track options"
        >
          <Entypo
            name="dots-three-vertical"
            size={NAVBAR_ICON_SIZE}
            color="white"
          />
        </TouchableOpacity>
      </View>

      <Modal
        visible={showMenu}
        transparent={true}
        animationType="fade"
        onRequestClose={handleClose}
      >
        <Pressable style={styles.modalOverlay} onPress={handleClose}>
          <Pressable
            style={[styles.menu, { top: menuTop }]}
            onPress={(e) => e.stopPropagation()}
          >
            {showPlaylist ? (
              <View style={styles.playlistListWrapper}>
                <View style={styles.playlistHeader}>
                  <TouchableOpacity
                    onPress={() => setShowPlaylist(false)}
                    style={styles.backBtn}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel="Back to options"
                  >
                    <Entypo name="chevron-left" size={18} color="#94a3b8" />
                    <Text style={styles.headerTitle}>Add to Playlist</Text>
                  </TouchableOpacity>
                </View>
                <ScrollView
                  style={styles.scrollContainer}
                  showsVerticalScrollIndicator={true}
                  keyboardShouldPersistTaps="handled"
                  bounces={true}
                >
                  {playlists.length > 0 ? (
                    playlists.map((item, index) => (
                      <MenuItem
                        key={item._id || item.id || `${index}`}
                        label={item.name}
                        onPress={() => {
                          addSongsToPlaylist({
                            id: item._id || item.id,
                            selectedSongs: [usePlayer.getState().currentTrack],
                            reset: handleClose,
                          });
                        }}
                      />
                    ))
                  ) : (
                    <Text style={styles.emptyText}>No playlists found</Text>
                  )}
                </ScrollView>
              </View>
            ) : (
              <>
                <MenuItem
                  label="Up Next & Queue"
                  icon={<Ionicons name="list-outline" size={18} color="white" />}
                  onPress={handleOpenQueue}
                />
                <MenuItem
                  label="Add to Playlist"
                  icon={<Entypo name="plus" size={18} color="white" />}
                  onPress={() => setShowPlaylist(true)}
                />
                <GenerateVideoMenuItem />
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  navbar: {
    width: "100%",
    height: NAVBAR_HEIGHT,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: NAVBAR_PADDING_X,
    paddingBottom: 4,
    
  },
  left: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    marginRight: 12,
  },
  right: {
    flexDirection: "row",
    alignItems: "center",
    gap: NAVBAR_GAP,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.4)",
  },
  menu: {
    backgroundColor: "#000000d2",
    borderColor: "#2a2a32",
    borderWidth: 1,
    minWidth: VIEWPORT_WIDTH * 0.5,
    maxWidth: VIEWPORT_WIDTH * 0.75,
    borderRadius: 18,
    position: "absolute",
    top: VIEWPORT_HEIGHT * 0.08,
    right: NAVBAR_PADDING_X,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 12,
  },
  playlistListWrapper: {
    width: "100%",
  },
  playlistHeader: {
    borderBottomWidth: 1,
    borderBottomColor: "#ffffff15",
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  headerTitle: {
    color: "#94a3b8",
    fontSize: 12,
    fontWeight: "600",
    textTransform: "uppercase",
  },
  scrollContainer: {
    maxHeight: 220,
    width: "100%",
  },
  emptyText: {
    color: "#64748b",
    fontSize: 12,
    textAlign: "center",
    paddingVertical: 15,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: VIEWPORT_WIDTH * 0.02,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  menuText: {
    color: "white",
    fontWeight: "bold",
    fontSize: 14,
  },
  menuTextActive: {
    color: "#22f97e",
  },
  menuSpinner: {
    width: 18,
    height: 18,
  },
});

export default NavBar;
