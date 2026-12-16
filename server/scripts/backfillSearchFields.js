import "dotenv/config";
import mongoose from "mongoose";

import { connectDB } from "../config/mongodb.config.js";
import musicModel from "../models/musics.js";
import { buildSongSearchFields } from "../utils/songSearchHelpers.js";

const BATCH_SIZE = 200;

export async function backfillSearchFields({ force = false } = {}) {
  await connectDB();

  let lastId = null;
  let scanned = 0;
  let updated = 0;

  try {
    // Cursor pagination keeps memory flat on Atlas M0 / serverless environments.
    while (true) {
      const baseFilter = force
        ? {}
        : {
            $or: [
              { searchNormalizedTitle: { $exists: false } },
              { searchNormalizedTitle: null },
              { searchNormalizedArtists: { $exists: false } },
              { searchNormalizedArtists: null },
            ],
          };

      const query = lastId
        ? {
            $and: [baseFilter, { _id: { $gt: lastId } }],
          }
        : baseFilter;

      const batch = await musicModel
        .find(query)
        .select(
          "_id title artist metadata.title metadata.original_title metadata.artists metadata.composers searchNormalizedTitle searchNormalizedArtists",
        )
        .sort({ _id: 1 })
        .limit(BATCH_SIZE)
        .lean();

      if (batch.length === 0) break;

      lastId = batch[batch.length - 1]._id;
      scanned += batch.length;

      const operations = [];
      for (const doc of batch) {
        const nextFields = buildSongSearchFields(doc);
        if (
          doc.searchNormalizedTitle !== nextFields.searchNormalizedTitle ||
          doc.searchNormalizedArtists !== nextFields.searchNormalizedArtists
        ) {
          operations.push({
            updateOne: {
              filter: { _id: doc._id },
              update: { $set: nextFields },
            },
          });
        }
      }

      if (operations.length > 0) {
        const result = await musicModel.bulkWrite(operations, { ordered: false });
        updated += result.modifiedCount ?? operations.length;
      }

      console.log(
        `[backfillSearchFields] scanned=${scanned} updated=${updated}`,
      );
    }

    console.log(
      `[backfillSearchFields] done. totalScanned=${scanned} totalUpdated=${updated}`,
    );
    return { scanned, updated };
  } finally {
    await mongoose.disconnect();
  }
}

const isDirectRun =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"));

if (isDirectRun) {
  const force = process.argv.includes("--force");
  backfillSearchFields({ force })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[backfillSearchFields] fatal error:", err);
      process.exit(1);
    });
}
