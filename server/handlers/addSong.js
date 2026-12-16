import musicModel from "../models/musics.js";
import { buildSongSearchFields } from "../utils/songSearchHelpers.js";

const addSong = async (req, res) => {
    try {
        const { coverURL, songURL, title, id, artist, duration } = req.body;

        const result = await musicModel.create({
            cover: coverURL || null,
            url: songURL,
            title,
            ytId: id,
            artist,
            duration,
            stableRandom: Math.random(),
            ...buildSongSearchFields({ title, artist }),
        });
        res.json({success: true})
    } catch (error) {
        console.error(error);
        res.json({
            succ: false,
            error: error,
            message: "something went wrong!"
        });
    }
};

export default addSong;
