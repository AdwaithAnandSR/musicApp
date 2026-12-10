
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { connectDB } from "../config/mongodb.config.js";
import musicModel from "../models/musics.js";

// Arguments: node export.js <skip> <limit> <filename>

const [skipArg, limitArg, filenameArg] = process.argv.slice(2);

const skip = Number(skipArg);
const limit = Number(limitArg);
const filename = filenameArg;

if (
  !Number.isSafeInteger(skip) ||
  skip < 0 ||
  !Number.isSafeInteger(limit) ||
  limit <= 0 ||
  !filename
) {
  console.error(
    "Usage: node export.js <skip> <limit> <filename>"
  );
  process.exit(1);
}

const unprocessedFilter = { "metadata.generated_at": { $exists: false } };

try {
  await connectDB();

  console.log("Connected to MongoDB");

  const [songs, remainingUnprocessed] = await Promise.all([
    musicModel
      .find(unprocessedFilter)
      .select("_id title artist lang duration")
      .sort({ _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),

    musicModel.countDocuments(unprocessedFilter),
  ]);

  const batch = songs.map((song) => ({ ...song }));

  await writeFile(
    path.resolve(filename),
    `${JSON.stringify(batch, null, 2)}\n`
  );

  console.log("\nExport completed!");
  console.log(`Skip: ${skip}`);
  console.log(`Limit: ${limit}`);
  console.log(`Exported: ${songs.length}`);
  console.log(`Total matching: ${remainingUnprocessed}`);
  console.log(`Next skip: ${skip + songs.length}`);
  console.log(`File: ${path.resolve(filename)}`);

} catch (error) {
  console.error("Export failed:", error);
  process.exitCode = 1;
}
