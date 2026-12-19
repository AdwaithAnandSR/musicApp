import mongoose from "mongoose";
import Music from "../../models/musics.js";

const toggleFavourite = async (req, res) => {
    try {
        const { songId } = req.body || {};

        if (!songId || !mongoose.Types.ObjectId.isValid(songId)) {
            return res.status(400).json({ message: "Valid songId is required" });
        }

        const now = new Date();
        const music = await Music.findOneAndUpdate(
            { _id: songId },
            [
                {
                    $set: {
                        isFav: { $not: [{ $ifNull: ["$isFav", false] }] },
                        favAt: {
                            $cond: [
                                { $not: [{ $ifNull: ["$isFav", false] }] },
                                now,
                                null,
                            ],
                        },
                    },
                },
            ],
            { new: true }
        )
            .select("isFav")
            .lean();

        if (!music) {
            return res.status(404).json({ message: "Song not found" });
        }

        return res.status(200).json({
            message: music.isFav
                ? "Added to Favourites"
                : "Removed from Favourites",
            isFav: music.isFav,
        });
    } catch (error) {
        console.error("❌ toggleFavourite error:", error);
        return res.status(500).json({
            message: "Something went wrong",
        });
    }
};

export default toggleFavourite;
