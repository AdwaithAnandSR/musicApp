import musicModel from "../models/musics.js";
import {
  LANGUAGE_DEFS,
  LIGHTWEIGHT_SONG_PROJECT,
  SONG_WORKING_EXCLUDE_PROJECTION,
  arrayMatchCountExpr,
  buildEntityRegexPattern,
  buildSearchSkeleton,
  dedupeAndRankSearchSongs,
  escapeRegex,
  isNumberInRangeExpr,
  safeArrayExpr,
  safeRegexMatchExpr,
  slugify,
  toTitleCase,
} from "../utils/songSearchHelpers.js";
import { createTtlLruCache } from "../utils/ttlLruCache.js";

const FILLER_WORDS = new Set([
  "song",
  "songs",
  "music",
  "track",
  "tracks",
  "hit",
  "hits",
  "playlist",
  "playlists",
  "tune",
  "tunes",
  "collection",
  "collections",
  "number",
  "numbers",
  "some",
  "any",
]);

const CONNECTOR_WORDS = new Set([
  "for",
  "to",
  "while",
  "during",
  "when",
  "in",
  "on",
  "at",
  "of",
  "with",
  "and",
  "or",
  "the",
  "an",
  "by",
  "from",
  "vibe",
  "vibes",
  "mood",
  "moods",
  "some",
  "any",
  "good",
  "best",
  "top",
  "nice",
  "latest",
  "new",
  "my",
  "me",
  "listen",
  "listening",
]);

const CLASSIC_DECADES = [
  "1950s",
  "1960s",
  "1970s",
  "1980s",
  "1990s",
  "2000s",
];
const CLASSIC_TAGS = [
  "classic",
  "classics",
  "evergreen",
  "old",
  "retro",
  "vintage",
  "nostalgic",
  "timeless",
  "golden",
];

const LANGUAGE_TOKEN_MAP = new Map();
for (const def of LANGUAGE_DEFS) {
  for (const alias of def.aliases) {
    LANGUAGE_TOKEN_MAP.set(alias.toLowerCase(), def);
  }
}

const INTENT_DEFINITIONS = {
  driving: {
    triggers: [
      "driving",
      "drive",
      "roadtrip",
      "road trip",
      "long drive",
      "commute",
      "highway",
      "car",
      "cruise",
      "cruising",
      "travel",
      "journey",
    ],
    activities: [
      "driving",
      "road trip",
      "roadtrip",
      "long drive",
      "commute",
      "cruising",
      "travel",
      "car ride",
    ],
    moods: [
      "upbeat",
      "energetic",
      "feel-good",
      "breezy",
      "carefree",
      "adventurous",
      "chill",
    ],
    tempos: ["Upbeat", "Mid-Tempo", "Fast"],
  },
  sleeping: {
    triggers: [
      "sleeping",
      "sleep",
      "bedtime",
      "lullaby",
      "nap",
      "insomnia",
      "slumber",
    ],
    activities: [
      "sleeping",
      "sleep",
      "bedtime",
      "resting",
      "relaxation",
      "unwinding",
      "meditation",
    ],
    moods: [
      "calm",
      "sleep",
      "bedtime",
      "peaceful",
      "soothing",
      "serene",
      "gentle",
      "dreamy",
      "mellow",
      "soft",
      "tranquil",
      "quiet",
      "relaxing",
      "ambient",
    ],
    timeOfDay: ["Late Night", "Evening"],
    tempos: ["Slow"],
    energyMax: 4,
  },
  night: {
    triggers: ["night", "late night", "midnight", "nocturnal", "nighttime"],
    activities: [
      "sleeping",
      "bedtime",
      "late night drive",
      "unwinding",
      "relaxing",
      "night",
      "studying",
    ],
    moods: [
      "calm",
      "dreamy",
      "mellow",
      "moody",
      "nocturnal",
      "chill",
      "soothing",
      "atmospheric",
      "intimate",
      "bedtime",
      "peaceful",
    ],
    timeOfDay: ["Late Night", "Evening"],
    atmosphere: ["night", "late night", "moonlight", "starry"],
  },
  morning: {
    triggers: ["morning", "sunrise", "dawn", "wake up", "breakfast"],
    timeOfDay: ["Morning"],
    activities: [
      "morning",
      "morning walk",
      "waking up",
      "coffee",
      "jogging",
      "yoga",
      "commute",
      "meditation",
    ],
    moods: [
      "uplifting",
      "fresh",
      "cheerful",
      "hopeful",
      "peaceful",
      "bright",
      "sunny",
      "positive",
      "refreshing",
      "serene",
      "energizing",
    ],
    atmosphere: ["morning", "sunrise", "dawn", "sunlight"],
  },
  evening: {
    triggers: ["evening", "sunset", "dusk", "twilight"],
    timeOfDay: ["Evening"],
    moods: [
      "mellow",
      "warm",
      "nostalgic",
      "romantic",
      "chill",
      "relaxed",
      "peaceful",
    ],
    atmosphere: ["evening", "sunset", "dusk", "golden hour"],
  },
  afternoon: {
    triggers: ["afternoon", "noon", "daytime"],
    timeOfDay: ["Afternoon"],
    moods: ["breezy", "chill", "bright", "feel-good", "warm"],
  },
  romantic: {
    triggers: [
      "romantic",
      "romance",
      "love",
      "premam",
      "pranayam",
      "sneham",
      "kadhal",
      "ishq",
      "pyaar",
      "mohabbat",
      "crush",
      "intimate",
      "valentine",
      "date night",
    ],
    titleKeywords: [
      "romantic",
      "romance",
      "love",
      "premam",
      "pranayam",
      "sneham",
      "kadhal",
      "ishq",
      "pyaar",
      "mohabbat",
      "valentine",
    ],
    moods: [
      "romantic",
      "love",
      "affectionate",
      "passionate",
      "intimate",
      "tender",
      "sweet",
      "sensual",
      "heartfelt",
      "dreamy",
      "adoration",
    ],
    activities: ["date night", "romantic dinner", "slow dancing", "cuddling"],
  },
  sad: {
    triggers: [
      "sad",
      "heartbreak",
      "breakup",
      "cry",
      "crying",
      "lonely",
      "melancholy",
      "melancholic",
      "emotional",
      "sorrow",
      "grief",
      "pain",
    ],
    moods: [
      "sad",
      "melancholic",
      "melancholy",
      "heartbreak",
      "emotional",
      "lonely",
      "longing",
      "sorrowful",
      "bittersweet",
      "poignant",
      "nostalgic",
      "pain",
      "loss",
    ],
    sentimentMax: 0.05,
  },
  happy: {
    triggers: [
      "happy",
      "joy",
      "joyful",
      "cheerful",
      "feel good",
      "feel-good",
      "uplifting",
      "positive",
      "bright",
      "sunny",
      "upbeat",
    ],
    moods: [
      "happy",
      "joyful",
      "cheerful",
      "uplifting",
      "feel-good",
      "positive",
      "bright",
      "playful",
      "upbeat",
      "euphoric",
      "radiant",
    ],
    sentimentMin: 0.2,
  },
  chill: {
    triggers: [
      "chill",
      "chilling",
      "relax",
      "relaxing",
      "calm",
      "peaceful",
      "soothing",
      "mellow",
      "unwind",
      "unwinding",
      "lounge",
      "laid-back",
    ],
    moods: [
      "chill",
      "calm",
      "relaxed",
      "peaceful",
      "soothing",
      "mellow",
      "laid-back",
      "serene",
      "soft",
      "dreamy",
    ],
    activities: [
      "relaxing",
      "relaxation",
      "unwinding",
      "chilling",
      "lounging",
    ],
    trackTypes: ["Lofi", "Acoustic"],
  },
  party: {
    triggers: [
      "party",
      "dance",
      "dancing",
      "club",
      "clubbing",
      "dj",
      "celebration",
      "festive",
      "groove",
      "groovy",
      "hype",
      "mass",
    ],
    activities: ["dancing", "dance", "party", "clubbing", "celebration", "festival"],
    moods: [
      "energetic",
      "festive",
      "groovy",
      "fun",
      "upbeat",
      "playful",
      "euphoric",
      "hype",
      "high-energy",
      "dance",
    ],
    socialContext: ["Group / Party"],
    danceabilityMin: 7,
    tempos: ["Upbeat", "Fast"],
  },
  workout: {
    triggers: [
      "workout",
      "gym",
      "exercise",
      "running",
      "run",
      "jogging",
      "cardio",
      "fitness",
      "training",
      "pump",
      "energetic",
    ],
    activities: [
      "workout",
      "gym",
      "running",
      "exercise",
      "jogging",
      "fitness",
      "cardio",
      "training",
    ],
    moods: [
      "energetic",
      "powerful",
      "intense",
      "motivational",
      "pumped",
      "high-energy",
      "hype",
      "aggressive",
    ],
    energyMin: 7,
    tempos: ["Fast", "Upbeat"],
  },
  study: {
    triggers: [
      "study",
      "studying",
      "focus",
      "work",
      "working",
      "coding",
      "reading",
      "concentration",
    ],
    activities: [
      "studying",
      "study",
      "focus",
      "working",
      "reading",
      "coding",
      "concentration",
    ],
    moods: [
      "calm",
      "focused",
      "peaceful",
      "mellow",
      "ambient",
      "minimal",
      "soothing",
      "chill",
    ],
    socialContext: ["Background", "Solo Listening"],
    trackTypes: ["Lofi", "Instrumental", "Acoustic"],
  },
  rain: {
    triggers: ["rain", "rainy", "rainy day", "monsoon", "storm", "cozy", "coffee", "cafe"],
    atmosphere: ["rainy", "rain", "monsoon", "overcast", "cozy", "misty", "stormy"],
    activities: ["rainy day", "coffee", "relaxing", "unwinding"],
    moods: ["cozy", "melancholic", "nostalgic", "calm", "romantic", "mellow", "warm"],
  },
  devotional: {
    triggers: [
      "devotional",
      "spiritual",
      "bhakti",
      "prayer",
      "meditation",
      "yoga",
      "sacred",
      "hindu",
      "bhajan",
      "aarti",
      "keerthanam",
      "mantra",
      "ayyappa",
      "christian",
      "islamic",
      "mappila",
      "worship",
      "gospel",
    ],
    genres: [
      "devotional",
      "spiritual",
      "sacred",
      "bhakti",
      "bhajan",
      "aarti",
      "keerthanam",
      "mantra",
      "mappila",
      "gospel",
    ],
    moods: [
      "devotional",
      "spiritual",
      "serene",
      "peaceful",
      "meditative",
      "reverent",
      "calm",
    ],
    activities: ["meditation", "yoga", "prayer", "worship"],
  },
  nostalgic: {
    triggers: ["nostalgic", "nostalgia", "memories", "bittersweet"],
    moods: ["nostalgic", "bittersweet", "sentimental", "warm", "longing", "retro"],
  },
  lofi: {
    triggers: [
      "lofi",
      "lo-fi",
      "lo fi",
      "slowed",
      "reverb",
      "slowed reverb",
      "chillhop",
    ],
    trackTypes: ["Lofi"],
    genres: ["lo-fi", "lofi", "chillhop"],
    moods: ["chill", "mellow", "calm"],
  },
  acoustic: {
    triggers: ["acoustic", "unplugged"],
    trackTypes: ["Acoustic"],
    productionStyles: ["Acoustic"],
    genres: ["acoustic"],
  },
  remix: {
    triggers: ["remix", "remixes"],
    trackTypes: ["Remix"],
  },
  instrumental: {
    triggers: ["instrumental", "bgm", "karaoke"],
    trackTypes: ["Instrumental"],
    vocalStyles: ["None"],
  },
  live: {
    triggers: ["live", "concert"],
    trackTypes: ["Live"],
  },
  mashup: {
    triggers: ["mashup", "mashups"],
    trackTypes: ["Mashup"],
  },
  rap: {
    triggers: ["rap", "hiphop", "hip-hop", "hip hop"],
    genres: ["rap", "hip-hop", "hip hop"],
    vocalStyles: ["Rap"],
  },
  melody: {
    triggers: ["melody", "melodies", "melodious"],
    genres: ["melody", "film", "filmi", "ballad"],
    moods: ["melodic", "soothing", "romantic", "gentle"],
  },
  duet: {
    triggers: ["duet", "duets"],
    vocalStyles: ["Duet"],
  },
  classical: {
    triggers: ["classical", "carnatic", "hindustani", "semi-classical"],
    genres: ["classical", "carnatic", "hindustani", "semi-classical"],
  },
  rock: { triggers: ["rock"], genres: ["rock"] },
  metal: { triggers: ["metal"], genres: ["metal"] },
  pop: { triggers: ["pop"], genres: ["pop"] },
  jazz: { triggers: ["jazz"], genres: ["jazz"] },
  blues: { triggers: ["blues"], genres: ["blues"] },
  folk: { triggers: ["folk", "naadan", "kuthu"], genres: ["folk", "kuthu"] },
  ghazal: { triggers: ["ghazal", "ghazals"], genres: ["ghazal"] },
  sufi: { triggers: ["sufi", "qawwali"], genres: ["sufi", "qawwali"] },
  edm: {
    triggers: ["edm", "electronic", "synth", "techno"],
    genres: ["edm", "electronic", "dance"],
    productionStyles: ["Electronic"],
  },
  indie: { triggers: ["indie"], genres: ["indie"] },
};

