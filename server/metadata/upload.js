import { readFile } from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";

import { connectDB } from "../config/mongodb.config.js";
import musicModel from "../models/musics.js";

// Usage: node update.js <filename>

const [filename] = process.argv.slice(2);

if (!filename) {
  console.error("Usage: node update.js <filename>");
  process.exit(1);
}

try {
  const filePath = path.resolve(filename);
  const raw = await readFile(filePath, "utf8");
  const items = JSON.parse(raw);

  if (!Array.isArray(items) || items.length === 0) {
    console.error("Input JSON must be a non-empty array.");
    process.exit(1);
  }

  const operations = [];
  const skipped = [];

  for (const item of items) {
    if (!item?._id || !item?.metadata || !mongoose.isValidObjectId(item._id)) {
      skipped.push(item?._id ?? "(missing _id)");
      continue;
    }

    const metadata = {
      ...item.metadata,
      generated_at: item.metadata.generated_at
        ? new Date(item.metadata.generated_at)
        : new Date(),
    };

    operations.push({
      updateOne: {
        filter: { _id: item._id },
        update: { $set: { metadata } },
      },
    });
  }

  if (operations.length === 0) {
    console.error("No valid items found to update.");
    process.exit(1);
  }

  await connectDB();
  console.log("Connected to MongoDB");

  const result = await musicModel.bulkWrite(operations, { ordered: false });

  console.log("\nUpdate completed!");
  console.log(`File: ${filePath}`);
  console.log(`Total in file: ${items.length}`);
  console.log(`Matched: ${result.matchedCount}`);
  console.log(`Modified: ${result.modifiedCount}`);
  if (skipped.length > 0) {
    console.log(`Skipped (${skipped.length}):`, skipped);
  }
} catch (error) {
  console.error("Update failed:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
