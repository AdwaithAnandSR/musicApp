import cleanText from "./clearTitle.js";

export const LIGHTWEIGHT_METADATA_FIELDS = [
  "metadata.title",
  "metadata.artists",
  "metadata.composers",
  "metadata.album_or_movie",
  "metadata.language",
  "metadata.release_year",
  "metadata.decade",
  "metadata.genre",
  "metadata.sub_genres",
  "metadata.moods",
  "metadata.activities",
];

export const LIGHTWEIGHT_SONG_FIELDS = [
  "_id",
  "title",
  "url",
  "videoUrl",
  "cover",
  "duration",
  "artist",
  "ytId",
  "synced",
  "lang",
  "isFav",
  "favAt",
  "colors",
  "stableRandom",
  "createdAt",
  ...LIGHTWEIGHT_METADATA_FIELDS,
];

export const LIGHTWEIGHT_SONG_SELECT = LIGHTWEIGHT_SONG_FIELDS.join(" ");

// Search rows & carousels do not consume the 12-key `colors` map;
// Now Playing resolves colors lazily via `useTrackTheme` for the active track only.
export const SEARCH_SONG_FIELDS = LIGHTWEIGHT_SONG_FIELDS.filter(
  (field) => field !== "colors",
);

export const LIGHTWEIGHT_SONG_PROJECT = Object.fromEntries(
  SEARCH_SONG_FIELDS.map((field) => [field, 1]),
);

export const SONG_EXCLUDE_PROJECTION = {
  lyrics: 0,
  lyricsAsText: 0,
};

export const SONG_WORKING_EXCLUDE_PROJECTION = {
  lyrics: 0,
  lyricsAsText: 0,
  colors: 0,
  "metadata.similar_tracks": 0,
  "metadata.similarTracks": 0,
  "metadata.similar_artists": 0,
};

export const LANGUAGE_DEFS = [
  {
    name: "Malayalam",
    code: "ml",
    aliases: ["malayalam", "mollywood", "mallu"],
  },
  {
    name: "Tamil",
    code: "ta",
    aliases: ["tamil", "kollywood"],
  },
  {
    name: "Hindi",
    code: "hi",
    aliases: ["hindi", "bollywood"],
  },
  {
    name: "Telugu",
    code: "te",
    aliases: ["telugu", "tollywood"],
  },
  {
    name: "Kannada",
    code: "kn",
    aliases: ["kannada", "sandalwood"],
  },
  {
    name: "Punjabi",
    code: "pa",
    aliases: ["punjabi"],
  },
  {
    name: "Bengali",
    code: "bn",
    aliases: ["bengali", "bangla"],
  },
  {
    name: "English",
    code: "en",
    aliases: ["english"],
  },
  {
    name: "Spanish",
    code: "es",
    aliases: ["spanish", "latin"],
  },
  {
    name: "Korean",
    code: "ko",
    aliases: ["korean", "kpop", "k-pop"],
  },
  {
    name: "Arabic",
    code: "ar",
    aliases: ["arabic"],
  },
];

const LANGUAGE_BY_KEY = new Map();
for (const def of LANGUAGE_DEFS) {
  LANGUAGE_BY_KEY.set(def.name.toLowerCase(), def);
  LANGUAGE_BY_KEY.set(def.code.toLowerCase(), def);
  for (const alias of def.aliases) {
    LANGUAGE_BY_KEY.set(alias.toLowerCase(), def);
  }
}

