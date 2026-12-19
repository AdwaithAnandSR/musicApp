import { useState, useEffect, useRef } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import {
  GestureDetector,
  usePanGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  withSpring,
  useAnimatedStyle,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import Feather from "@react-native-vector-icons/feather/static";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons/static";
import MaterialIcons from "@react-native-vector-icons/material-icons/static";
import Entypo from "@react-native-vector-icons/entypo/static";
import * as Haptics from "expo-haptics";

import { usePlayer } from "@store/player";
import { formatRemainingTimer, getNextTimerTickMs } from "@utils/timeUtils.js";
import SleepTimerPopup from "./SleepTimerPopup.jsx";
import handleToggleFavourite from "../../controllers/playlists/handleToggleFavourite.js";
import { updateCurrentTrackFavourite } from "../../player/favouriteState.js";
import {
  FOOTER_BUTTON_SIZE,
  FOOTER_GAP,
  FOOTER_HEART_ICON_SIZE,
  FOOTER_ICON_SIZE,
  FOOTER_MARGIN_TOP,
  FOOTER_PADDING_X,
} from "./fullViewLayout.js";

const LONG_PRESS_DURATION = 250; // ms

const RepeatButton = () => {
  const repeatMode = usePlayer((state) => state.repeatMode);

  const handlePress = () => {
    const nextMode =
      repeatMode === "queue" ? "one" : repeatMode === "one" ? "off" : "queue";
    usePlayer.getState().updateRepeatMode(nextMode);
  };

  return (
    <TouchableOpacity
      style={styles.repeatBtnContainer}
      onPress={handlePress}
      activeOpacity={0.7}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={
        repeatMode === "one"
          ? "Repeat one track"
          : repeatMode === "off"
            ? "Repeat off"
            : "Repeat queue"
      }
    >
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
    </TouchableOpacity>
  );
};

const TimerCountdownBadge = () => {
  const timer = usePlayer((state) => state.timer);
  const [tickState, setTickState] = useState(() => ({
    timer,
    text: formatRemainingTimer(timer),
  }));

  useEffect(() => {
    if (!timer) return;

    let timeoutId = null;
    const scheduleNext = () => {
      const now = Date.now();
      const nextMs = getNextTimerTickMs(timer, now);
      if (nextMs != null) {
        timeoutId = setTimeout(() => {
          setTickState({ timer, text: formatRemainingTimer(timer) });
          scheduleNext();
        }, nextMs);
      }
    };

    scheduleNext();
    return () => {
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [timer]);

  const timeLeftStr = !timer
    ? ""
    : tickState.timer === timer
      ? tickState.text
      : formatRemainingTimer(timer);
  const isTimerActive = Boolean(timeLeftStr);

  return (
    <>
      <Feather
        name="clock"
        size={FOOTER_ICON_SIZE}
        color={isTimerActive ? "#22c55e" : "white"}
      />
      {isTimerActive && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{timeLeftStr}</Text>
        </View>
      )}
    </>
  );
};

const TimerButton = () => {
  const [popupVisible, setPopupVisible] = useState(false);
  const popupVisibleRef = useRef(false);
  const [anchorLayout, setAnchorLayout] = useState(null);
  const anchorLayoutRef = useRef(null);
  const timerRef = useRef(null);
  const highlightIndexRef = useRef(-1);
  const lastHapticIdx = useRef(-1);

  const highlightIndex = useSharedValue(-1);

  const measureButton = () => {
    if (timerRef.current) {
      timerRef.current.measureInWindow((x, y, width, height) => {
        const layout = { pageX: x, pageY: y, width, height };
        anchorLayoutRef.current = layout;
        setAnchorLayout(layout);
      });
    }
  };

  const openPopup = () => {
    popupVisibleRef.current = true;
    if (timerRef.current) {
      timerRef.current.measureInWindow((x, y, width, height) => {
        const layout = { pageX: x, pageY: y, width, height };
        anchorLayoutRef.current = layout;
        setAnchorLayout(layout);
        setPopupVisible(true);
      });
    } else {
      setPopupVisible(true);
    }
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    } catch {}
  };

  const closePopup = () => {
    popupVisibleRef.current = false;
    setPopupVisible(false);
    highlightIndex.value = -1;
    lastHapticIdx.current = -1;
  };

  const togglePopup = () => {
    if (popupVisibleRef.current) {
      closePopup();
    } else {
      openPopup();
    }
  };

  const updateHighlightFromPageY = (pageY) => {
    const idx = SleepTimerPopup.getIndexFromPageY(
      pageY,
      anchorLayoutRef.current,
    );
    if (idx !== lastHapticIdx.current && idx >= 0) {
      lastHapticIdx.current = idx;
    }

    highlightIndex.value = idx;
    highlightIndexRef.current = idx;
  };

  const handleRelease = () => {
    const idx = highlightIndexRef.current;
    if (idx >= 0) {
      SleepTimerPopup.handleSelection(idx);
    }
    highlightIndex.value = -1;
    highlightIndexRef.current = -1;
    lastHapticIdx.current = -1;
    popupVisibleRef.current = false;
    setPopupVisible(false);
  };

  const timerTapGesture = useTapGesture({
    onDeactivate: (event) => {
      "worklet";
      if (!event.canceled) {
        scheduleOnRN(togglePopup);
      }
    },
  });

  const timerGesture = usePanGesture({
    activateAfterLongPress: LONG_PRESS_DURATION,
    onActivate: () => {
      "worklet";
      scheduleOnRN(openPopup);
    },
    onUpdate: (event) => {
      "worklet";
      scheduleOnRN(updateHighlightFromPageY, event.absoluteY);
    },
    onDeactivate: () => {
      "worklet";
      scheduleOnRN(handleRelease);
    },
  });

  const composedGesture = useSimultaneousGestures(
    timerGesture,
    timerTapGesture,
  );

  return (
    <>
      <GestureDetector gesture={composedGesture}>
        <Animated.View
          ref={timerRef}
          style={styles.timerBtnContainer}
          onLayout={measureButton}
          collapsable={false}
          accessibilityRole="button"
          accessibilityLabel="Sleep timer"
        >
          <TimerCountdownBadge />
        </Animated.View>
      </GestureDetector>

      <SleepTimerPopup
        visible={popupVisible}
        anchorLayout={anchorLayout}
        highlightIndex={highlightIndex}
        onClose={closePopup}
      />
    </>
  );
};

const FavoriteButton = () => {
  const isFav = usePlayer((state) => Boolean(state.currentTrack?.isFav));
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => {
    return {
      transform: [{ scale: scale.get() }],
    };
  });

  const handlePress = async () => {
    const track = usePlayer.getState().currentTrack;
    if (!track) return;

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}

    scale.set(
      withSpring(1.3, { damping: 10, stiffness: 300 }, () => {
        scale.set(withSpring(1));
      }),
    );

    const previousFav = Boolean(track.isFav);
    const trackId = track._id || track.id;
    updateCurrentTrackFavourite(usePlayer.setState, trackId, !previousFav);

    const newFavState = await handleToggleFavourite(trackId);
    if (newFavState === null) {
      updateCurrentTrackFavourite(usePlayer.setState, trackId, previousFav);
    }
  };

  return (
    <TouchableOpacity
      style={styles.iconBtnContainer}
      onPress={handlePress}
      activeOpacity={0.7}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={isFav ? "Remove from favorites" : "Add to favorites"}
      accessibilityState={{ selected: isFav }}
    >
      <Animated.View style={animatedStyle}>
        <Entypo
          name={isFav ? "heart" : "heart-outlined"}
          size={FOOTER_HEART_ICON_SIZE}
          color={isFav ? "#ef4444" : "white"}
        />
      </Animated.View>
    </TouchableOpacity>
  );
};

const Footer = ({ lightColor = null }) => {
  return (
    <View style={styles.container}>
      <RepeatButton />
      <FavoriteButton />
      <TimerButton />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: "100%",
    justifyContent: "space-around",
    alignItems: "center",
    flexDirection: "row",
    paddingHorizontal: FOOTER_PADDING_X - 18,
    paddingTop: 6,
    paddingBottom: 2,
    gap: FOOTER_GAP - 16,
  },

  repeatBtnContainer: {
    width: FOOTER_BUTTON_SIZE,
    height: FOOTER_BUTTON_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  timerBtnContainer: {
    width: FOOTER_BUTTON_SIZE,
    height: FOOTER_BUTTON_SIZE,
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnContainer: {
    width: FOOTER_BUTTON_SIZE,
    height: FOOTER_BUTTON_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: -8,
    right: -12,
    backgroundColor: "#22c55e",
    borderRadius: 8,
    paddingHorizontal: 4,
    paddingVertical: 1,
    minWidth: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    color: "#000000",
    fontSize: 9,
    fontWeight: "bold",
  },
});

export default Footer;