const MULTIWORD_INTENTS = [];
const SINGLEWORD_INTENTS = new Map();

for (const [key, def] of Object.entries(INTENT_DEFINITIONS)) {
  for (const trigger of def.triggers) {
    const normalized = trigger.toLowerCase();
    if (normalized.includes(" ") || normalized.includes("-")) {
      MULTIWORD_INTENTS.push({ phrase: normalized, key, def });
    }
    if (!normalized.includes(" ")) {
      SINGLEWORD_INTENTS.set(normalized, { key, def, trigger: normalized });
    }
  }
}
MULTIWORD_INTENTS.sort((a, b) => b.phrase.length - a.phrase.length);

const CLASSIC_ERA_TRIGGERS = new Set([
  "classic",
  "classics",
  "old",
  "oldies",
  "retro",
  "vintage",
  "evergreen",
  "golden",
]);

const RECENT_ERA_TRIGGERS = new Set(["new", "latest", "recent", "modern"]);

function addUniqueTerms(target, values) {
  if (!Array.isArray(values)) return;
  for (const v of values) {
    if (v && !target.includes(v)) {
      target.push(v);
    }
  }
}

function applyIntentDefinition(state, key, def, triggerWord) {
  if (!state.matchedIntents.includes(key)) {
    state.matchedIntents.push(key);
  }
  if (triggerWord && !state.primaryIntentWords.includes(triggerWord)) {
    state.primaryIntentWords.push(triggerWord);
  }
  if (triggerWord === "slowed reverb") {
    addUniqueTerms(state.primaryIntentWords, ["slowed", "reverb"]);
  }
  addUniqueTerms(state.intentTitleKeywords, def.titleKeywords);
  addUniqueTerms(state.moodTerms, def.moods);
  addUniqueTerms(state.activityTerms, def.activities);
  addUniqueTerms(state.timeOfDay, def.timeOfDay);
  addUniqueTerms(state.genreTerms, def.genres);
  addUniqueTerms(state.trackTypeTerms, def.trackTypes);
  addUniqueTerms(state.vocalStyleTerms, def.vocalStyles);
  addUniqueTerms(state.productionStyleTerms, def.productionStyles);
  addUniqueTerms(state.atmosphereTerms, def.atmosphere);
  addUniqueTerms(state.socialContextTerms, def.socialContext);
  addUniqueTerms(state.tempoTerms, def.tempos);

  if (def.energyMin !== undefined) {
    state.energyRange = state.energyRange || {};
    state.energyRange.min =
      state.energyRange.min !== undefined
        ? Math.max(state.energyRange.min, def.energyMin)
        : def.energyMin;
  }
  if (def.energyMax !== undefined) {
    state.energyRange = state.energyRange || {};
    state.energyRange.max =
      state.energyRange.max !== undefined
        ? Math.min(state.energyRange.max, def.energyMax)
        : def.energyMax;
  }
  if (def.danceabilityMin !== undefined) {
    state.danceabilityMin =
      state.danceabilityMin !== null
        ? Math.max(state.danceabilityMin, def.danceabilityMin)
        : def.danceabilityMin;
  }
  if (def.sentimentMin !== undefined) {
    state.sentimentRange = state.sentimentRange || {};
    state.sentimentRange.min = def.sentimentMin;
  }
  if (def.sentimentMax !== undefined) {
    state.sentimentRange = state.sentimentRange || {};
    state.sentimentRange.max = def.sentimentMax;
  }
}

function parseEraToken(lowerToken) {
  if (CLASSIC_ERA_TRIGGERS.has(lowerToken)) {
    return {
      type: "classic",
      preferredMaxYear: 2000,
      maxYear: 2010,
      decades: CLASSIC_DECADES,
      tags: CLASSIC_TAGS,
    };
  }

  if (RECENT_ERA_TRIGGERS.has(lowerToken)) {
    return {
      type: "recent",
      minYear: 2020,
      decades: ["2020s"],
      tags: ["new", "latest", "recent", "fresh", "modern"],
    };
  }

  const decadeMatch = lowerToken.match(/^(19|20)?([5-9]0|00|10|20)s$/);
  if (decadeMatch) {
    const century = decadeMatch[1]
      ? Number(decadeMatch[1])
      : Number(decadeMatch[2]) >= 50
        ? 19
        : 20;
    const startYear = century * 100 + Number(decadeMatch[2]);
    return {
      type: "decade",
      decade: `${startYear}s`,
      minYear: startYear,
      maxYear: startYear + 9,
      decades: [`${startYear}s`],
    };
  }

  const yearMatch = lowerToken.match(/^(19[5-9]\d|20[0-2]\d)$/);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    const decadeStart = Math.floor(year / 10) * 10;
    return {
      type: "year",
      year,
      decades: [`${decadeStart}s`],
    };
  }

  return null;
}

/**
 * Parses a natural language search query into structured entity, language, era, and mood/activity intents.
 */
export function parseSmartQuery(rawQuery) {
  const raw = String(rawQuery || "").trim().replace(/\s+/g, " ");
  if (!raw) {
    return {
      rawQuery: "",
      cleanedQuery: "",
      residualQuery: "",
      residualTokens: [],
      languages: [],
      era: null,
      timeOfDay: [],
      moodTerms: [],
      activityTerms: [],
      genreTerms: [],
      trackTypeTerms: [],
      vocalStyleTerms: [],
      productionStyleTerms: [],
      atmosphereTerms: [],
      socialContextTerms: [],
      tempoTerms: [],
      energyRange: null,
      danceabilityMin: null,
      sentimentRange: null,
      matchedIntents: [],
      primaryIntentWords: [],
      intentTitleKeywords: [],
    };
  }

  const rawTokens = raw.split(/\s+/).filter(Boolean);
  const cleanedTokens = rawTokens.filter((token) => {
    const bare = token
      .toLowerCase()
      .replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
    return bare && !FILLER_WORDS.has(bare);
  });

  const cleanedQuery = cleanedTokens.join(" ").trim();
  const state = {
    rawQuery: raw,
    cleanedQuery,
    residualQuery: "",
    residualTokens: [],
    languages: [],
    era: null,
    timeOfDay: [],
    moodTerms: [],
    activityTerms: [],
    genreTerms: [],
    trackTypeTerms: [],
    vocalStyleTerms: [],
    productionStyleTerms: [],
    atmosphereTerms: [],
    socialContextTerms: [],
    tempoTerms: [],
    energyRange: null,
    danceabilityMin: null,
    sentimentRange: null,
    matchedIntents: [],
    primaryIntentWords: [],
    intentTitleKeywords: [],
  };

  if (!cleanedQuery) {
    return state;
  }

  // Track token positions consumed by multi-word intents, language, era, or single-word intents
  const consumedIndices = new Set();
  const lowerTokens = cleanedTokens.map((t) =>
    t
      .toLowerCase()
      .replace(/^[^\p{L}\p{M}\p{N}.\-]+|[^\p{L}\p{M}\p{N}.\-]+$/gu, ""),
  );

  // 1. Multi-word phrase intents
  for (const { phrase, key, def } of MULTIWORD_INTENTS) {
    const phraseParts = phrase.split(/[\s-]+/);
    if (phraseParts.length < 2) continue;

    for (let i = 0; i <= lowerTokens.length - phraseParts.length; i += 1) {
      let allMatch = true;
      for (let j = 0; j < phraseParts.length; j += 1) {
        if (lowerTokens[i + j] !== phraseParts[j]) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) {
        for (let j = 0; j < phraseParts.length; j += 1) {
          consumedIndices.add(i + j);
        }
        applyIntentDefinition(state, key, def, phrase);
      }
    }

    // Also match hyphenated multiword token like "feel-good" or "lo-fi"
    for (let i = 0; i < lowerTokens.length; i += 1) {
      if (consumedIndices.has(i)) continue;
      if (lowerTokens[i] === phrase) {
        consumedIndices.add(i);
        applyIntentDefinition(state, key, def, phrase);
      }
    }
  }

  // 2. Single-token languages, eras, and intents
  for (let i = 0; i < lowerTokens.length; i += 1) {
    if (consumedIndices.has(i)) continue;
    const token = lowerTokens[i];
    if (!token) continue;

    const langDef = LANGUAGE_TOKEN_MAP.get(token);
    if (langDef) {
      consumedIndices.add(i);
      if (!state.languages.some((l) => l.code === langDef.code)) {
        state.languages.push(langDef);
      }
      if (token === "kpop" || token === "k-pop") {
        addUniqueTerms(state.genreTerms, ["k-pop", "kpop", "pop"]);
      }
      continue;
    }

    const eraParsed = parseEraToken(token);
    if (eraParsed) {
      consumedIndices.add(i);
      if (!state.era) {
        state.era = eraParsed;
      }
      continue;
    }

    const intentHit = SINGLEWORD_INTENTS.get(token);
    if (intentHit) {
      consumedIndices.add(i);
      applyIntentDefinition(state, intentHit.key, intentHit.def, token);
      continue;
    }
  }

  // 3. Collect residual tokens (excluding connector words when not initials like "A R")
  const residual = [];
  for (let i = 0; i < cleanedTokens.length; i += 1) {
    if (consumedIndices.has(i)) continue;
    const token = cleanedTokens[i];
    const bare = lowerTokens[i];
    const nextBare = lowerTokens[i + 1] || "";

    const isSingleLetterInitial =
      (bare === "a" || bare === "a.") &&
      nextBare.replace(/\./g, "").length === 1;

    if (!isSingleLetterInitial && CONNECTOR_WORDS.has(bare)) {
      continue;
    }
    residual.push(token);
  }

  state.residualTokens = residual;
  state.residualQuery = residual.join(" ").trim();
  return state;
}

