import mongoose from "mongoose";
import playlistModel from "../../models/playlist.js";
import PlaylistSong from "../../models/playlistSong.js";

const deletePlaylist = async (req, res) => {
    try {
        const { id } = req.body || {};

        if (!id || !mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                message: "INVALID_PLAYLIST_ID",
            });
        }

        const playlist = await playlistModel.findByIdAndDelete(id);

        if (!playlist) {
            return res.status(404).json({
                message: "PLAYLIST_NOT_FOUND",
            });
        }

        await PlaylistSong.deleteMany({ playlistId: id });

        return res.json({
            message: "SUCCESSFULLY_DELETED",
            playlist,
        });
    } catch (error) {
        console.error("deletePlaylist error:", error);
        return res.status(500).json({
            message: "INTERNAL_ERROR",
        });
    }
};

export default deletePlaylist;
