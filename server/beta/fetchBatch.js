import dotenv from "dotenv";
import mongoose from "mongoose";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectDB } from "../config/mongodb.config.js";
import musicModel from "../models/musics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parseNonNegativeInt = (value, fallback) => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

// Accepts both positional args (limit, skip, id) and named flags
// (--limit=N, --skip=N, --id=N / --limit N, --skip N, --id N) so existing
// callers that only pass a limit keep working unchanged.
const KNOWN_FLAGS = new Set(["limit", "skip", "id"]);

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
const limit = parsePositiveInt(flags.limit ?? positionals[0], 2);
const skip = parseNonNegativeInt(flags.skip ?? positionals[1], 0);
const id = normalizeId(flags.id ?? positionals[2]);
const pendingFileName = id ? `pendingBatch.${id}.json` : "pendingBatch.json";
const pendingPath = path.resolve(__dirname, pendingFileName);
const unprocessedFilter = { "metadata.generated_at": { $exists: false } };

try {
  await connectDB();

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
    pendingPath,
    `${JSON.stringify(batch, null, 2)}\n`,
  );

  console.log(
    JSON.stringify({
      fetched: batch.length,
      remainingUnprocessed,
      limit,
      skip,
      id,
      pendingFile: pendingFileName,
    }),
  );
} finally {
  await mongoose.disconnect();
}
