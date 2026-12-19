import playlistModel from "../../models/playlist.js";
import musicModel from "../../models/musics.js";

export const cleanupPlaylists = async (req, res) => {
    try {
        const allSongIds = await musicModel.distinct("_id");

        const result = await playlistModel.updateMany({}, [
            {
                $set: {
                    songs: {
                        $filter: {
                            input: "$songs",
                            as: "id",
                            cond: { $in: ["$$id", allSongIds] },
                        },
                    },
                },
            },
        ]);

        console.log(
            "✅ Playlists cleaned: removed references to deleted/missing songs"
        );

        if (res) {
            return res.json({
                success: true,
                modifiedCount: result?.modifiedCount ?? 0,
            });
        }
        return result;
    } catch (error) {
        console.error("cleanupPlaylists error:", error);
        if (res) {
            return res.status(500).json({
                success: false,
                message: "Failed to clean up playlists",
            });
        }
        throw error;
    }
};
