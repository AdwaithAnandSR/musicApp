import { useEffect, useState } from "react";
import { View, StyleSheet } from "react-native";
import Animated, {
    useAnimatedReaction,
    useAnimatedStyle,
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

const SwipeUnderlayCard = ({
    cardAngle,
    isCommittingSwipe,
    registerPreviewHandlers,
}) => {
    const [isSwiping, setIsSwiping] = useState(false);
    const [swipeDir, setSwipeDir] = useState("next");
    const [committedPreview, setCommittedPreview] = useState(null);

    const repeatMode = usePlayer((state) => state.repeatMode);
    const nextTrack = usePlayer((state) => getAdjacentTracks(state).nextTrack);
    const prevTrack = usePlayer((state) => getAdjacentTracks(state).prevTrack);
    const hasNextPage = usePlayer((state) =>
        Boolean(
            state.currentPlaylistId &&
                state.playlistControllers[
                    state.currentPlaylistId
                ]?.getHasNextPage?.(),
        ),
    );

    const canGoNext = Boolean(nextTrack) || (repeatMode !== "one" && hasNextPage);
    const canGoPrev = Boolean(prevTrack);

    useAnimatedReaction(
        () => ({
            angle: cardAngle.get(),
            committing: isCommittingSwipe.get(),
        }),
        (curr, prev) => {
            const active = Math.abs(curr.angle) > 0.01 || curr.committing;
            const wasActive = prev
                ? Math.abs(prev.angle) > 0.01 || prev.committing
                : false;

            if (active !== wasActive) {
                scheduleOnRN(setIsSwiping, active);
                if (!active) {
                    scheduleOnRN(setCommittedPreview, null);
                }
            }

            if (Math.abs(curr.angle) > 0.01) {
                const dir = curr.angle < 0 ? "next" : "prev";
                const prevDir =
                    prev && Math.abs(prev.angle) > 0.01
                        ? prev.angle < 0
                            ? "next"
                            : "prev"
                        : null;
                if (dir !== prevDir) {
                    scheduleOnRN(setSwipeDir, dir);
                }
            }
        },
    );

    useEffect(() => {
        const capture = (dir) => {
            const { nextTrack: latestNext, prevTrack: latestPrev } =
                getAdjacentTracks(usePlayer.getState());
            const targetTrack = dir === "next" ? latestNext : latestPrev;
            const targetId = getTrackId(targetTrack) || null;
            setCommittedPreview({
                key: targetId || "committed",
                track: targetTrack,
                colors: getCachedTrackColors(targetTrack),
            });
        };

        const clear = () => {
            setCommittedPreview(null);
            setIsSwiping(false);
        };

        registerPreviewHandlers?.(capture, clear);

        return () => {
            registerPreviewHandlers?.(null, null);
        };
    }, [registerPreviewHandlers]);

    const underlayAnimatedStyle = useAnimatedStyle(() => {
        "worklet";
        const showUnderlay =
            Math.abs(cardAngle.get()) > 0.01 || isCommittingSwipe.get();
        return {
            opacity: showUnderlay ? 1 : 0,
        };
    });

    if (!isSwiping && !committedPreview) {
        return null;
    }

    const nextTrackId = getTrackId(nextTrack);
    const prevTrackId = getTrackId(prevTrack);
    const sameAdjacentTrack = Boolean(
        nextTrack && prevTrack && nextTrackId === prevTrackId,
    );

    let activePreview = null;
    if (committedPreview) {
        activePreview = committedPreview;
    } else if (sameAdjacentTrack) {
        activePreview = {
            key: nextTrackId || "both",
            track: nextTrack,
            colors: getCachedTrackColors(nextTrack),
        };
    } else if (swipeDir === "next" && canGoNext) {
        activePreview = {
            key: nextTrackId || "next",
            track: nextTrack,
            colors: getCachedTrackColors(nextTrack),
        };
    } else if (swipeDir === "prev" && canGoPrev) {
        activePreview = {
            key: prevTrackId || "prev",
            track: prevTrack,
            colors: getCachedTrackColors(prevTrack),
        };
    }

    return (
        <Animated.View
            pointerEvents="none"
            collapsable={false}
            style={[styles.underlayContainer, underlayAnimatedStyle]}
        >
            <View collapsable={false} style={styles.swipeBacking} />
            {activePreview && (
                <FullViewCardPreview
                    key={activePreview.key}
                    track={activePreview.track}
                    colors={activePreview.colors}
                    repeatMode={repeatMode}
                    cardAngle={cardAngle}
                />
            )}
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    underlayContainer: {
        position: "absolute",
        zIndex: 0,
        borderRadius: CARD_BORDER_RADIUS,
        overflow: "hidden",
    },
    swipeBacking: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: "#000000",
        borderRadius: CARD_BORDER_RADIUS,
    },
});

export default SwipeUnderlayCard;