function buildWordsRegex(terms) {
  if (!terms || !terms.length) return "";
  const patterns = terms
    .map((t) => escapeRegex(t.trim()).replace(/\s+/g, "[\\s\\-_]+"))
    .filter(Boolean);
  if (!patterns.length) return "";
  return `\\b(?:${patterns.join("|")})\\b`;
}

function buildDirectTitleArtistMovieMatch(phrase) {
  const pattern = buildEntityRegexPattern(phrase);
  if (!pattern) return null;
  const regex = new RegExp(pattern, "i");
  return {
    $or: [
      { title: regex },
      { "metadata.title": regex },
      { "metadata.original_title": regex },
      { artist: regex },
      { "metadata.artists": regex },
      { "metadata.composers": regex },
      { "metadata.album_or_movie": regex },
    ],
  };
}

function buildEntityMatchBranch(residualQuery, residualTokens) {
  const pattern = buildEntityRegexPattern(residualQuery);
  if (!pattern) return null;
  const patternRegex = new RegExp(pattern, "i");

  const branches = [
    { title: patternRegex },
    { "metadata.title": patternRegex },
    { "metadata.original_title": patternRegex },
    { artist: patternRegex },
    { "metadata.artists": patternRegex },
    { "metadata.composers": patternRegex },
    { "metadata.lyricists": patternRegex },
    { "metadata.album_or_movie": patternRegex },
    { "metadata.genre": patternRegex },
    { "metadata.sub_genres": patternRegex },
    { "metadata.moods": patternRegex },
    { "metadata.activities": patternRegex },
    { "metadata.vibe_descriptors": patternRegex },
    { "metadata.lyrical_themes": patternRegex },
    { "metadata.instrumentation_tags": patternRegex },
    { "metadata.region_or_scene": patternRegex },
    { "metadata.semantic_summary": patternRegex },
  ];

  // Cross-field AND match when multiple residual tokens exist (e.g. "Rahman Vennilave")
  if (residualTokens.length >= 2 && residualTokens.length <= 5) {
    branches.push({
      $and: residualTokens.map((tok) => {
        const tokRegex = new RegExp(escapeRegex(tok.replace(/\./g, "")), "i");
        const rawTokRegex = new RegExp(escapeRegex(tok), "i");
        return {
          $or: [
            { title: rawTokRegex },
            { "metadata.title": rawTokRegex },
            { artist: tokRegex },
            { "metadata.artists": tokRegex },
            { "metadata.composers": tokRegex },
            { "metadata.album_or_movie": rawTokRegex },
            { "metadata.semantic_summary": rawTokRegex },
          ],
        };
      }),
    });
  }

  return { $or: branches };
}

function buildLanguageMatchBranch(languages) {
  const branches = [];
  for (const lang of languages) {
    const nameRegex = new RegExp(`^${escapeRegex(lang.name)}$`, "i");
    const aliasRegex = new RegExp(
      `\\b(?:${lang.aliases.map(escapeRegex).join("|")})\\b`,
      "i",
    );
    branches.push(
      { "metadata.language": nameRegex },
      { lang: new RegExp(`^${escapeRegex(lang.code)}$`, "i") },
      { "metadata.region_or_scene": aliasRegex },
      { title: aliasRegex },
    );
  }
  return { $or: branches };
}

function buildEraMatchBranch(era) {
  if (era.type === "classic") {
    const tagRegex = new RegExp(`\\b(?:${era.tags.map(escapeRegex).join("|")})\\b`, "i");
    const decadeRegexes = era.decades.map((d) => new RegExp(`^${escapeRegex(d)}$`, "i"));
    return {
      $or: [
        { "metadata.release_year": { $gte: 1900, $lte: era.maxYear } },
        { "metadata.decade": { $in: decadeRegexes } },
        { "metadata.moods": tagRegex },
        { "metadata.vibe_descriptors": tagRegex },
        { "metadata.semantic_summary": tagRegex },
        { title: tagRegex },
      ],
    };
  }

  if (era.type === "decade") {
    const decRegex = new RegExp(escapeRegex(era.decade), "i");
    const shortDecade = new RegExp(`\\b${escapeRegex(era.decade.slice(2))}\\b`, "i");
    return {
      $or: [
        { "metadata.decade": decRegex },
        { "metadata.release_year": { $gte: era.minYear, $lte: era.maxYear } },
        { title: shortDecade },
      ],
    };
  }

  if (era.type === "year") {
    const yearRegex = new RegExp(`\\b${era.year}\\b`, "i");
    return {
      $or: [{ "metadata.release_year": era.year }, { title: yearRegex }],
    };
  }

  const recentTagRegex = /\b(?:202[0-9]|latest|new|recent)\b/i;
  return {
    $or: [
      { "metadata.release_year": { $gte: era.minYear } },
      { "metadata.decade": /^2020s$/i },
      { title: recentTagRegex },
    ],
  };
}

function buildIntentMatchBranches(parsed) {
  const branches = [];
  const moodPattern = buildWordsRegex(parsed.moodTerms);
  const activityPattern = buildWordsRegex(parsed.activityTerms);
  const genrePattern = buildWordsRegex(parsed.genreTerms);
  const atmospherePattern = buildWordsRegex(parsed.atmosphereTerms);
  const socialPattern = buildWordsRegex(parsed.socialContextTerms);
  const primaryWordPattern = buildWordsRegex(parsed.primaryIntentWords);
  const extraTitleKeywords = Array.isArray(parsed.intentTitleKeywords)
    ? parsed.intentTitleKeywords.filter((w) => !parsed.primaryIntentWords.includes(w))
    : [];
  const titleKeywordPattern = buildWordsRegex(extraTitleKeywords);

  if (moodPattern) {
    const moodRegex = new RegExp(moodPattern, "i");
    branches.push(
      { "metadata.moods": moodRegex },
      { "metadata.vibe_descriptors": moodRegex },
      { "metadata.lyrical_themes": moodRegex },
    );
  }
  if (activityPattern) {
    const actRegex = new RegExp(activityPattern, "i");
    branches.push(
      { "metadata.activities": actRegex },
      { "metadata.vibe_descriptors": actRegex },
    );
  }
  if (parsed.timeOfDay.length) {
    branches.push({
      "metadata.best_time_of_day": {
        $in: parsed.timeOfDay.map((t) => new RegExp(`^${escapeRegex(t)}$`, "i")),
      },
    });
  }
  if (atmospherePattern) {
    branches.push({ "metadata.weather_or_atmosphere": new RegExp(atmospherePattern, "i") });
  }
  if (socialPattern) {
    branches.push({ "metadata.social_context": new RegExp(socialPattern, "i") });
  }
  if (genrePattern) {
    const gRegex = new RegExp(genrePattern, "i");
    branches.push({ "metadata.genre": gRegex }, { "metadata.sub_genres": gRegex });
  }
  if (parsed.trackTypeTerms.length) {
    branches.push({
      "metadata.track_type": {
        $in: parsed.trackTypeTerms.map((t) => new RegExp(`^${escapeRegex(t)}$`, "i")),
      },
    });
  }
  if (parsed.vocalStyleTerms.length) {
    branches.push({
      "metadata.vocal_style": {
        $in: parsed.vocalStyleTerms.map((t) => new RegExp(`^${escapeRegex(t)}$`, "i")),
      },
    });
  }
  if (parsed.productionStyleTerms.length) {
    branches.push({
      "metadata.production_style": {
        $in: parsed.productionStyleTerms.map((t) => new RegExp(`^${escapeRegex(t)}$`, "i")),
      },
    });
  }
  if (parsed.matchedIntents.includes("driving") && parsed.tempoTerms.length) {
    branches.push({ "metadata.perceived_tempo": /^upbeat$/i });
  }
  if (primaryWordPattern) {
    const pRegex = new RegExp(primaryWordPattern, "i");
    branches.push(
      { "metadata.semantic_summary": pRegex },
      { "metadata.genre": pRegex },
      { "metadata.sub_genres": pRegex },
      { "metadata.vibe_descriptors": pRegex },
      { "metadata.lyrical_themes": pRegex },
      { title: pRegex },
      { "metadata.title": pRegex },
    );
  }
  if (titleKeywordPattern) {
    const tkRegex = new RegExp(titleKeywordPattern, "i");
    branches.push(
      { title: tkRegex },
      { "metadata.title": tkRegex },
      { "metadata.original_title": tkRegex },
      { "metadata.album_or_movie": tkRegex },
      { "metadata.moods": tkRegex },
      { "metadata.vibe_descriptors": tkRegex },
      { "metadata.lyrical_themes": tkRegex },
      { "metadata.semantic_summary": tkRegex },
    );
  }

  return branches;
}

function stringFieldTierScore(fieldExpr, exactRegex, prefixRegex, wordRegex, weights) {
  return {
    $switch: {
      branches: [
        {
          case: safeRegexMatchExpr(fieldExpr, exactRegex),
          then: weights.exact,
        },
        {
          case: safeRegexMatchExpr(fieldExpr, prefixRegex),
          then: weights.prefix,
        },
        {
          case: safeRegexMatchExpr(fieldExpr, wordRegex),
          then: weights.contains,
        },
      ],
      default: 0,
    },
  };
}

