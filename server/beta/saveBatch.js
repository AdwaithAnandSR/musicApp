import dotenv from "dotenv";
import mongoose from "mongoose";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectDB } from "../config/mongodb.config.js";
import musicModel from "../models/musics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const completedPath = path.resolve(__dirname, "completedBatch.json");
const pendingPath = path.resolve(__dirname, "pendingBatch.json");
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const metadataFields = [
  "title", "original_title", "artists", "composers", "lyricists",
  "album_or_movie", "release_year", "decade", "language",
  "region_or_scene", "genre", "sub_genres", "track_type", "vocal_style",
  "instrumentation_tags", "moods", "vibe_descriptors", "lyrical_themes",
  "sentiment_score", "perceived_energy", "perceived_tempo",
  "danceability_estimate", "production_style", "best_time_of_day",
  "activities", "weather_or_atmosphere", "social_context",
  "similar_artists", "similar_tracks", "semantic_summary",
];
const stringArrayFields = [
  "artists", "composers", "lyricists", "sub_genres",
  "instrumentation_tags", "moods", "vibe_descriptors", "lyrical_themes",
  "best_time_of_day", "activities", "weather_or_atmosphere",
  "similar_artists", "similar_tracks",
];
const enums = {
  track_type: ["Original", "Remix", "Lofi", "Acoustic", "Live", "Instrumental", "Mashup"],
  vocal_style: ["Male Solo", "Female Solo", "Duet", "Rap", "Choir", "None"],
  perceived_tempo: ["Slow", "Mid-Tempo", "Upbeat", "Fast"],
  production_style: ["Acoustic", "Hybrid", "Electronic"],
  social_context: ["Solo Listening", "Background", "Group / Party"],
};

function validateMetadata(item) {
  const { metadata } = item;
  const fields = Object.keys(metadata);
  const missing = metadataFields.filter((field) => !fields.includes(field));
  const extra = fields.filter((field) => !metadataFields.includes(field));
  if (missing.length || extra.length) {
    throw new Error(
      `Metadata fields mismatch for ${item._id}: missing=${missing.join(",")} extra=${extra.join(",")}`,
    );
  }
  for (const field of ["title", "decade", "language", "region_or_scene", "genre", "semantic_summary"]) {
    if (typeof metadata[field] !== "string" || !metadata[field].trim()) {
      throw new Error(`Invalid ${field} for ${item._id}`);
    }
  }
  for (const field of ["original_title", "album_or_movie"]) {
    if (metadata[field] !== null && typeof metadata[field] !== "string") {
      throw new Error(`Invalid ${field} for ${item._id}`);
    }
  }
  if (metadata.release_year !== null && !Number.isFinite(metadata.release_year)) {
    throw new Error(`Invalid release_year for ${item._id}`);
  }
  for (const field of stringArrayFields) {
    if (!Array.isArray(metadata[field]) || metadata[field].some((value) => typeof value !== "string")) {
      throw new Error(`Invalid ${field} for ${item._id}`);
    }
  }
  if (metadata.best_time_of_day.some((value) => !["Morning", "Afternoon", "Evening", "Late Night"].includes(value))) {
    throw new Error(`Invalid best_time_of_day for ${item._id}`);
  }
  for (const [field, values] of Object.entries(enums)) {
    if (!values.includes(metadata[field])) {
      throw new Error(`Invalid ${field} for ${item._id}`);
    }
  }
  if (
    !Number.isFinite(metadata.sentiment_score) ||
    metadata.sentiment_score < -1 ||
    metadata.sentiment_score > 1
  ) {
    throw new Error(`Invalid sentiment_score for ${item._id}`);
  }
  for (const field of ["perceived_energy", "danceability_estimate"]) {
    if (!Number.isFinite(metadata[field]) || metadata[field] < 1 || metadata[field] > 10) {
      throw new Error(`Invalid ${field} for ${item._id}`);
    }
  }
}

try {
  await connectDB();

  const items = JSON.parse(await readFile(completedPath, "utf8"));
  if (!Array.isArray(items)) {
    throw new Error("completedBatch.json must contain a JSON array");
  }

  const cleanedLyricsById = new Map();
  const lyricCandidateIds = [];
  for (const item of items) {
    if (!mongoose.isValidObjectId(item?._id)) {
      throw new Error(`Invalid song ObjectId: ${item?._id}`);
    }
    if (
      !item.metadata ||
      typeof item.metadata !== "object" ||
      Array.isArray(item.metadata)
    ) {
      throw new Error(`Invalid metadata for song: ${item._id}`);
    }
    validateMetadata(item);

    const cleanedLyrics = Array.isArray(item.lyricsAsText)
      ? item.lyricsAsText
          .filter((line) => typeof line === "string")
          .map((line) => line.trim())
          .filter(Boolean)
      : [];
    cleanedLyricsById.set(item._id, cleanedLyrics);
    if (item.needsLyrics === true && cleanedLyrics.length > 0) {
      lyricCandidateIds.push(item._id);
    }
  }

  const existingLyrics = lyricCandidateIds.length
    ? await musicModel
        .find({
          _id: { $in: lyricCandidateIds },
          "lyricsAsText.0": { $exists: true },
        })
        .select("_id")
        .lean()
    : [];
  const existingLyricsIds = new Set(
    existingLyrics.map((song) => song._id.toString()),
  );

  const operations = items.map((item) => {
    const updateFields = {
      metadata: { ...item.metadata, generated_at: new Date() },
    };
    const cleanedLyrics = cleanedLyricsById.get(item._id);
    if (
      item.needsLyrics === true &&
      cleanedLyrics.length > 0 &&
      !existingLyricsIds.has(item._id)
    ) {
      updateFields.lyricsAsText = cleanedLyrics;
    }

    return {
      updateOne: {
        filter: {
          _id: item._id,
          "metadata.generated_at": { $exists: false },
        },
        update: { $set: updateFields },
      },
    };
  });

  const result = operations.length
    ? await musicModel.bulkWrite(operations, { ordered: false })
    : { matchedCount: 0, modifiedCount: 0 };
  const remainingUnprocessed = await musicModel.countDocuments({
    "metadata.generated_at": { $exists: false },
  });

  const processedIds = new Set(items.map((item) => item._id));
  const pending = JSON.parse(await readFile(pendingPath, "utf8"));
  const remainingPending = Array.isArray(pending)
    ? pending.filter((song) => !processedIds.has(song._id))
    : [];
  await Promise.all([
    writeFile(pendingPath, `${JSON.stringify(remainingPending, null, 2)}\n`),
    writeFile(completedPath, "[]\n"),
  ]);

  console.log(
    JSON.stringify({
      matched: result.matchedCount,
      modified: result.modifiedCount,
      remainingUnprocessed,
    }),
  );
} finally {
  await mongoose.disconnect();
}
