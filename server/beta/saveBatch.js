import dotenv from "dotenv";
import mongoose from "mongoose";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectDB } from "../config/mongodb.config.js";
import musicModel from "../models/musics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

// Same flag handling as fetchBatch.js: positional id or --id / --id=...
const KNOWN_FLAGS = new Set(["id"]);

const parseArgs = (argv) => {
  const positionals = [];
  const flags = {};

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg.startsWith("--")) {
      const separator = arg.indexOf("=");
      const name = separator === -1 ? arg.slice(2) : arg.slice(2, separator);
      if (!KNOWN_FLAGS.has(name)) continue;

      if (separator !== -1) {
        flags[name] = arg.slice(separator + 1);
        continue;
      }

      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[name] = next;
        index += 1;
      }
      continue;
    }

    positionals.push(arg);
  }

  return { positionals, flags };
};

// Ids become part of a file name, so only allow safe characters.
const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

const normalizeId = (value) => {
  if (value === undefined || value === null || value === "") return null;
  const id = String(value).trim();
  if (!ID_PATTERN.test(id)) {
    console.error(
      `Invalid id "${value}": only letters, digits, "-" and "_" are allowed.`,
    );
    process.exit(1);
  }
  return id;
};

const { positionals, flags } = parseArgs(process.argv.slice(2));
const id = normalizeId(flags.id ?? positionals[0]);
const completedFileName = id ? `completedBatch.${id}.json` : "completedBatch.json";
const pendingFileName = id ? `pendingBatch.${id}.json` : "pendingBatch.json";
const completedPath = path.resolve(__dirname, completedFileName);
const pendingPath = path.resolve(__dirname, pendingFileName);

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

// Missing pending file is not fatal: the DB push already succeeded.
const readJsonFile = async (filePath) => {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

try {
  await connectDB();

  let items;
  try {
    items = JSON.parse(await readFile(completedPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`Completed batch file not found: ${completedFileName}`);
    }
    throw error;
  }
  if (!Array.isArray(items)) {
    throw new Error(`${completedFileName} must contain a JSON array`);
  }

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
  }

  const operations = items.map((item) => {
    const updateFields = {
      metadata: { ...item.metadata, generated_at: new Date() },
    };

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
  const pending = await readJsonFile(pendingPath);
  const remainingPending = Array.isArray(pending)
    ? pending.filter((song) => !processedIds.has(song._id))
    : [];

  if (id) {
    // Per-process files: the completed batch was pushed to the DB, so remove
    // it. The pending file is kept only while it still holds unprocessed songs.
    await rm(completedPath, { force: true });
    if (remainingPending.length === 0) {
      await rm(pendingPath, { force: true });
    } else {
      await writeFile(
        pendingPath,
        `${JSON.stringify(remainingPending, null, 2)}\n`,
      );
    }
  } else {
    await Promise.all([
      writeFile(pendingPath, `${JSON.stringify(remainingPending, null, 2)}\n`),
      writeFile(completedPath, "[]\n"),
    ]);
  }

  console.log(
    JSON.stringify({
      matched: result.matchedCount,
      modified: result.modifiedCount,
      remainingUnprocessed,
      id,
      completedFile: id ? null : completedFileName,
    }),
  );
} finally {
  await mongoose.disconnect();
}