function arrayFieldTierScore(fieldPath, exactRegex, prefixRegex, wordRegex, weights) {
  return {
    $max: {
      $concatArrays: [
        [0],
        {
          $map: {
            input: safeArrayExpr(fieldPath),
            as: "item",
            in: {
              $switch: {
                branches: [
                  {
                    case: safeRegexMatchExpr("$$item", exactRegex),
                    then: weights.exact,
                  },
                  {
                    case: safeRegexMatchExpr("$$item", prefixRegex),
                    then: weights.prefix,
                  },
                  {
                    case: safeRegexMatchExpr("$$item", wordRegex),
                    then: weights.contains,
                  },
                ],
                default: 0,
              },
            },
          },
        },
      ],
    },
  };
}

function buildEntityScoreExprs(phrase, residualTokens) {
  const pattern = buildEntityRegexPattern(phrase);
  if (!pattern) return [];

  const exactRegex = `^${pattern}$`;
  const prefixRegex = `^${pattern}`;
  const isAsciiOnly = /^[\x00-\x7F]+$/.test(phrase);
  const wordRegex = isAsciiOnly
    ? `(?:^|\\b)${pattern}(?:\\b|$)`
    : `(?:^|[\\s,.;:!?()\\[\\]"'/-])${pattern}(?:$|[\\s,.;:!?()\\[\\]"'/-])`;

  const commaExactRegex = `(?:^|,)\\s*${pattern}\\s*(?:,|$)`;
  const commaPrefixRegex = `(?:^|,)\\s*${pattern}`;

  const titleScore = {
    $max: [
      stringFieldTierScore("$metadata.title", exactRegex, prefixRegex, wordRegex, {
        exact: 120,
        prefix: 90,
        contains: 55,
      }),
      stringFieldTierScore("$title", exactRegex, prefixRegex, wordRegex, {
        exact: 120,
        prefix: 90,
        contains: 55,
      }),
      stringFieldTierScore("$metadata.original_title", exactRegex, prefixRegex, wordRegex, {
        exact: 110,
        prefix: 82,
        contains: 48,
      }),
    ],
  };

  const artistScore = {
    $max: [
      arrayFieldTierScore("$metadata.artists", exactRegex, prefixRegex, wordRegex, {
        exact: 110,
        prefix: 80,
        contains: 45,
      }),
      stringFieldTierScore("$artist", commaExactRegex, commaPrefixRegex, wordRegex, {
        exact: 110,
        prefix: 80,
        contains: 45,
      }),
      arrayFieldTierScore("$metadata.composers", exactRegex, prefixRegex, wordRegex, {
        exact: 95,
        prefix: 70,
        contains: 40,
      }),
      arrayFieldTierScore("$metadata.lyricists", exactRegex, prefixRegex, wordRegex, {
        exact: 80,
        prefix: 60,
        contains: 32,
      }),
    ],
  };

  const movieScore = stringFieldTierScore(
    "$metadata.album_or_movie",
    exactRegex,
    prefixRegex,
    wordRegex,
    { exact: 110, prefix: 80, contains: 45 },
  );

  const genericTagPattern = wordRegex;
  const tagScore = {
    $add: [
      {
        $min: [
          36,
          {
            $multiply: [
              14,
              {
                $add: [
                  arrayMatchCountExpr("$metadata.moods", genericTagPattern),
                  arrayMatchCountExpr("$metadata.activities", genericTagPattern),
                  arrayMatchCountExpr("$metadata.sub_genres", genericTagPattern),
                  arrayMatchCountExpr("$metadata.vibe_descriptors", genericTagPattern),
                  arrayMatchCountExpr("$metadata.lyrical_themes", genericTagPattern),
                  arrayMatchCountExpr("$metadata.instrumentation_tags", genericTagPattern),
                ],
              },
            ],
          },
        ],
      },
      {
        $cond: [
          safeRegexMatchExpr("$metadata.genre", genericTagPattern),
          20,
          0,
        ],
      },
      {
        $cond: [
          safeRegexMatchExpr("$metadata.semantic_summary", genericTagPattern),
          8,
          0,
        ],
      },
    ],
  };

  const exprs = [titleScore, artistScore, movieScore, tagScore];

  if (residualTokens && residualTokens.length >= 2) {
    const tokenSum = {
      $min: [
        36,
        {
          $add: residualTokens.map((tok) => {
            const p = escapeRegex(tok);
            return {
              $cond: [
                {
                  $or: [
                    safeRegexMatchExpr("$title", p),
                    safeRegexMatchExpr("$metadata.title", p),
                    safeRegexMatchExpr("$artist", p),
                    safeRegexMatchExpr("$metadata.album_or_movie", p),
                  ],
                },
                12,
                0,
              ],
            };
          }),
        },
      ],
    };
    exprs.push(tokenSum);
  }

  return exprs;
}

function buildLanguageScoreExpr(languages) {
  if (!languages.length) return 0;

  const langChecks = [];
  for (const lang of languages) {
    const nameExact = `^${escapeRegex(lang.name)}$`;
    const codeExact = `^${escapeRegex(lang.code)}$`;
    const aliasPattern = `\\b(?:${lang.aliases.map(escapeRegex).join("|")})\\b`;

    langChecks.push({
      $cond: [
        {
          $or: [
            safeRegexMatchExpr("$metadata.language", nameExact),
            safeRegexMatchExpr("$lang", codeExact),
          ],
        },
        35,
        {
          $cond: [
            {
              $or: [
                safeRegexMatchExpr("$metadata.region_or_scene", aliasPattern),
                safeRegexMatchExpr("$title", aliasPattern),
              ],
            },
            20,
            0,
          ],
        },
      ],
    });
  }

  return { $max: langChecks };
}

function buildEraScoreExpr(era) {
  if (!era) return 0;

  if (era.type === "classic") {
    const classicTagPattern = `\\b(?:${era.tags.map(escapeRegex).join("|")})\\b`;
    const earlyDecades = ["1950s", "1960s", "1970s", "1980s", "1990s"];
    return {
      $max: [
        {
          $cond: [
            isNumberInRangeExpr("$metadata.release_year", 1900, 1999),
            35,
            {
              $cond: [
                isNumberInRangeExpr("$metadata.release_year", 2000, 2005),
                25,
                {
                  $cond: [
                    isNumberInRangeExpr("$metadata.release_year", 2006, 2010),
                    12,
                    0,
                  ],
                },
              ],
            },
          ],
        },
        {
          $cond: [
            { $in: [{ $ifNull: ["$metadata.decade", ""] }, earlyDecades] },
            30,
            {
              $cond: [
                { $eq: [{ $ifNull: ["$metadata.decade", ""] }, "2000s"] },
                20,
                0,
              ],
            },
          ],
        },
        {
          $cond: [
            {
              $or: [
                { $gt: [arrayMatchCountExpr("$metadata.moods", classicTagPattern), 0] },
                {
                  $gt: [
                    arrayMatchCountExpr("$metadata.vibe_descriptors", classicTagPattern),
                    0,
                  ],
                },
                safeRegexMatchExpr("$metadata.semantic_summary", classicTagPattern),
                safeRegexMatchExpr("$title", classicTagPattern),
              ],
            },
            18,
            0,
          ],
        },
      ],
    };
  }

  if (era.type === "decade") {
    const decRegex = `^${escapeRegex(era.decade)}$`;
    return {
      $cond: [
        {
          $or: [
            safeRegexMatchExpr("$metadata.decade", decRegex),
            isNumberInRangeExpr("$metadata.release_year", era.minYear, era.maxYear),
          ],
        },
        35,
        0,
      ],
    };
  }

  if (era.type === "year") {
    return {
      $cond: [
        {
          $and: [
            { $isNumber: "$metadata.release_year" },
            { $eq: ["$metadata.release_year", era.year] },
          ],
        },
        35,
        0,
      ],
    };
  }

  return {
    $cond: [
      {
        $or: [
          isNumberInRangeExpr("$metadata.release_year", era.minYear, null),
          { $eq: [{ $ifNull: ["$metadata.decade", ""] }, "2020s"] },
        ],
      },
      30,
      0,
    ],
  };
}

