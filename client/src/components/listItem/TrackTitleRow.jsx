import HighlightedText from "@components/HighlightedTitle.jsx";
import { usePlayer } from "@store/player.js";

const TrackTitleRow = ({ songId, title, search = "" }) => {
    const isCurrentTrack = usePlayer(
        (state) => state.currentTrackId === songId,
    );

    return (
        <HighlightedText
            title={title}
            search={search}
            isCurrent={isCurrentTrack}
        />
    );
};

export default TrackTitleRow;