export function escapeRegex(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toPhoneticToken(token) {
  if (!token || !/[a-z]/.test(token)) return token;
  return token
    .replace(/aa/g, "a")
    .replace(/(?:ee|ea)/g, "i")
    .replace(/oo/g, "u")
    .replace(/dh/g, "d")
    .replace(/th/g, "t")
    .replace(/bh/g, "b")
    .replace(/ph/g, "f")
    .replace(/sh/g, "s")
    .replace(/w/g, "v")
    .replace(/([a-z])\1+/g, "$1");
}

/**
 * Normalizes text by lowercasing and stripping punctuation while preserving Unicode letters/numbers,
 * then appends compact initial tokens and a Romanized Indic phonetic skeleton.
 */
export function buildSearchSkeleton(text) {
  const raw = Array.isArray(text)
    ? text.filter(Boolean).join(" ")
    : String(text || "");
  const normalized = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return "";

  const baseTokens = normalized.split(" ").filter(Boolean);
  const output = [];
  const seen = new Set();
  const pushUnique = (tok) => {
    if (tok && !seen.has(tok)) {
      seen.add(tok);
      output.push(tok);
    }
  };

  for (const tok of baseTokens) {
    pushUnique(tok);
  }

  for (let i = 0; i < baseTokens.length; i += 1) {
    if (/^[a-z]$/.test(baseTokens[i])) {
      let j = i;
      let combined = "";
      while (j < baseTokens.length && j - i < 3 && /^[a-z]$/.test(baseTokens[j])) {
        combined += baseTokens[j];
        j += 1;
      }
      if (combined.length >= 2) {
        pushUnique(combined);
      }
      i = j - 1;
    }
  }

  for (const tok of baseTokens) {
    pushUnique(toPhoneticToken(tok));
  }

  return output.join(" ");
}

/**
 * Computes pre-normalized title and artist search fields for a song document.
 */
export function buildSongSearchFields(doc = {}) {
  const meta =
    doc?.metadata && typeof doc.metadata === "object" ? doc.metadata : {};
  const titleParts = [doc?.title, meta.title, meta.original_title];

  const artistParts = [
    doc?.artist,
    ...(Array.isArray(meta.artists) ? meta.artists : []),
    ...(Array.isArray(meta.composers) ? meta.composers : []),
  ].filter(
    (val) =>
      typeof val === "string" &&
      val.trim() &&
      val.trim().toLowerCase() !== "unknown",
  );

  return {
    searchNormalizedTitle: buildSearchSkeleton(titleParts),
    searchNormalizedArtists: buildSearchSkeleton(artistParts),
  };
}

export function toTitleCase(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .replace(/(^|[\s\-_/])\w/g, (char) => char.toUpperCase());
}

export function slugify(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Builds a regex string matching flexible separators between words (spaces, dots, hyphens).
 */
export function buildFlexibleSpaceRegex(phrase) {
  const words = String(phrase || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "";
  return words.map(escapeRegex).join("[\\s.\\-_,|]+");
}

/**
 * Builds a regex pattern that also matches dotted/spaced initials like "AR Rahman" <-> "A.R. Rahman".
 */
export function buildEntityRegexPattern(phrase) {
  const clean = String(phrase || "").trim();
  if (!clean) return "";

  const baseFlex = buildFlexibleSpaceRegex(clean);
  const words = clean.split(/\s+/).filter(Boolean);
  const variants = [baseFlex];

  // Handle compact initials like "AR Rahman" -> "A.R. Rahman" / "A R Rahman"
  if (words.length >= 2) {
    const firstClean = words[0].replace(/\./g, "");
    if (firstClean.length >= 2 && firstClean.length <= 3 && /^[a-zA-Z]+$/.test(firstClean)) {
      const initialPattern = firstClean.split("").map(escapeRegex).join("[.\\s]*");
      const restPattern = words.slice(1).map(escapeRegex).join("[\\s.\\-_]+");
      variants.push(`${initialPattern}[.\\s]+${restPattern}`);
    }
  }

  // Handle dotted initials like "A.R. Rahman" -> "AR Rahman"
  const dotStripped = clean.replace(/\./g, " ").replace(/\s+/g, " ").trim();
  if (dotStripped !== clean) {
    const compact = clean.replace(/\./g, "").replace(/\s+/g, " ").trim();
    if (compact) variants.push(buildFlexibleSpaceRegex(compact));
    variants.push(buildFlexibleSpaceRegex(dotStripped));
  }

  const unique = Array.from(new Set(variants.filter(Boolean)));
  return unique.length === 1 ? unique[0] : `(?:${unique.join("|")})`;
}

export function resolveLanguageDef(value) {
  if (!value || typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  if (!key || key === "unknown") return null;
  return LANGUAGE_BY_KEY.get(key) || null;
}

export function getSongLanguageMatchers(song) {
  const rawLangName = song?.metadata?.language;
  const rawLangCode = song?.lang;

  const def = resolveLanguageDef(rawLangName) || resolveLanguageDef(rawLangCode);
  if (def) {
    return {
      names: [def.name],
      codes: [def.code],
      nameRegex: new RegExp(`^${escapeRegex(def.name)}$`, "i"),
      regionRegex: new RegExp(
        def.aliases.map(escapeRegex).join("|"),
        "i",
      ),
    };
  }

  if (rawLangName && rawLangName.trim() && rawLangName.trim().toLowerCase() !== "unknown") {
    const trimmed = rawLangName.trim();
    return {
      names: [trimmed],
      codes: rawLangCode ? [rawLangCode.trim().toLowerCase()] : [],
      nameRegex: new RegExp(`^${escapeRegex(trimmed)}$`, "i"),
      regionRegex: null,
    };
  }

  if (rawLangCode && rawLangCode.trim()) {
    return {
      names: [],
      codes: [rawLangCode.trim().toLowerCase()],
      nameRegex: null,
      regionRegex: null,
    };
  }

  return null;
}

/**
 * Ensures an aggregation field is treated as an array even if legacy/dirty data stored a scalar string.
 */
export function safeArrayExpr(fieldPath) {
  return {
    $cond: [
      { $isArray: fieldPath },
      fieldPath,
      {
        $cond: [
          {
            $and: [
              { $ne: [fieldPath, null] },
              { $eq: [{ $type: fieldPath }, "string"] },
            ],
          },
          [fieldPath],
          [],
        ],
      },
    ],
  };
}

export function safeStringExpr(expr) {
  return {
    $cond: [
      { $eq: [{ $type: expr }, "string"] },
      expr,
      {
        $convert: {
          input: expr,
          to: "string",
          onError: "",
          onNull: "",
        },
      },
    ],
  };
}

export function safeRegexMatchExpr(expr, regexPattern) {
  return {
    $regexMatch: {
      input: safeStringExpr(expr),
      regex: regexPattern,
      options: "i",
    },
  };
}

export function arrayMatchCountExpr(fieldPath, regexPattern) {
  if (!regexPattern) return 0;
  return {
    $size: {
      $filter: {
        input: safeArrayExpr(fieldPath),
        as: "item",
        cond: {
          $regexMatch: {
            input: { $trim: { input: safeStringExpr("$$item") } },
            regex: regexPattern,
            options: "i",
          },
        },
      },
    },
  };
}

export function isNumberInRangeExpr(fieldPath, min, max) {
  const checks = [{ $isNumber: fieldPath }];
  if (min !== undefined && min !== null) {
    checks.push({ $gte: [fieldPath, min] });
  }
  if (max !== undefined && max !== null) {
    checks.push({ $lte: [fieldPath, max] });
  }
  return { $and: checks };
}

const VERSION_TOKEN_PATTERNS = [
  { tag: "remix", re: /\b(?:remix|mix)\b/i },
  { tag: "unplugged", re: /\bunplugged\b/i },
  { tag: "reprise", re: /\breprise\b/i },
  { tag: "lofi", re: /\b(?:lo-?fi|slowed(?:\s*(?:\+|&|and)?\s*reverb)?)\b/i },
  { tag: "acoustic", re: /\bacoustic\b/i },
  { tag: "instrumental", re: /\binstrumental\b/i },
  { tag: "karaoke", re: /\bkaraoke\b/i },
  { tag: "mashup", re: /\bmashup\b/i },
  { tag: "cover", re: /\bcover\b/i },
  { tag: "live", re: /\blive\b/i },
  { tag: "male", re: /\bmale\s+version\b/i },
  { tag: "female", re: /\bfemale\s+version\b/i },
  { tag: "sad", re: /\bsad\s+version\b/i },
];

const UPLOAD_NOISE_REGEX =
  /\b(?:official|video|audio|song|songs|full|lyrical|lyric|lyrics|jukebox|status|whatsapp|motion|poster|promo|teaser|trailer|hd|4k|8d|3d|2k|1080p|720p|320kbps|mp3|feat|ft|starring|music|bass|boosted|channel)\b/gi;

const SPAM_TITLE_PENALTY_REGEX =
  /\b(?:8d|bass|boosted|status|whatsapp|jukebox|promo|teaser|trailer)\b/i;

function extractVersionTag(...rawTexts) {
  const combined = rawTexts.filter((t) => typeof t === "string" && t.trim()).join(" ");
  if (!combined) return "";
  const tags = [];
  for (const { tag, re } of VERSION_TOKEN_PATTERNS) {
    if (re.test(combined)) tags.push(tag);
  }
  return tags.join("|");
}

function normalizeAlbumKey(album) {
  if (typeof album !== "string") return "";
  const cleaned = cleanText(album)
    .toLowerCase()
    .replace(/\b(?:from|soundtrack|ost|movie|film)\b/g, " ")
    .replace(/\b(?:19|20)\d{2}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned === "unknown") return "";
  return cleaned;
}

function extractArtistTokens(doc) {
  const set = new Set();
  const rawList = [
    ...(Array.isArray(doc?.metadata?.artists) ? doc.metadata.artists : []),
    ...(typeof doc?.artist === "string" ? doc.artist.split(/[,&/|]/) : []),
  ];
  for (const entry of rawList) {
    const cleaned = cleanText(String(entry || ""))
      .toLowerCase()
      .replace(/\./g, "")
      .trim();
    if (cleaned && cleaned !== "unknown") {
      set.add(cleaned);
    }
  }
  return set;
}

function normalizeCanonicalPhrase(raw, albumKey = "") {
  if (typeof raw !== "string" || !raw.trim()) return "";
  const stripped = cleanText(raw)
    .toLowerCase()
    .replace(UPLOAD_NOISE_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) return "";

  if (albumKey && albumKey.length >= 3 && stripped !== albumKey) {
    const albumWordsRe = new RegExp(`(?:^|\\s)${escapeRegex(albumKey)}(?:$|\\s)`, "g");
    const withoutAlbum = stripped.replace(albumWordsRe, " ").replace(/\s+/g, " ").trim();
    if (withoutAlbum.length >= 3) {
      return withoutAlbum;
    }
  }

  return stripped;
}

function addCandidateTitleVariants(outSet, rawTitle, albumKey, artistsSet) {
  if (typeof rawTitle !== "string" || !rawTitle.trim()) return;
  const trimmed = rawTitle.trim();

  // Strip bracketed upload clutter like "(Official Video)", "[From Premam]"
  const noParens = trimmed.replace(/\s*[\(\[][^\)\]]*[\)\]]\s*/g, " ").trim();
  for (const variant of [trimmed, noParens]) {
    const norm = normalizeCanonicalPhrase(variant, albumKey);
    if (norm.length >= 3) outSet.add(norm);
  }

  // Handle YouTube "Song Title | Movie | Channel" titles
  if (trimmed.includes("|")) {
    const pipeParts = trimmed.split("|").map((p) => p.trim()).filter(Boolean);
    for (const part of pipeParts.slice(0, 2)) {
      const partClean = normalizeCanonicalPhrase(part, albumKey);
      if (partClean.length >= 3 && partClean !== albumKey && !artistsSet.has(partClean)) {
        outSet.add(partClean);
      }
    }
  }

  // Handle "Song - Movie/Artist" dash-separated scraper titles
  const dashMatch = noParens.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch) {
    const leftClean = normalizeCanonicalPhrase(dashMatch[1], albumKey);
    const rightClean = normalizeCanonicalPhrase(dashMatch[2], albumKey);
    if (leftClean.length >= 3 && leftClean !== albumKey && !artistsSet.has(leftClean)) {
      outSet.add(leftClean);
    } else if (rightClean.length >= 3 && rightClean !== albumKey && !artistsSet.has(rightClean)) {
      outSet.add(rightClean);
    }
  }
}

export function extractCanonicalSongInfo(doc) {
  const albumKey = normalizeAlbumKey(doc?.metadata?.album_or_movie || "");
  const artists = extractArtistTokens(doc);
  const metaTitle = typeof doc?.metadata?.title === "string" ? doc.metadata.title : "";
  const rawTitle = typeof doc?.title === "string" ? doc.title : "";
  const origTitle =
    typeof doc?.metadata?.original_title === "string" ? doc.metadata.original_title : "";

  const versionTag = extractVersionTag(metaTitle, rawTitle, origTitle);
  const titleKeys = new Set();

  if (metaTitle) {
    const metaNorm = normalizeCanonicalPhrase(metaTitle, "");
    if (metaNorm.length >= 2) titleKeys.add(metaNorm);
  }
  addCandidateTitleVariants(titleKeys, rawTitle, albumKey, artists);

  if (titleKeys.size === 0) {
    const fallback = cleanText(metaTitle || rawTitle).toLowerCase().trim();
    if (fallback) titleKeys.add(fallback);
  }

  const duration =
    typeof doc?.duration === "number" && Number.isFinite(doc.duration) && doc.duration > 0
      ? doc.duration
      : null;

  return {
    titleKeys: Array.from(titleKeys),
    versionTag,
    albumKey,
    artists,
    duration,
  };
}

function setsOverlap(setA, setB) {
  if (!setA.size || !setB.size) return false;
  for (const val of setA) {
    if (setB.has(val)) return true;
  }
  return false;
}

export function areSameCanonicalSong(infoA, infoB) {
  if (!infoA || !infoB) return false;
  if (infoA.versionTag !== infoB.versionTag) return false;
  if (!infoA.titleKeys.length || !infoB.titleKeys.length) return false;

  const albumsConflict = Boolean(
    infoA.albumKey && infoB.albumKey && infoA.albumKey !== infoB.albumKey,
  );
  const sameAlbum = Boolean(
    infoA.albumKey && infoB.albumKey && infoA.albumKey === infoB.albumKey,
  );
  const artistsMatch = setsOverlap(infoA.artists, infoB.artists);
  const durationDiff =
    infoA.duration !== null && infoB.duration !== null
      ? Math.abs(infoA.duration - infoB.duration)
      : null;
  const closeDuration = durationDiff !== null && durationDiff <= 20;

  for (const keyA of infoA.titleKeys) {
    if (infoB.titleKeys.includes(keyA)) {
      if (albumsConflict && !artistsMatch && !closeDuration) {
        return false;
      }
      return true;
    }
  }

  const stronglyCorroborated = sameAlbum || (artistsMatch && closeDuration);
  if (!stronglyCorroborated) return false;

  for (const keyA of infoA.titleKeys) {
    if (keyA.length < 4) continue;
    for (const keyB of infoB.titleKeys) {
      if (keyB.length < 4) continue;
      if (keyB.startsWith(`${keyA} `) || keyA.startsWith(`${keyB} `)) {
        return true;
      }
    }
  }

  return false;
}

export function computeSongQualityScore(doc) {
  let score = 0;
  if (doc?.cover) score += 30;
  if (doc?.synced) score += 25;
  if (doc?.metadata?.title) score += 20;
  if (Array.isArray(doc?.metadata?.artists) && doc.metadata.artists.length > 0) score += 15;
  if (doc?.metadata?.album_or_movie) score += 15;
  if (doc?.videoUrl) score += 10;
  if (typeof doc?.duration === "number" && Number.isFinite(doc.duration) && doc.duration > 0) {
    score += 10;
  }
  const rawTitle = String(doc?.title || "");
  if (SPAM_TITLE_PENALTY_REGEX.test(rawTitle)) score -= 25;
  score += Math.max(0, 12 - Math.floor(rawTitle.length / 12));
  return score;
}

function stripOriginalTitle(doc) {
  if (doc?.metadata && "original_title" in doc.metadata) {
    const { original_title: _, ...restMetadata } = doc.metadata;
    return { ...doc, metadata: restMetadata };
  }
  return doc;
}

/**
 * Collapses duplicate DB entries representing the same song across channels,
 * excluding copies canonically identical to targetSong or alreadyAccepted,
 * keeping the single highest-quality candidate per canonical song.
 */
export function dedupeSuggestedSongs(
  items,
  { targetSong = null, alreadyAccepted = [], preserveOrder = false } = {},
) {
  const targetInfo = targetSong ? extractCanonicalSongInfo(targetSong) : null;
  const lockedInfos = alreadyAccepted.map((doc) => extractCanonicalSongInfo(doc));
  const groups = [];

  items.forEach((entry, position) => {
    const doc = entry?.doc || entry;
    if (!doc) return;
    const relevanceScore = Number.isFinite(entry?.score)
      ? entry.score
      : Number.isFinite(doc?.score)
        ? doc.score
        : 0;
    const matchIndex = Number.isFinite(entry?.index) ? entry.index : position;

    const info = extractCanonicalSongInfo(doc);
    if (targetInfo && areSameCanonicalSong(info, targetInfo)) return;
    if (lockedInfos.some((locked) => areSameCanonicalSong(info, locked))) return;

    const qualityScore = computeSongQualityScore(doc);
    const group = groups.find((g) => areSameCanonicalSong(info, g.info));

    if (!group) {
      groups.push({
        info,
        bestDoc: doc,
        bestQuality: qualityScore,
        bestRelevanceForPick: relevanceScore,
        maxRelevanceScore: relevanceScore,
        bestIndex: matchIndex,
        firstPosition: position,
      });
      return;
    }

    if (relevanceScore > group.maxRelevanceScore) {
      group.maxRelevanceScore = relevanceScore;
    }
    if (matchIndex < group.bestIndex) {
      group.bestIndex = matchIndex;
    }

    const isBetterCopy =
      qualityScore > group.bestQuality ||
      (qualityScore === group.bestQuality &&
        relevanceScore > group.bestRelevanceForPick);

    if (isBetterCopy) {
      group.info = info;
      group.bestDoc = doc;
      group.bestQuality = qualityScore;
      group.bestRelevanceForPick = relevanceScore;
    }
  });

  if (!preserveOrder) {
    groups.sort((a, b) => {
      if (b.maxRelevanceScore !== a.maxRelevanceScore) {
        return b.maxRelevanceScore - a.maxRelevanceScore;
      }
      if (a.bestIndex !== b.bestIndex) {
        return a.bestIndex - b.bestIndex;
      }
      return a.firstPosition - b.firstPosition;
    });
  }

  return groups.map((g) => stripOriginalTitle(g.bestDoc));
}

/**
 * Collapses duplicate uploads in smart-search results and blends relevance with track quality
 * so official/clean uploads outrank 8D, WhatsApp status, jukebox, and promo uploads
 * without overriding strong exact-title matches.
 */
export function dedupeAndRankSearchSongs(songs) {
  if (!Array.isArray(songs) || songs.length <= 1) {
    return Array.isArray(songs) ? songs : [];
  }

  const groups = [];
  for (let i = 0; i < songs.length; i += 1) {
    const doc = songs[i];
    if (!doc) continue;

    const relevanceScore = Number.isFinite(doc?.score) ? doc.score : 0;
    const qualityScore = computeSongQualityScore(doc);
    const info = extractCanonicalSongInfo(doc);
    const existing = groups.find((g) => areSameCanonicalSong(info, g.info));

    if (!existing) {
      groups.push({
        info,
        bestDoc: doc,
        bestQuality: qualityScore,
        bestRelevance: relevanceScore,
        maxRelevance: relevanceScore,
        firstPosition: i,
      });
      continue;
    }

    if (relevanceScore > existing.maxRelevance) {
      existing.maxRelevance = relevanceScore;
    }

    const isBetterCopy =
      qualityScore > existing.bestQuality ||
      (qualityScore === existing.bestQuality && relevanceScore > existing.bestRelevance);

    if (isBetterCopy) {
      existing.info = info;
      existing.bestDoc = doc;
      existing.bestQuality = qualityScore;
      existing.bestRelevance = relevanceScore;
    }
  }

  for (const group of groups) {
    // Reward clean/verified metadata modestly while penalizing 8D/status/promo uploads strongly.
    const qualityBoost =
      group.bestQuality < 0 ? group.bestQuality * 0.6 : group.bestQuality * 0.15;
    group.blendedScore = group.maxRelevance + qualityBoost;
  }

  groups.sort((a, b) => {
    if (b.blendedScore !== a.blendedScore) {
      return b.blendedScore - a.blendedScore;
    }
    if (b.maxRelevance !== a.maxRelevance) {
      return b.maxRelevance - a.maxRelevance;
    }
    return a.firstPosition - b.firstPosition;
  });

  return groups.map((group) => group.bestDoc);
}