function buildIntentScoreExprs(parsed) {
  const exprs = [];
  const moodPattern = buildWordsRegex(parsed.moodTerms);
  const activityPattern = buildWordsRegex(parsed.activityTerms);
  const genrePattern = buildWordsRegex(parsed.genreTerms);
  const atmospherePattern = buildWordsRegex(parsed.atmosphereTerms);
  const socialPattern = buildWordsRegex(parsed.socialContextTerms);
  const primaryPattern = buildWordsRegex(parsed.primaryIntentWords);
  const extraTitleKeywords = Array.isArray(parsed.intentTitleKeywords)
    ? parsed.intentTitleKeywords.filter((w) => !parsed.primaryIntentWords.includes(w))
    : [];
  const titleKeywordPattern = buildWordsRegex(extraTitleKeywords);

  if (moodPattern) {
    exprs.push({
      $min: [44, { $multiply: [20, arrayMatchCountExpr("$metadata.moods", moodPattern)] }],
    });
    exprs.push({
      $min: [
        30,
        { $multiply: [14, arrayMatchCountExpr("$metadata.vibe_descriptors", moodPattern)] },
      ],
    });
    exprs.push({
      $min: [
        20,
        { $multiply: [10, arrayMatchCountExpr("$metadata.lyrical_themes", moodPattern)] },
      ],
    });
  }

  if (activityPattern) {
    exprs.push({
      $min: [
        46,
        { $multiply: [22, arrayMatchCountExpr("$metadata.activities", activityPattern)] },
      ],
    });
    exprs.push({
      $min: [
        24,
        { $multiply: [12, arrayMatchCountExpr("$metadata.vibe_descriptors", activityPattern)] },
      ],
    });
  }

  if (primaryPattern) {
    exprs.push({
      $cond: [
        {
          $or: [
            { $gt: [arrayMatchCountExpr("$metadata.moods", primaryPattern), 0] },
            { $gt: [arrayMatchCountExpr("$metadata.activities", primaryPattern), 0] },
          ],
        },
        16,
        0,
      ],
    });
    exprs.push({
      $cond: [
        safeRegexMatchExpr("$metadata.semantic_summary", primaryPattern),
        8,
        0,
      ],
    });
    const perWordExprs = parsed.primaryIntentWords.slice(0, 6).map((word) => {
      const wordPat = buildWordsRegex([word]);
      if (!wordPat) return 0;
      return {
        $cond: [
          {
            $or: [
              safeRegexMatchExpr("$title", wordPat),
              safeRegexMatchExpr("$metadata.title", wordPat),
              safeRegexMatchExpr("$metadata.genre", wordPat),
              safeRegexMatchExpr("$metadata.semantic_summary", wordPat),
              { $gt: [arrayMatchCountExpr("$metadata.sub_genres", wordPat), 0] },
              { $gt: [arrayMatchCountExpr("$metadata.vibe_descriptors", wordPat), 0] },
              { $gt: [arrayMatchCountExpr("$metadata.lyrical_themes", wordPat), 0] },
            ],
          },
          12,
          0,
        ],
      };
    });
    if (perWordExprs.length) {
      exprs.push({ $min: [36, { $add: perWordExprs }] });
    }
  }

  if (titleKeywordPattern) {
    exprs.push({
      $cond: [
        {
          $or: [
            safeRegexMatchExpr("$title", titleKeywordPattern),
            safeRegexMatchExpr("$metadata.title", titleKeywordPattern),
            safeRegexMatchExpr("$metadata.original_title", titleKeywordPattern),
            safeRegexMatchExpr("$metadata.album_or_movie", titleKeywordPattern),
          ],
        },
        10,
        {
          $cond: [
            {
              $or: [
                { $gt: [arrayMatchCountExpr("$metadata.moods", titleKeywordPattern), 0] },
                { $gt: [arrayMatchCountExpr("$metadata.vibe_descriptors", titleKeywordPattern), 0] },
                { $gt: [arrayMatchCountExpr("$metadata.lyrical_themes", titleKeywordPattern), 0] },
                safeRegexMatchExpr("$metadata.semantic_summary", titleKeywordPattern),
              ],
            },
            6,
            0,
          ],
        },
      ],
    });
  }

  if (parsed.timeOfDay.length) {
    const primaryTod = `^${escapeRegex(parsed.timeOfDay[0])}$`;
    const allTod = `^(?:${parsed.timeOfDay.map(escapeRegex).join("|")})$`;
    exprs.push({
      $cond: [
        { $gt: [arrayMatchCountExpr("$metadata.best_time_of_day", primaryTod), 0] },
        24,
        {
          $cond: [
            { $gt: [arrayMatchCountExpr("$metadata.best_time_of_day", allTod), 0] },
            12,
            0,
          ],
        },
      ],
    });
  }

  if (atmospherePattern) {
    exprs.push({
      $min: [
        24,
        {
          $multiply: [
            16,
            arrayMatchCountExpr("$metadata.weather_or_atmosphere", atmospherePattern),
          ],
        },
      ],
    });
  }

  if (socialPattern) {
    exprs.push({
      $cond: [
        { $gt: [arrayMatchCountExpr("$metadata.social_context", socialPattern), 0] },
        14,
        0,
      ],
    });
  }

  if (genrePattern) {
    exprs.push({
      $cond: [
        safeRegexMatchExpr("$metadata.genre", genrePattern),
        24,
        0,
      ],
    });
    exprs.push({
      $min: [
        32,
        { $multiply: [16, arrayMatchCountExpr("$metadata.sub_genres", genrePattern)] },
      ],
    });
  }

  if (parsed.trackTypeTerms.length) {
    const ttPattern = `^(?:${parsed.trackTypeTerms.map(escapeRegex).join("|")})$`;
    exprs.push({
      $cond: [
        safeRegexMatchExpr("$metadata.track_type", ttPattern),
        22,
        0,
      ],
    });
  }

  if (parsed.vocalStyleTerms.length) {
    const vsPattern = `^(?:${parsed.vocalStyleTerms.map(escapeRegex).join("|")})$`;
    exprs.push({
      $cond: [
        safeRegexMatchExpr("$metadata.vocal_style", vsPattern),
        18,
        0,
      ],
    });
  }

  if (parsed.productionStyleTerms.length) {
    const psPattern = `^(?:${parsed.productionStyleTerms.map(escapeRegex).join("|")})$`;
    exprs.push({
      $cond: [
        safeRegexMatchExpr("$metadata.production_style", psPattern),
        16,
        0,
      ],
    });
  }

  if (parsed.tempoTerms.length) {
    const tempoPattern = `^(?:${parsed.tempoTerms.map(escapeRegex).join("|")})$`;
    exprs.push({
      $cond: [
        safeRegexMatchExpr("$metadata.perceived_tempo", tempoPattern),
        8,
        0,
      ],
    });
  }

  if (parsed.energyRange) {
    exprs.push({
      $cond: [
        isNumberInRangeExpr(
          "$metadata.perceived_energy",
          parsed.energyRange.min,
          parsed.energyRange.max,
        ),
        8,
        0,
      ],
    });
  }

  if (parsed.danceabilityMin !== null) {
    exprs.push({
      $cond: [
        isNumberInRangeExpr("$metadata.danceability_estimate", parsed.danceabilityMin, null),
        8,
        0,
      ],
    });
  }

  if (parsed.sentimentRange) {
    exprs.push({
      $cond: [
        isNumberInRangeExpr(
          "$metadata.sentiment_score",
          parsed.sentimentRange.min,
          parsed.sentimentRange.max,
        ),
        6,
        0,
      ],
    });
  }

  return exprs;
}

function buildGroupFilterStage(groupSlug) {
  if (!groupSlug || groupSlug === "all") return null;
  const parts = String(groupSlug)
    .trim()
    .toLowerCase()
    .split("-")
    .filter(Boolean);
  if (!parts.length) return null;

  const pattern = `^${parts.map(escapeRegex).join("[\\s\\-_]+")}$`;
  const groupRe = new RegExp(pattern, "i");
  return {
    $match: {
      $or: [{ "metadata.moods": groupRe }, { "metadata.activities": groupRe }],
    },
  };
}

function resolvePipelineOptions(limitOrOptions = 25) {
  const isNum = typeof limitOrOptions === "number";
  const limit = Math.min(
    Math.max(Number(isNum ? limitOrOptions : limitOrOptions?.limit) || 25, 1),
    100,
  );
  const page = Math.max(1, Number(isNum ? 1 : limitOrOptions?.page) || 1);
  const rawOffset = isNum ? NaN : Number(limitOrOptions?.offset);
  const skip =
    Number.isFinite(rawOffset) && rawOffset >= 0
      ? Math.floor(rawOffset)
      : (page - 1) * limit;
  const group = isNum ? null : (limitOrOptions?.group ?? null);
  const groupPoolLimit = isNum ? 0 : (limitOrOptions?.groupPoolLimit ?? 0);
  const includeTotal = !isNum && Boolean(limitOrOptions?.includeTotal);
  const groupStage = buildGroupFilterStage(group);

  let fetchLimit;
  if (isNum) {
    fetchLimit = limit;
  } else if (groupPoolLimit > 0 && skip === 0 && !groupStage) {
    fetchLimit = Math.max(limit + 1, groupPoolLimit + 1);
  } else {
    fetchLimit = limit + 1;
  }

  return { limit, page, skip, groupStage, fetchLimit, includeTotal };
}

function buildSearchTailStages(skip, fetchLimit, { includeSearchTotal = false } = {}) {
  const tail = [];
  if (skip > 0) {
    tail.push({ $skip: skip });
  }
  const projectStage = includeSearchTotal
    ? { ...LIGHTWEIGHT_SONG_PROJECT, score: 1, _searchTotal: 1 }
    : { ...LIGHTWEIGHT_SONG_PROJECT, score: 1 };
  // Keep $limit immediately after $sort/$skip so MongoDB uses a bounded Top-K sort
  tail.push({ $limit: fetchLimit }, { $project: projectStage });
  return tail;
}

function buildAtlasLanguageFilter(languages) {
  const subShould = [];
  for (const lang of languages) {
    subShould.push(
      { equals: { path: "metadata.language", value: lang.name.toLowerCase() } },
      { equals: { path: "lang", value: lang.code.toLowerCase() } },
      { text: { query: lang.aliases, path: "metadata.region_or_scene" } },
      { text: { query: lang.aliases, path: "title" } },
    );
  }
  return { compound: { should: subShould, minimumShouldMatch: 1 } };
}

function buildAtlasEraFilter(era) {
  if (era.type === "classic") {
    return {
      compound: {
        should: [
          { range: { path: "metadata.release_year", gte: 1900, lte: era.maxYear } },
          ...era.decades.map((d) => ({
            equals: { path: "metadata.decade", value: d.toLowerCase() },
          })),
          {
            text: {
              query: era.tags,
              path: ["metadata.moods", "metadata.vibe_descriptors", "title"],
            },
          },
        ],
        minimumShouldMatch: 1,
      },
    };
  }

  if (era.type === "decade") {
    return {
      compound: {
        should: [
          { equals: { path: "metadata.decade", value: era.decade.toLowerCase() } },
          {
            range: {
              path: "metadata.release_year",
              gte: era.minYear,
              lte: era.maxYear,
            },
          },
          { text: { query: [era.decade, era.decade.slice(2)], path: "title" } },
        ],
        minimumShouldMatch: 1,
      },
    };
  }

  if (era.type === "year") {
    return {
      compound: {
        should: [
          { range: { path: "metadata.release_year", gte: era.year, lte: era.year } },
          { text: { query: String(era.year), path: "title" } },
        ],
        minimumShouldMatch: 1,
      },
    };
  }

  return {
    compound: {
      should: [
        { range: { path: "metadata.release_year", gte: era.minYear } },
        { equals: { path: "metadata.decade", value: "2020s" } },
        { text: { query: era.tags, path: "title" } },
      ],
      minimumShouldMatch: 1,
    },
  };
}

