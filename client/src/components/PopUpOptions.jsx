import { useState } from "react";

import DestinationPickerModal from "@components/playlists/DestinationPickerModal.jsx";
import PopUpOptionsSheet from "@components/popup/PopUpOptionsSheet.jsx";
import {
    downloadSongsToTarget,
    resolveLocalPlaylistTarget,
} from "@controllers/downloads/downloadActions.js";
import { useAppStatus } from "../store/appState.store.js";

const SongDestinationPicker = ({ onClose, onSelect }) => {
    const playlistName = useAppStatus(
        (state) => state.currentSelectedPlaylist?.name || "My Downloads",
    );

    return (
        <DestinationPickerModal
            visible
            onClose={onClose}
            onSelect={onSelect}
            defaultName={playlistName}
        />
    );
};

const PopUpOptions = () => {
    const options = useAppStatus((state) => state.popUpOption);
    const [destModalSong, setDestModalSong] = useState(null);

    const visible =
        options.y !== -1 && Boolean(options.songId) && Boolean(options.playId);

    const handleDownloadSingleSubmit = async (
        playlistName,
        concurrency,
        downloadVideo = false,
    ) => {
        const targetSong = destModalSong;
        setDestModalSong(null);
        const currentSelectedPlaylist =
            useAppStatus.getState().currentSelectedPlaylist;
        const playlistTarget = resolveLocalPlaylistTarget({
            playlistName,
            currentSelectedPlaylist,
        });

        await downloadSongsToTarget({
            playlistTarget,
            songs: [targetSong],
            concurrency: 1,
            downloadVideo,
        });
    };

    if (!visible && !destModalSong) {
        return null;
    }

    return (
        <>
            {visible && (
                <PopUpOptionsSheet
                    options={options}
                    onOpenDownloadPicker={setDestModalSong}
                />
            )}

            {Boolean(destModalSong) && (
                <SongDestinationPicker
                    onClose={() => setDestModalSong(null)}
                    onSelect={handleDownloadSingleSubmit}
                />
            )}
        </>
    );
};

export default PopUpOptions;
