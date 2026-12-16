import Music from "../../models/musics.js";
import { escapeRegex } from "../../utils/songSearchHelpers.js";
import { createTtlLruCache } from "../../utils/ttlLruCache.js";

const artistsCache = createTtlLruCache({
    maxEntries: 150,
    ttlMs: 3 * 60 * 1000
});

const getArtists = async (req, res) => {
    try {
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
        const limit = Math.min(
            Math.max(Number.parseInt(req.query.limit, 10) || 50, 1),
            100
        );
        const rawSearch = typeof req.query.search === "string" ? req.query.search.trim() : "";
        const cacheKey = `${page}:${limit}:${rawSearch.toLowerCase()}`;

        const cachedPayload = artistsCache.get(cacheKey);
        if (cachedPayload) {
            res.set("Cache-Control", "private, max-age=60, stale-while-revalidate=300");
            return res.json(cachedPayload);
        }

        const skip = (page - 1) * limit;

        const matchInitial = {
            artist: { $exists: true, $ne: "" }
        };

        const safeSearch = rawSearch ? escapeRegex(rawSearch) : "";
        if (safeSearch) {
            matchInitial.artist = { $regex: safeSearch, $options: "i" };
        }

        const pipeline = [
            // 1. Match only songs that have an artist
            {
                $match: matchInitial
            },
            // 2. Split comma-separated artists
            {
                $project: {
                    artistArray: { $split: ["$artist", ","] },
                    cover: 1
                }
            },
            // 3. Unwind the array
            {
                $unwind: "$artistArray"
            },
            // 4. Trim spaces and create lower case version for case-insensitive grouping
            {
                $project: {
                    originalArtist: { $trim: { input: "$artistArray" } },
                    lowerArtist: { $toLower: { $trim: { input: "$artistArray" } } },
                    cover: 1
                }
            }
        ];

        if (safeSearch) {
            pipeline.push({
                $match: {
                    originalArtist: { $regex: safeSearch, $options: "i" }
                }
            });
        }

        pipeline.push(
            // 5. Group by lowercased artist name, get original casing, first cover, and count songs
            {
                $group: {
                    _id: "$lowerArtist",
                    name: { $first: "$originalArtist" },
                    cover: { $first: "$cover" },
                    songCount: { $sum: 1 }
                }
            },
            // Filter out artists that have only 1 song
            {
                $match: {
                    songCount: { $gt: 5 }
                }
            },
            // 6. Sort by name alphabetically
            {
                $sort: { _id: 1 }
            },
            // 7. Pagination
            {
                $skip: skip
            },
            {
                $limit: limit
            },
            // 8. Project into final format, set isArtistPlaylist flag
            {
                $project: {
                    _id: "$name", // use the actual name as the ID for querying later
                    name: 1,
                    cover: 1,
                    isArtistPlaylist: { $literal: true }
                }
            }
        );

        const artists = await Music.aggregate(pipeline);
        const payload = {
            playlists: artists,
            nextPage: artists.length === limit ? page + 1 : null
        };

        artistsCache.set(cacheKey, payload);
        res.set("Cache-Control", "private, max-age=60, stale-while-revalidate=300");
        return res.json(payload);

    } catch (error) {
        console.error("❌ getArtists error:", error);
        return res.status(500).json({ error: "Internal server error" });
    }
};

export default getArtists;