function buildAtlasIntentMustClause(parsed) {
  const clauses = [];
  if (parsed.moodTerms.length) {
    clauses.push({
      text: {
        query: parsed.moodTerms,
        path: ["metadata.moods", "metadata.vibe_descriptors", "metadata.lyrical_themes"],
        score: { boost: { value: 12 } },
      },
    });
  }
  if (parsed.activityTerms.length) {
    clauses.push({
      text: {
        query: parsed.activityTerms,
        path: ["metadata.activities", "metadata.vibe_descriptors"],
        score: { boost: { value: 12 } },
      },
    });
  }
  if (parsed.genreTerms.length) {
    clauses.push({
      text: {
        query: parsed.genreTerms,
        path: ["metadata.genre", "metadata.sub_genres"],
        score: { boost: { value: 14 } },
      },
    });
  }
  if (parsed.atmosphereTerms.length) {
    clauses.push({
      text: {
        query: parsed.atmosphereTerms,
        path: "metadata.weather_or_atmosphere",
        score: { boost: { value: 10 } },
      },
    });
  }
  if (parsed.socialContextTerms.length) {
    clauses.push({
      text: {
        query: parsed.socialContextTerms,
        path: "metadata.social_context",
        score: { boost: { value: 8 } },
      },
    });
  }
  if (parsed.trackTypeTerms.length) {
    clauses.push({
      text: {
        query: parsed.trackTypeTerms,
        path: "metadata.track_type",
        score: { boost: { value: 14 } },
      },
    });
  }
  if (parsed.vocalStyleTerms.length) {
    clauses.push({
      text: {
        query: parsed.vocalStyleTerms,
        path: "metadata.vocal_style",
        score: { boost: { value: 10 } },
      },
    });
  }
  if (parsed.productionStyleTerms.length) {
    clauses.push({
      text: {
        query: parsed.productionStyleTerms,
        path: "metadata.production_style",
        score: { boost: { value: 10 } },
      },
    });
  }
  if (parsed.timeOfDay.length) {
    clauses.push({
      text: {
        query: parsed.timeOfDay,
        path: "metadata.best_time_of_day",
        score: { boost: { value: 12 } },
      },
    });
  }
  if (parsed.primaryIntentWords.length) {
    clauses.push({
      text: {
        query: parsed.primaryIntentWords,
        path: [
          "title",
          "metadata.title",
          "metadata.genre",
          "metadata.sub_genres",
          "metadata.vibe_descriptors",
          "metadata.lyrical_themes",
          "metadata.semantic_summary",
        ],
        score: { boost: { value: 10 } },
      },
    });
  }
  const extraTitleKeywords = Array.isArray(parsed.intentTitleKeywords)
    ? parsed.intentTitleKeywords.filter((w) => !parsed.primaryIntentWords.includes(w))
    : [];
  if (extraTitleKeywords.length) {
    clauses.push({
      text: {
        query: extraTitleKeywords,
        path: [
          "title",
          "metadata.title",
          "metadata.original_title",
          "metadata.album_or_movie",
          "metadata.moods",
          "metadata.genre",
          "metadata.sub_genres",
          "metadata.vibe_descriptors",
          "metadata.lyrical_themes",
          "metadata.semantic_summary",
        ],
        score: { boost: { value: 6 } },
      },
    });
  }
  if (!clauses.length) return null;
  return { compound: { should: clauses, minimumShouldMatch: 1 } };
}

function buildAtlasEntityClauses(rawQueryText) {
  const q = String(rawQueryText || "").trim();
  if (!q) return [];
  const skeleton = buildSearchSkeleton(q) || q;
  const clauses = [
    { phrase: { query: q, path: "title", score: { boost: { value: 35 } } } },
    { phrase: { query: q, path: "metadata.title", score: { boost: { value: 35 } } } },
    { phrase: { query: q, path: "metadata.original_title", score: { boost: { value: 30 } } } },
    { phrase: { query: skeleton, path: "searchNormalizedTitle", score: { boost: { value: 28 } } } },
    { phrase: { query: q, path: "artist", score: { boost: { value: 28 } } } },
    { phrase: { query: q, path: "metadata.artists", score: { boost: { value: 28 } } } },
    { phrase: { query: skeleton, path: "searchNormalizedArtists", score: { boost: { value: 24 } } } },
    { phrase: { query: q, path: "metadata.album_or_movie", score: { boost: { value: 26 } } } },
    { phrase: { query: q, path: "metadata.composers", score: { boost: { value: 24 } } } },
    {
      text: {
        query: skeleton,
        path: "searchNormalizedTitle",
        fuzzy: { maxEdits: 1, prefixLength: 2 },
        score: { boost: { value: 22 } },
      },
    },
    {
      text: {
        query: skeleton,
        path: "searchNormalizedArtists",
        fuzzy: { maxEdits: 1, prefixLength: 2 },
        score: { boost: { value: 18 } },
      },
    },
    {
      text: {
        query: q,
        path: ["title", "metadata.title", "metadata.original_title"],
        fuzzy: { maxEdits: 1, prefixLength: 2 },
        score: { boost: { value: 18 } },
      },
    },
    {
      text: {
        query: q,
        path: ["artist", "metadata.artists", "metadata.composers", "metadata.album_or_movie"],
        fuzzy: { maxEdits: 1, prefixLength: 2 },
        score: { boost: { value: 15 } },
      },
    },
    {
      text: {
        query: q,
        path: [
          "metadata.moods",
          "metadata.activities",
          "metadata.vibe_descriptors",
          "metadata.lyrical_themes",
          "metadata.genre",
          "metadata.sub_genres",
        ],
        fuzzy: { maxEdits: 1, prefixLength: 2 },
        score: { boost: { value: 8 } },
      },
    },
  ];

  if (q.length <= 80 && q.split(/\s+/).length <= 8) {
    const autoFuzzy = { maxEdits: 1, prefixLength: 2 };
    clauses.push(
      { autocomplete: { query: q, path: "title", fuzzy: autoFuzzy, score: { boost: { value: 10 } } } },
      { autocomplete: { query: q, path: "metadata.title", fuzzy: autoFuzzy, score: { boost: { value: 10 } } } },
      { autocomplete: { query: q, path: "metadata.original_title", fuzzy: autoFuzzy, score: { boost: { value: 8 } } } },
      { autocomplete: { query: q, path: "artist", fuzzy: autoFuzzy, score: { boost: { value: 8 } } } },
      { autocomplete: { query: q, path: "metadata.artists", fuzzy: autoFuzzy, score: { boost: { value: 8 } } } },
      { autocomplete: { query: q, path: "metadata.album_or_movie", fuzzy: autoFuzzy, score: { boost: { value: 7 } } } },
    );
  }

  if (q.length >= 3) {
    clauses.push({
      text: {
        query: q,
        path: "lyricsAsText",
        score: { boost: { value: 1.5 } },
      },
    });
  }

  return clauses;
}

/**
 * Builds an Atlas `$search` (`index: "text"`) compound aggregation pipeline
 * with normalized language/era filters, intent constraints, phonetic/fuzzy matching, and pagination.
 */
export function buildAtlasSmartSearchPipeline(parsed, limitOrOptions = 25) {
  if (!parsed?.cleanedQuery) return null;

  const { skip, groupStage, fetchLimit, includeTotal } =
    resolvePipelineOptions(limitOrOptions);
  const attachSearchTotal = includeTotal && !groupStage;
  const filter = [];
  const must = [];
  const should = [];

  if (parsed.languages.length > 0) {
    filter.push(buildAtlasLanguageFilter(parsed.languages));
    for (const lang of parsed.languages) {
      should.push(
        {
          equals: {
            path: "metadata.language",
            value: lang.name.toLowerCase(),
            score: { boost: { value: 16 } },
          },
        },
        {
          equals: {
            path: "lang",
            value: lang.code.toLowerCase(),
            score: { boost: { value: 12 } },
          },
        },
      );
    }
  }

  if (parsed.era) {
    filter.push(buildAtlasEraFilter(parsed.era));
    if (parsed.era.type === "decade") {
      should.push({
        equals: {
          path: "metadata.decade",
          value: parsed.era.decade.toLowerCase(),
          score: { boost: { value: 10 } },
        },
      });
    } else if (parsed.era.type === "recent") {
      should.push({
        equals: {
          path: "metadata.decade",
          value: "2020s",
          score: { boost: { value: 10 } },
        },
      });
    }
  }

  const intentMust =
    parsed.matchedIntents.length > 0 ? buildAtlasIntentMustClause(parsed) : null;
  if (intentMust) {
    must.push(intentMust);
  }

  if (parsed.primaryIntentWords.length > 0) {
    should.push({
      text: {
        query: parsed.primaryIntentWords,
        path: [
          "title",
          "metadata.title",
          "metadata.genre",
          "metadata.sub_genres",
          "metadata.vibe_descriptors",
          "metadata.lyrical_themes",
          "metadata.semantic_summary",
        ],
        fuzzy: { maxEdits: 1, prefixLength: 2 },
        score: { boost: { value: 16 } },
      },
    });
  }

  const hasLanguageOrIntent =
    parsed.languages.length > 0 || parsed.matchedIntents.length > 0;
  const entityText = parsed.residualQuery || (!hasLanguageOrIntent ? parsed.cleanedQuery : "");
  const entityClauses = entityText ? buildAtlasEntityClauses(entityText) : [];

  if (parsed.residualQuery && !hasLanguageOrIntent && filter.length > 0 && entityClauses.length > 0) {
    must.push({ compound: { should: entityClauses, minimumShouldMatch: 1 } });
  } else if (entityClauses.length > 0) {
    should.push(...entityClauses);
  }

  // Also boost exact cleanedQuery match in case modifier words appear inside a song/movie title
  if (parsed.cleanedQuery && (parsed.languages.length > 0 || Boolean(parsed.era) || parsed.matchedIntents.length > 0)) {
    const cleanedSkeleton = buildSearchSkeleton(parsed.cleanedQuery);
    should.push(
      { phrase: { query: parsed.cleanedQuery, path: ["title", "metadata.title", "metadata.album_or_movie"], score: { boost: { value: 40 } } } },
      ...(cleanedSkeleton
        ? [{ phrase: { query: cleanedSkeleton, path: "searchNormalizedTitle", score: { boost: { value: 32 } } } }]
        : []),
    );
  }

  if (filter.length === 0 && must.length === 0 && should.length === 0) {
    return null;
  }

  const compound = {};
  if (filter.length > 0) compound.filter = filter;
  if (must.length > 0) compound.must = must;
  if (should.length > 0) compound.should = should;
  if (filter.length === 0 && must.length === 0 && should.length > 0) {
    compound.minimumShouldMatch = 1;
  }

  const extraScoreExprs = [];
  if (parsed.energyRange) {
    extraScoreExprs.push({
      $cond: [
        isNumberInRangeExpr(
          "$metadata.perceived_energy",
          parsed.energyRange.min,
          parsed.energyRange.max,
        ),
        2,
        0,
      ],
    });
  }
  if (parsed.danceabilityMin !== null) {
    extraScoreExprs.push({
      $cond: [
        isNumberInRangeExpr(
          "$metadata.danceability_estimate",
          parsed.danceabilityMin,
          null,
        ),
        2,
        0,
      ],
    });
  }
  if (parsed.sentimentRange) {
    extraScoreExprs.push({
      $cond: [
        isNumberInRangeExpr(
          "$metadata.sentiment_score",
          parsed.sentimentRange.min,
          parsed.sentimentRange.max,
        ),
        2,
        0,
      ],
    });
  }

  return [
    {
      $search: attachSearchTotal
        ? { index: "text", compound, count: { type: "total" } }
        : { index: "text", compound },
    },
    ...(groupStage ? [groupStage] : []),
    { $project: SONG_WORKING_EXCLUDE_PROJECTION },
    {
      $addFields: {
        score: extraScoreExprs.length
          ? { $add: [{ $meta: "searchScore" }, ...extraScoreExprs] }
          : { $meta: "searchScore" },
        ...(attachSearchTotal ? { _searchTotal: "$$SEARCH_META.count.total" } : {}),
      },
    },
    { $sort: { score: -1, createdAt: -1, _id: 1 } },
    ...buildSearchTailStages(skip, fetchLimit, { includeSearchTotal: attachSearchTotal }),
  ];
}

