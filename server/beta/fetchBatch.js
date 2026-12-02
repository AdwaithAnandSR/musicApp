import dotenv from "dotenv";
import mongoose from "mongoose";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectDB } from "../config/mongodb.config.js";
import musicModel from "../models/musics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const parsedLimit = Number.parseInt(process.argv[2] ?? "2", 10);
const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 2;
const unprocessedFilter = { "metadata.generated_at": { $exists: false } };

try {
  await connectDB();

  const [songs, remainingUnprocessed] = await Promise.all([
    musicModel
      .find(unprocessedFilter)
      .select("_id title artist lang duration lyricsAsText")
      .limit(limit)
      .lean(),
    musicModel.countDocuments(unprocessedFilter),
  ]);

  const batch = songs.map((song) => ({
    ...song,
    needsLyrics:
      !Array.isArray(song.lyricsAsText) || song.lyricsAsText.length === 0,
  }));

  await writeFile(
    path.resolve(__dirname, "pendingBatch.json"),
    `${JSON.stringify(batch, null, 2)}\n`,
  );

  console.log(
    JSON.stringify({
      fetched: batch.length,
      needsLyricsCount: batch.filter((song) => song.needsLyrics).length,
      remainingUnprocessed,
    }),
  );
} finally {
  await mongoose.disconnect();
}
