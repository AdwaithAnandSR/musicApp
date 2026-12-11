import mongoose from "mongoose";

import musicModel from "../../models/musics.js";

const MAX_BATCH_SIZE = 500;
const UNPROCESSED_FILTER = { "metadata.generated_at": { $exists: false } };

export const getSongsWithoutMetadata = async (req, res) => {
    try {
        const skip = Number(req.body?.skip ?? 0);
        const limit = Number(req.body?.limit ?? 50);

        if (
            !Number.isSafeInteger(skip) ||
            skip < 0 ||
            !Number.isSafeInteger(limit) ||
            limit <= 0 ||
            limit > MAX_BATCH_SIZE
        ) {
            return res.status(400).json({
                success: false,
                message: `skip must be a non-negative integer and limit must be between 1 and ${MAX_BATCH_SIZE}`
            });
        }

        const [songs, totalRemaining] = await Promise.all([
            musicModel
                .find(UNPROCESSED_FILTER)
                .select("_id title artist lang duration")
                .sort({ _id: 1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            musicModel.countDocuments(UNPROCESSED_FILTER)
        ]);

        return res.json({
            success: true,
            songs,
            exported: songs.length,
            totalRemaining,
            skip,
            limit,
            nextSkip: skip + songs.length
        });
    } catch (error) {
        console.error("Metadata export failed:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch songs without metadata"
        });
    }
};

export const saveSongsMetadata = async (req, res) => {
    try {
        const items = req.body?.items;

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: "items must be a non-empty array"
            });
        }

        if (items.length > MAX_BATCH_SIZE) {
            return res.status(400).json({
                success: false,
                message: `A maximum of ${MAX_BATCH_SIZE} items can be imported at once`
            });
        }

        const operations = [];
        const skipped = [];

        for (const item of items) {
            if (
                !item?._id ||
                !item?.metadata ||
                typeof item.metadata !== "object" ||
                Array.isArray(item.metadata) ||
                !mongoose.isValidObjectId(item._id)
            ) {
                skipped.push(item?._id ?? "(missing _id)");
                continue;
            }

            const generatedAt = item.metadata.generated_at
                ? new Date(item.metadata.generated_at)
                : new Date();

            if (Number.isNaN(generatedAt.getTime())) {
                skipped.push(item._id);
                continue;
            }

            operations.push({
                updateOne: {
                    filter: { _id: item._id },
                    update: {
                        $set: {
                            metadata: {
                                ...item.metadata,
                                generated_at: generatedAt
                            }
                        }
                    }
                }
            });
        }

        if (operations.length === 0) {
            return res.status(400).json({
                success: false,
                message: "No valid items found to update",
                skipped
            });
        }

        const result = await musicModel.bulkWrite(operations, {
            ordered: false
        });

        return res.json({
            success: true,
            total: items.length,
            matched: result.matchedCount,
            modified: result.modifiedCount,
            skipped
        });
    } catch (error) {
        console.error("Metadata import failed:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to save song metadata"
        });
    }
};