/**
 * Builds the weighted MongoDB regex fallback aggregation pipeline for a parsed smart search query.
 */
export function buildSmartSearchPipeline(parsed, limitOrOptions = 25) {
  const { skip, groupStage, fetchLimit, includeTotal } =
    resolvePipelineOptions(limitOrOptions);

  const constraints = [];

  if (parsed.languages.length > 0) {
    constraints.push(buildLanguageMatchBranch(parsed.languages));
  }
  if (parsed.era) {
    constraints.push(buildEraMatchBranch(parsed.era));
  }

  const intentBranches = buildIntentMatchBranches(parsed);
  if (intentBranches.length > 0) {
    constraints.push({ $or: intentBranches });
  }

  const hasLanguageOrIntent =
    parsed.languages.length > 0 || parsed.matchedIntents.length > 0;

  // Keep strict residual entity gating only when no language/intent modifiers are present.
  // When modifiers exist, residual tokens contribute optional scoring boosts instead of dropping valid hits.
  if (parsed.residualQuery && !hasLanguageOrIntent) {
    const entityBranch = buildEntityMatchBranch(
      parsed.residualQuery,
      parsed.residualTokens,
    );
    if (entityBranch) {
      constraints.push(entityBranch);
    }
  }

  if (constraints.length === 0) {
    return null;
  }

  const combinedConstraint =
    constraints.length === 1 ? constraints[0] : { $and: constraints };

  const hasModifiers =
    parsed.languages.length > 0 || Boolean(parsed.era) || intentBranches.length > 0;
  const directMatch =
    parsed.cleanedQuery && hasModifiers
      ? buildDirectTitleArtistMovieMatch(parsed.cleanedQuery)
      : null;

  const matchStage = directMatch
    ? { $or: [combinedConstraint, directMatch] }
    : combinedConstraint;

  const scoreComponents = [];

  // Score full cleanedQuery on title/artist/movie when modifiers could actually be part of a title
  if (parsed.residualQuery) {
    scoreComponents.push(
      ...buildEntityScoreExprs(parsed.residualQuery, parsed.residualTokens),
    );
  }
  if (
    parsed.cleanedQuery &&
    parsed.cleanedQuery !== parsed.residualQuery &&
    hasModifiers
  ) {
    const cleanedPattern = buildEntityRegexPattern(parsed.cleanedQuery);
    if (cleanedPattern) {
      const exactRegex = `^${cleanedPattern}$`;
      const prefixRegex = `^${cleanedPattern}`;
      const wordRegex = `(?:^|\\b)${cleanedPattern}(?:\\b|$)`;
      scoreComponents.push(
        stringFieldTierScore("$metadata.title", exactRegex, prefixRegex, wordRegex, {
          exact: 120,
          prefix: 90,
          contains: 40,
        }),
        stringFieldTierScore("$title", exactRegex, prefixRegex, wordRegex, {
          exact: 120,
          prefix: 90,
          contains: 40,
        }),
        stringFieldTierScore("$metadata.album_or_movie", exactRegex, prefixRegex, wordRegex, {
          exact: 110,
          prefix: 80,
          contains: 40,
        }),
      );
    }
  }

  if (parsed.languages.length > 0) {
    scoreComponents.push(buildLanguageScoreExpr(parsed.languages));
  }
  if (parsed.era) {
    scoreComponents.push(buildEraScoreExpr(parsed.era));
  }
  scoreComponents.push(...buildIntentScoreExprs(parsed));

  const safeComponents = scoreComponents.length ? scoreComponents : [0];

  const filteredStages = [
    { $match: matchStage },
    ...(groupStage ? [groupStage] : []),
    // Drop heavy lyrics and similar_tracks/similar_artists before scoring/sorting on Atlas M0
    { $project: SONG_WORKING_EXCLUDE_PROJECTION },
    {
      $addFields: {
        score:
          safeComponents.length === 1 ? safeComponents[0] : { $add: safeComponents },
      },
    },
    { $match: { score: { $gt: 0 } } },
  ];

  if (includeTotal) {
    return [
      ...filteredStages,
      {
        $facet: {
          docs: [
            { $sort: { score: -1, createdAt: -1, _id: 1 } },
            ...buildSearchTailStages(skip, fetchLimit),
          ],
          meta: [{ $count: "total" }],
        },
      },
    ];
  }

  return [
    ...filteredStages,
    { $sort: { score: -1, createdAt: -1, _id: 1 } },
    ...buildSearchTailStages(skip, fetchLimit),
  ];
}

function splitArtistField(artistStr) {
  if (!artistStr || typeof artistStr !== "string") return [];
  return artistStr
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s && s.toLowerCase() !== "unknown");
}

function recordCanonicalHit(map, value, weight) {
  if (!value || typeof value !== "string") return;
  const trimmed = value.trim();
  if (!trimmed) return;
  const key = trimmed.toLowerCase();
  const entry = map.get(key) || { value: trimmed, count: 0 };
  entry.count += weight;
  map.set(key, entry);
}

function pickBestCandidate(map) {
  let best = null;
  for (const entry of map.values()) {
    if (!best || entry.count > best.count) {
      best = entry;
    }
  }
  return best;
}

/**
 * Detects whether the query and matched songs correspond to a primary entity (artist, movie, or language).
 */
export function detectPrimaryEntity(parsed, songs) {
  if (!Array.isArray(songs) || songs.length === 0) {
    return null;
  }

  const candidatePhrase = parsed.residualQuery || "";
  const fullPhrase = parsed.cleanedQuery || "";
  const phrasesToCheck = Array.from(
    new Set([candidatePhrase, fullPhrase].filter(Boolean)),
  );

  // Only detect artist/movie when there is residual entity text or a full phrase not purely covered by intent/lang
  const shouldCheckArtistOrMovie =
    Boolean(candidatePhrase) ||
    (parsed.matchedIntents.length === 0 && parsed.languages.length === 0 && !parsed.era);

  if (shouldCheckArtistOrMovie && phrasesToCheck.length > 0) {
    const artistExactHits = new Map();
    const artistPrefixHits = new Map();
    const movieExactHits = new Map();
    const moviePrefixHits = new Map();

    const sample = songs.slice(0, 20);
    for (const phrase of phrasesToCheck) {
      const pattern = buildEntityRegexPattern(phrase);
      if (!pattern) continue;

      const exactRe = new RegExp(`^${pattern}$`, "i");
      const prefixRe = new RegExp(`^${pattern}`, "i");
      const phraseWeight = phrase === fullPhrase && fullPhrase !== candidatePhrase ? 1.2 : 1;

      for (const song of sample) {
        const artists = [
          ...(Array.isArray(song?.metadata?.artists) ? song.metadata.artists : []),
          ...splitArtistField(song?.artist),
          ...(Array.isArray(song?.metadata?.composers) ? song.metadata.composers : []),
        ];

        const seenArtistForSong = new Set();
        for (const artistName of artists) {
          const norm = String(artistName || "").trim();
          if (!norm || seenArtistForSong.has(norm.toLowerCase())) continue;
          seenArtistForSong.add(norm.toLowerCase());

          if (exactRe.test(norm)) {
            recordCanonicalHit(artistExactHits, norm, 2 * phraseWeight);
          } else if (prefixRe.test(norm)) {
            recordCanonicalHit(artistPrefixHits, norm, 1 * phraseWeight);
          }
        }

        const movie = song?.metadata?.album_or_movie;
        if (typeof movie === "string" && movie.trim()) {
          if (exactRe.test(movie.trim())) {
            recordCanonicalHit(movieExactHits, movie, 2 * phraseWeight);
          } else if (prefixRe.test(movie.trim())) {
            recordCanonicalHit(moviePrefixHits, movie, 1 * phraseWeight);
          }
        }
      }
    }

    const bestArtistExact = pickBestCandidate(artistExactHits);
    const bestMovieExact = pickBestCandidate(movieExactHits);

    if (bestArtistExact || bestMovieExact) {
      if (bestMovieExact && (!bestArtistExact || bestMovieExact.count > bestArtistExact.count)) {
        return { type: "movie", value: bestMovieExact.value };
      }
      if (bestArtistExact) {
        return { type: "artist", value: bestArtistExact.value };
      }
    }

    const bestArtistPrefix = pickBestCandidate(artistPrefixHits);
    const bestMoviePrefix = pickBestCandidate(moviePrefixHits);

    if (bestArtistPrefix || bestMoviePrefix) {
      if (bestMoviePrefix && (!bestArtistPrefix || bestMoviePrefix.count > bestArtistPrefix.count)) {
        return { type: "movie", value: bestMoviePrefix.value };
      }
      if (bestArtistPrefix) {
        return { type: "artist", value: bestArtistPrefix.value };
      }
    }
  }

  if (parsed.languages.length === 1 && !parsed.residualQuery) {
    return {
      type: "language",
      value: parsed.languages[0].name,
    };
  }

  return null;
}

