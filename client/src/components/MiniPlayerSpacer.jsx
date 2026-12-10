import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getTrackId } from "@services/trackColorsService.js";
import { usePlayer } from "@store/player";

// Isolated leaf spacer: adapts list bottom clearance to mini-player presence without re-rendering lists.
const MiniPlayerSpacer = ({ extraHeight = 0 }) => {
    const insets = useSafeAreaInsets();
    const hasMiniPlayer = usePlayer((state) =>
        Boolean(
            getTrackId(state.currentTrack) &&
                state.currentTrack?.url &&
                !state.isStopped,
        ),
    );

    const safeBottom = Math.max(insets.bottom, 14);
    const height = (hasMiniPlayer ? 176 : 92) + safeBottom + extraHeight;

    return <View style={{ height }} />;
};

export default MiniPlayerSpacer;
