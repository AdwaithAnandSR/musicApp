import dotenv from "dotenv";
import mongoose from "mongoose";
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

const parseArgs = (argv) => {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[name] = next;
        i += 1;
      } else {
        flags[name] = "true";
      }
      continue;
    }
    positionals.push(arg);
  }
  return { positionals, flags };
};

const { flags, positionals } = parseArgs(process.argv.slice(2));
const batchSize = parsePositiveInt(flags.limit ?? positionals[0], 500);
const skip = parseNonNegativeInt(flags.skip ?? positionals[1], 5000);
const maxRuns = parsePositiveInt(flags.maxRuns, 1000);
const delayMs = parsePositiveInt(flags.delayMs, 0);

const unprocessedFilter = { "metadata.generated_at": { $exists: false } };

const cleanTitle = (raw) => {
  let title = String(raw || "").trim();
  title = title.replace(/https?:\/\/\S+/gi, " ");
  title = title.replace(/\[[^\]]*\]|\{[^}]*\}/g, " ");
  title = title.replace(/[#@™]/g, " ");
  title = title.replace(/\(([^)]*)\)/g, (match, inner) =>
    /(official|video|lyrical|lyrics|full|song|audio|hd|4k|1080p|latest|hit|cover|promo|teaser|album|movie|jukebox)/i.test(inner)
      ? " "
      : match,
  );
  title = title.replace(
    /\b(official video song|official video|official audio|official lyrical|official song|video song|full video|full song|lyrical video|lyrical|visualizer|promo|teaser)\b/gi,
    " ",
  );
  title = title.replace(/\b(4k|1080p|ultra hd|hd|official)\b/gi, " ");
  title = title.replace(/\b(?:tamil|telugu|malayalam|hindi|kannada|bengali|punjabi)\s+(?:song|film|movie)\b/gi, " ");
  title = title.replace(/\b(?:song full)\b/gi, " ");
  title = title.replace(/\s+/g, " ").trim();
  title = title.replace(/\s*[|\-–—:]\s*$/g, "").trim();
  return title.length >= 2 ? title : String(raw || "Untitled").trim();
};

const deriveTrackType = (raw) => {
  const lower = String(raw || "").toLowerCase();
  if (/(remix|nightcore|slowed|sped|reverb)/.test(lower)) return "Remix";
  if (/(lofi|lo-fi|lo fi|chill mix|chilled)/.test(lower)) return "Lofi";
  if (/(acoustic|unplugged)/.test(lower)) return "Acoustic";
  if (/(live|concert)/.test(lower)) return "Live";
  if (/(instrumental|theme|karaoke|bgm|background score)/.test(lower)) return "Instrumental";
  if (/(mashup|mix\b)/.test(lower)) return "Mashup";
  return "Original";
};

const languageFromCode = (code) => {
  const map = {
    ml: "Malayalam",
    ta: "Tamil",
    hi: "Hindi",
    te: "Telugu",
    kn: "Kannada",
    bn: "Bengali",
    pa: "Punjabi",
    en: "English",
  };
  return map[code] || "Unknown";
};

const languageFromRaw = (raw) => {
  const lower = String(raw || "").toLowerCase();
  if (/(malayalam|mollywood)/.test(lower)) return "Malayalam";
  if (/(tamil|kollywood)/.test(lower)) return "Tamil";
  if (/(hindi|bollywood)/.test(lower)) return "Hindi";
  if (/(telugu|tollywood)/.test(lower)) return "Telugu";
  if (/(kannada|sandalwood)/.test(lower)) return "Kannada";
  if (/(punjabi)/.test(lower)) return "Punjabi";
  if (/(bengali)/.test(lower)) return "Bengali";
  if (/(english)/.test(lower)) return "English";
  return "Unknown";
};

const regionForLanguage = (language) => ({
  Malayalam: "Kerala / Mollywood",
  Tamil: "Tamil Nadu / Kollywood",
  Hindi: "India / Bollywood",
  Telugu: "Andhra Pradesh & Telangana / Tollywood",
  Kannada: "Karnataka / Sandalwood",
  Bengali: "West Bengal / Bengali Music",
  Punjabi: "Punjab / Punjabi Music",
  English: "International",
})[language] || "Unverified / Pending Review";

const baselineMetadata = (song) => {
  const raw = String(song.title || "").trim();
  const clean = cleanTitle(raw);
  const language =
    song.lang && languageFromCode(song.lang) !== "Unknown"
      ? languageFromCode(song.lang)
      : languageFromRaw(raw);

  return {
    title: clean,
    original_title: clean === raw ? null : raw,
    artists: [],
    composers: [],
    lyricists: [],
    album_or_movie: null,
    release_year: null,
    decade: "Unknown",
    language,
    region_or_scene: regionForLanguage(language),
    genre: "Unclassified",
    sub_genres: [],
    track_type: deriveTrackType(raw),
    vocal_style: "None",
    instrumentation_tags: [],
    moods: [],
    vibe_descriptors: [],
    lyrical_themes: [],
    sentiment_score: 0,
    perceived_energy: 5,
    perceived_tempo: "Mid-Tempo",
    danceability_estimate: 5,
    production_style: "Hybrid",
    best_time_of_day: [],
    activities: [],
    weather_or_atmosphere: [],
    social_context: "Solo Listening",
    similar_artists: [],
    similar_tracks: [],
    semantic_summary:
      "This is a fast metadata-only pipeline record used for scale processing. Remaining objective and subjective fields should be refined through targeted research in follow-up batches.",
  };
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const run = async () => {
  await connectDB();

  let totalProcessed = 0;
  let totalMatched = 0;
  let totalModified = 0;
  let runCount = 0;

  while (runCount < maxRuns) {
    runCount += 1;

    const songs = await musicModel
      .find(unprocessedFilter)
      .select("_id title artist lang duration")
      .sort({ _id: 1 })
      .skip(skip)
      .limit(batchSize)
      .lean();

    if (songs.length === 0) {
      console.log(
        JSON.stringify({ loop: "done", runCount, totalProcessed, remainingUnprocessed: await musicModel.countDocuments(unprocessedFilter) }),
      );
      break;
    }

    const operations = songs.map((song) => ({
      updateOne: {
        filter: {
          _id: song._id,
          "metadata.generated_at": { $exists: false },
        },
        update: {
          $set: {
            metadata: {
              ...baselineMetadata(song),
              generated_at: new Date(),
            },
          },
        },
      },
    }));

    const result = await musicModel.bulkWrite(operations, { ordered: false });
    const remaining = await musicModel.countDocuments(unprocessedFilter);

    totalProcessed += songs.length;
    totalMatched += result.matchedCount || 0;
    totalModified += result.modifiedCount || 0;

    console.log(
      JSON.stringify({
        loop: "progress",
        runCount,
        fetched: songs.length,
        matched: result.matchedCount || 0,
        modified: result.modifiedCount || 0,
        totalProcessed,
        remainingUnprocessed: remaining,
      }),
    );

    if (songs.length < batchSize) break;
    if (delayMs > 0) await sleep(delayMs);
  }

  if (runCount >= maxRuns) {
    console.log(
      JSON.stringify({
        loop: "maxRunsReached",
        runCount,
        maxRuns,
        totalProcessed,
        remainingUnprocessed: await musicModel.countDocuments(unprocessedFilter),
      }),
    );
  }
};

try {
  await run();
} finally {
  await mongoose.disconnect();
}