import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectDB } from "../config/mongodb.config.js";
import musicModel from "../models/musics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const unprocessedFilter = { "metadata.generated_at": { $exists: false } };

try {
  await connectDB();

  const baselineFilter = { "metadata.genre": "Unclassified" };
  const baselineBefore = await musicModel.countDocuments(baselineFilter);
  const result = await musicModel.updateMany(baselineFilter, {
    $unset: { metadata: "" },
  });

  const remainingUnprocessed = await musicModel.countDocuments(unprocessedFilter);
  const baselineAfter = await musicModel.countDocuments(baselineFilter);

  console.log(
    JSON.stringify({
      baselineBefore,
      matched: result.matchedCount,
      modified: result.modifiedCount,
      baselineAfter,
      remainingUnprocessed,
    }),
  );
} finally {
  await mongoose.disconnect();
}