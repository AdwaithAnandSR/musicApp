// Fetch a slice of unprocessed songs (no metadata.generated_at) and save to pending.<id>.json
// Usage: node beta/mia/fetchBatch.js <skip> <limit> [id=mia]
import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";
import { connectDB } from "../../config/mongodb.config.js";
import musicModel from "../../models/musics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const [skipArg, limitArg, idArg] = process.argv.slice(2);
const skip = Number(skipArg);
const limit = Number(limitArg);
const id = idArg || "mia";

if (!Number.isSafeInteger(skip) || skip < 0 || !Number.isSafeInteger(limit) || limit <= 0 || limit > 500) {
  console.error("Usage: node beta/mia/fetchBatch.js <skip> <limit<=500> [id]");
  process.exit(1);
}

const UNPROCESSED_FILTER = { "metadata.generated_at": { $exists: false } };

try {
  await connectDB();
  const [songs, remainingUnprocessed] = await Promise.all([
    musicModel
      .find(UNPROCESSED_FILTER)
      .select("_id title artist lang duration")
      .sort({ _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    musicModel.countDocuments(UNPROCESSED_FILTER),
  ]);

  const file = path.resolve(__dirname, `pending.${id}.json`);
  await writeFile(file, JSON.stringify(songs, null, 2) + "\n");

  console.log(JSON.stringify({
    id,
    skip,
    limit,
    exported: songs.length,
    remainingUnprocessed,
    nextSkip: skip + songs.length,
    file,
  }));
} catch (error) {
  console.error("Fetch failed:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