function countRawPoolGroups(rawPool) {
  const counts = new Map();
  if (!Array.isArray(rawPool) || rawPool.length === 0) return counts;

  for (const song of rawPool) {
    const moods = Array.isArray(song?.metadata?.moods) ? song.metadata.moods : [];
    const activities = Array.isArray(song?.metadata?.activities)
      ? song.metadata.activities
      : [];
    const seenSlugs = new Set();
    for (const rawTag of [...moods, ...activities]) {
      if (typeof rawTag !== "string") continue;
      const trimmed = rawTag.trim().replace(/\s+/g, " ");
      if (!trimmed) continue;
      const id = slugify(trimmed);
      if (!id || id === "all" || seenSlugs.has(id)) continue;
      seenSlugs.add(id);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Builds deduplicated smart-playlist metadata (`{ id, label, count, hasMore, nextOffset, cover, songIds }`)
 * alongside a single deduplicated `groupSongs` pool so JSON responses do not repeat full songs.
 */
export function buildGroupedPlaylists(
  songs,
  { rawPool = null, allTotalCount = null, allHasMore = false, allNextOffset = null } = {},
) {
  if (!Array.isArray(songs) || songs.length === 0) {
    return {
      groupSongs: [],
      groupedPlaylists: [
        {
          id: "all",
          label: "All",
          count: 0,
          hasMore: false,
          nextOffset: null,
          cover: null,
          songIds: [],
        },
      ],
    };
  }

  const rawGroupCounts = countRawPoolGroups(rawPool);

  const groupSongs = [];
  const seenGroupSongIds = new Set();
  const groupMap = new Map();
  const allSongIds = [];
  const coverBySongId = new Map();

  for (const song of songs) {
    const rawId = song?._id ?? song?.id;
    const songId = rawId != null ? String(rawId) : "";
    if (!songId) continue;

    if (!seenGroupSongIds.has(songId)) {
      seenGroupSongIds.add(songId);
      groupSongs.push(song);
      allSongIds.push(songId);
      if (typeof song?.cover === "string" && song.cover.trim()) {
        coverBySongId.set(songId, song.cover.trim());
      }
    }

    const moods = Array.isArray(song?.metadata?.moods) ? song.metadata.moods : [];
    const activities = Array.isArray(song?.metadata?.activities)
      ? song.metadata.activities
      : [];

    const seenForSong = new Set();
    for (const rawTag of [...moods, ...activities]) {
      if (typeof rawTag !== "string") continue;
      const trimmed = rawTag.trim().replace(/\s+/g, " ");
      if (!trimmed) continue;

      const id = slugify(trimmed);
      if (!id || id === "all" || seenForSong.has(id)) continue;
      seenForSong.add(id);

      let group = groupMap.get(id);
      if (!group) {
        group = {
          id,
          label: toTitleCase(trimmed),
          songIds: [],
        };
        groupMap.set(id, group);
      }
      group.songIds.push(songId);
    }
  }

  const rawGroups = [
    {
      id: "all",
      label: "All",
      songIds: allSongIds,
    },
    ...Array.from(groupMap.values())
      .filter((group) => group.songIds.length >= 2)
      .sort((a, b) => {
        if (b.songIds.length !== a.songIds.length) {
          return b.songIds.length - a.songIds.length;
        }
        return a.label.localeCompare(b.label);
      }),
  ];

  const coverUsage = new Map();
  const groupedPlaylists = rawGroups.map((group) => {
    let chosenCover = null;
    let lowestUsage = Infinity;

    for (const songId of group.songIds) {
      const uri = coverBySongId.get(songId);
      if (!uri) continue;
      const usage = coverUsage.get(uri) ?? 0;
      if (usage < lowestUsage) {
        lowestUsage = usage;
        chosenCover = uri;
        if (usage === 0) break;
      }
    }

    if (chosenCover) {
      coverUsage.set(chosenCover, (coverUsage.get(chosenCover) ?? 0) + 1);
    }

    const isAllGroup = group.id === "all";
    const groupCount = isAllGroup
      ? typeof allTotalCount === "number"
        ? Math.max(allTotalCount, group.songIds.length)
        : group.songIds.length
      : group.songIds.length;
    const groupHasMore = Boolean(allHasMore);
    const groupNextOffset = groupHasMore
      ? isAllGroup
        ? typeof allNextOffset === "number"
          ? allNextOffset
          : Array.isArray(rawPool)
            ? rawPool.length
            : group.songIds.length
        : (rawGroupCounts.get(group.id) ?? group.songIds.length)
      : null;

    return {
      id: group.id,
      label: group.label,
      count: groupCount,
      hasMore: groupHasMore,
      nextOffset: groupNextOffset,
      cover: chosenCover,
      songIds: group.songIds,
    };
  });

  return { groupSongs, groupedPlaylists };
}

function isAtlasSearchUnavailableError(err) {
  const code = err?.code;
  const codeName = String(err?.codeName || "");
  const msg = String(err?.message || "");
  return (
    code === 291 ||
    code === 31082 ||
    code === 40324 ||
    code === 6050300 ||
    codeName === "IndexNotFound" ||
    /\$search|SEARCH_META|mongot|index.*not.*(found|ready)|not indexed|autocomplete|token|search index|unrecognized pipeline stage/i.test(
      msg,
    )
  );
}

function logSmartSearchRequest({
  query,
  engine,
  parsed,
  count,
  totalCount,
  ms,
  cached = false,
}) {
  const logPayload = {
    q: query,
    engine,
    languages: parsed.languages.map((l) => l.name),
    intents: parsed.matchedIntents,
    count,
    ...(typeof totalCount === "number" ? { totalCount } : {}),
    ms,
    ...(cached ? { cached: true } : {}),
  };
  if (count === 0 || ms > 300) {
    console.warn("[smartSearch]", JSON.stringify(logPayload));
  } else {
    console.info("[smartSearch]", JSON.stringify(logPayload));
  }
}

export function createSmartSearchHandler({ model = musicModel } = {}) {
  const searchCache = createTtlLruCache({
    maxEntries: 150,
    ttlMs: 3 * 60 * 1000,
  });

  return async (req, res) => {
    try {
      const rawQuery = Array.isArray(req.query.q)
        ? req.query.q.join(" ")
        : typeof req.query.q === "string"
          ? req.query.q
          : "";
      const requestedPage = Number.parseInt(req.query.page, 10);
      const page = Math.max(1, Number.isFinite(requestedPage) ? requestedPage : 1);
      const parsedOffset =
        req.query.offset !== undefined && req.query.offset !== ""
          ? Number.parseInt(req.query.offset, 10)
          : NaN;
      const explicitOffset =
        Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : null;
      const requestedLimit = Number.parseInt(req.query.limit, 10);
      const limit = Math.min(
        Math.max(Number.isFinite(requestedLimit) ? requestedLimit : 25, 1),
        100,
      );
      const group =
        typeof req.query.group === "string" && req.query.group.trim()
          ? req.query.group.trim().toLowerCase()
          : null;

      const parsed = parseSmartQuery(rawQuery);
      if (!parsed.cleanedQuery) {
        const emptyGroups = buildGroupedPlaylists([]);
        res.set("Cache-Control", "private, max-age=60, stale-while-revalidate=300");
        return res.json({
          songs: [],
          hasMore: false,
          nextPage: null,
          nextOffset: null,
          totalCount: 0,
          detectedEntity: null,
          groupSongs: emptyGroups.groupSongs,
          groupedPlaylists: emptyGroups.groupedPlaylists,
        });
      }

      const startedAt = Date.now();
      const normalizedCacheQuery = rawQuery.trim().replace(/\s+/g, " ").toLowerCase();
      const cacheKey = `${normalizedCacheQuery}|p=${page}|o=${explicitOffset ?? ""}|l=${limit}|g=${group || ""}`;
      const cachedEntry = searchCache.get(cacheKey);
      if (cachedEntry) {
        const cachedResponse = cachedEntry.payload ?? cachedEntry;
        const cachedEngine = cachedEntry.engine ?? "atlas";
        const elapsedMs = Date.now() - startedAt;
        logSmartSearchRequest({
          query: normalizedCacheQuery,
          engine: cachedEngine,
          parsed,
          count: cachedResponse.songs?.length ?? 0,
          totalCount: cachedResponse.totalCount,
          ms: elapsedMs,
          cached: true,
        });
        res.set("Cache-Control", "private, max-age=60, stale-while-revalidate=300");
        return res.json(cachedResponse);
      }

      const skip = explicitOffset !== null ? explicitOffset : (page - 1) * limit;
      const includeGroups = skip === 0 && (!group || group === "all");
      const groupPoolLimit = includeGroups ? 100 : 0;
      const windowLimit = includeGroups ? Math.max(limit, groupPoolLimit) : limit;
      const pipelineOptions = {
        limit,
        page,
        offset: skip,
        group,
        groupPoolLimit,
        includeTotal: true,
      };

      const atlasPipeline = buildAtlasSmartSearchPipeline(parsed, pipelineOptions);
      let engine = "regex";
      let rawSongs = [];
      let rawTotalCount = null;

      if (atlasPipeline) {
        try {
          const docs = await model.aggregate(atlasPipeline);
          engine = "atlas";
          if (docs.length > 0 && typeof docs[0]?._searchTotal === "number") {
            rawTotalCount = docs[0]._searchTotal;
          } else if (docs.length === 0 && skip === 0) {
            rawTotalCount = 0;
          }
          rawSongs = docs.map(({ _searchTotal, ...rest }) => rest);
        } catch (atlasErr) {
          if (!isAtlasSearchUnavailableError(atlasErr)) {
            throw atlasErr;
          }
          console.warn(
            "Atlas $search unavailable, falling back to regex pipeline:",
            atlasErr?.message || atlasErr,
          );
        }
      }

      if (engine !== "atlas") {
        const fallbackPipeline = buildSmartSearchPipeline(parsed, pipelineOptions);
        if (fallbackPipeline) {
          const aggResult = await model.aggregate(fallbackPipeline);
          const facetRow = aggResult?.[0] || {};
          rawSongs = Array.isArray(facetRow.docs) ? facetRow.docs : [];
          const metaTotal = facetRow.meta?.[0]?.total;
          rawTotalCount =
            typeof metaTotal === "number"
              ? metaTotal
              : skip === 0
                ? rawSongs.length
                : null;
        }
      }

      const hasMoreRaw = rawSongs.length > windowLimit;
      const windowRaw = hasMoreRaw ? rawSongs.slice(0, windowLimit) : rawSongs;
      const rankedWindow = dedupeAndRankSearchSongs(windowRaw);

      const songs = rankedWindow.slice(0, limit);
      const groupPool = includeGroups ? rankedWindow.slice(0, groupPoolLimit) : [];
      const hasMore = includeGroups
        ? rankedWindow.length > limit || hasMoreRaw
        : hasMoreRaw;
      const nextPage = hasMore ? page + 1 : null;
      const allHasMore = includeGroups ? hasMoreRaw : hasMore;
      const nextOffset = allHasMore ? skip + windowRaw.length : null;
      const totalCount =
        skip === 0 && !hasMoreRaw
          ? rankedWindow.length
          : typeof rawTotalCount === "number" && Number.isFinite(rawTotalCount)
            ? Math.max(rawTotalCount, rankedWindow.length)
            : null;

      const detectedEntity = includeGroups
        ? detectPrimaryEntity(parsed, groupPool.length ? groupPool : songs)
        : null;
      const { groupSongs, groupedPlaylists } = includeGroups
        ? buildGroupedPlaylists(groupPool.length ? groupPool : songs, {
            rawPool: windowRaw,
            allTotalCount: totalCount,
            allHasMore,
            allNextOffset: nextOffset,
          })
        : { groupSongs: [], groupedPlaylists: [] };

      const payload = {
        songs,
        hasMore,
        nextPage,
        nextOffset,
        totalCount,
        detectedEntity,
        groupSongs,
        groupedPlaylists,
      };
      searchCache.set(cacheKey, { payload, engine });

      const elapsedMs = Date.now() - startedAt;
      logSmartSearchRequest({
        query: normalizedCacheQuery,
        engine,
        parsed,
        count: songs.length,
        totalCount,
        ms: elapsedMs,
      });

      res.set("Cache-Control", "private, max-age=60, stale-while-revalidate=300");
      return res.json(payload);
    } catch (error) {
      console.error("Smart search error:", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  };
}

export default createSmartSearchHandler();
