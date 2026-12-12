import { useEffect, useState } from "react";
import { View, StyleSheet, Dimensions } from "react-native";
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import FullViewCardPreview from "@components/fullView/CardPreview.jsx";
import { CARD_BORDER_RADIUS } from "@components/fullView/fullViewLayout.js";
import {
  getCachedTrackColors,
  getTrackId,
} from "@services/trackColorsService.js";
import { usePlayer } from "@store/player";
import { getAdjacentTracks } from "@utils/playlistUtils.js";

const { height: vh, width: vw } = Dimensions.get("window");

const SwipeUnderlayCard = ({
  cardAngle,
  isCommittingSwipe,
  isDraggingHorizontalSV,
  registerPreviewHandlers,
}) => {
  const [swipeDir, setSwipeDir] = useState("next");
  const [committedPreview, setCommittedPreview] = useState(null);

  const repeatMode = usePlayer((state) => state.repeatMode);
  const nextTrack = usePlayer((state) => getAdjacentTracks(state).nextTrack);
  const prevTrack = usePlayer((state) => getAdjacentTracks(state).prevTrack);
  const hasNextPage = usePlayer((state) =>
    Boolean(
      state.currentPlaylistId &&
      state.playlistControllers[state.currentPlaylistId]?.getHasNextPage?.(),
    ),
  );

  const canGoNext = Boolean(nextTrack) || (repeatMode !== "one" && hasNextPage);
  const canGoPrev = Boolean(prevTrack);

  const nextTrackId = getTrackId(nextTrack);
  const prevTrackId = getTrackId(prevTrack);
  const sameAdjacentTrack = Boolean(
    nextTrack && prevTrack && nextTrackId === prevTrackId,
  );

  const sameAdjacentTrackSV = useSharedValue(sameAdjacentTrack);
  const activeDirSV = useSharedValue("next");

  useEffect(() => {
    sameAdjacentTrackSV.set(sameAdjacentTrack);
  }, [sameAdjacentTrack, sameAdjacentTrackSV]);

  useAnimatedReaction(
    () => cardAngle.get(),
    (angle) => {
      if (!isDraggingHorizontalSV.get() || isCommittingSwipe.get()) return;
      if (Math.abs(angle) <= 2) return;
      if (sameAdjacentTrackSV.get()) return;
      const dir = angle < 0 ? "next" : "prev";
      if (dir !== activeDirSV.get()) {
        activeDirSV.set(dir);
        scheduleOnRN(setSwipeDir, dir);
      }
    },
  );

  useEffect(() => {
    const capture = (dir) => {
      const { nextTrack: latestNext, prevTrack: latestPrev } =
        getAdjacentTracks(usePlayer.getState());
      const targetTrack = dir === "next" ? latestNext : latestPrev;
      setCommittedPreview({
        track: targetTrack,
        colors: getCachedTrackColors(targetTrack),
      });
    };

    const clear = () => {
      setCommittedPreview(null);
      setSwipeDir("next");
      activeDirSV.set("next");
    };

    registerPreviewHandlers?.(capture, clear);

    return () => {
      registerPreviewHandlers?.(null, null);
    };
  }, [registerPreviewHandlers, activeDirSV]);

  const underlayAnimatedStyle = useAnimatedStyle(() => {
    "worklet";
    const angle = cardAngle.get();
    const committing = isCommittingSwipe.get();
    const showUnderlay = Math.abs(angle) > 0.01 || committing;
    const expectedSign = activeDirSV.get() === "next" ? -1 : 1;
    const isOppositeBounce =
      !isDraggingHorizontalSV.get() && !committing && angle * expectedSign < 0;
    return {
      opacity: showUnderlay && !isOppositeBounce ? 1 : 0,
    };
  });

  let previewTrack = null;
  let showPreview = false;
  if (committedPreview) {
    previewTrack = committedPreview.track;
    showPreview = true;
  } else if (sameAdjacentTrack) {
    previewTrack = nextTrack;
    showPreview = true;
  } else if (swipeDir === "next" && canGoNext) {
    previewTrack = nextTrack;
    showPreview = true;
  } else if (swipeDir === "prev" && canGoPrev) {
    previewTrack = prevTrack;
    showPreview = true;
  }

  const previewColors = committedPreview
    ? committedPreview.colors
    : previewTrack
      ? getCachedTrackColors(previewTrack)
      : null;

  return (
    <Animated.View
      pointerEvents="none"
      collapsable={false}
      style={[styles.underlayContainer, underlayAnimatedStyle]}
    >
      <View collapsable={false} style={styles.swipeBacking} />
      {
        showPreview &&
        
        <FullViewCardPreview
          track={previewTrack}
          colors={previewColors}
          repeatMode={repeatMode}
          cardAngle={cardAngle}
        />
      }
      
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  underlayContainer: {
    position: "absolute",
    top:0,
    left: 0,
    zIndex: 0,
    borderRadius: CARD_BORDER_RADIUS,
    overflow: "hidden",
    width: "100%",
    height: vh,
  },
  swipeBacking: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#000000",
    borderRadius: CARD_BORDER_RADIUS,
  },
});

export default SwipeUnderlayCard;
