import { router } from "expo-router";

import { usePlayer } from "@store/player";
import { useStatus } from "@store/appState.store.js";

const handleSwipeEnd = async (e, swipeStartPos) => {
    let diffX = 0;
    let diffY = 0;

    if (
        e &&
        typeof e.dx === "number" &&
        typeof e.dy === "number"
    ) {
        diffX = e.dx;
        diffY = e.dy;
    } else if (
        e?.nativeEvent &&
        swipeStartPos &&
        typeof swipeStartPos.x === "number" &&
        typeof swipeStartPos.y === "number"
    ) {
        const endX = e.nativeEvent.pageX;
        const endY = e.nativeEvent.pageY;
        diffX = endX - swipeStartPos.x;
        diffY = endY - swipeStartPos.y;
    } else {
        return;
    }

    if (diffX > 90) usePlayer.getState().next();
    else if (diffX < -90) usePlayer.getState().prev();
    else if (diffY > 45) usePlayer.getState().clearPlayer();
    else if (Math.abs(diffX) < 10 && Math.abs(diffY) < 10) {
        const status = useStatus.getState();
        if (!status.isFullViewOpen) {
            status.setFullViewOpen(true);
            router.push("secure/TrackControllerFullView");
        }
    }
};

export default handleSwipeEnd;

