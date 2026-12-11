import mongoose from "mongoose";

import musicModel from "../models/musics.js";
import cleanText from "../utils/clearTitle.js";
import {
  LIGHTWEIGHT_SONG_PROJECT,
  SONG_EXCLUDE_PROJECTION,
  SONG_WORKING_EXCLUDE_PROJECTION,
  arrayMatchCountExpr,
  buildFlexibleSpaceRegex,
  escapeRegex,
  getSongLanguageMatchers,
  safeRegexMatchExpr,
} from "../utils/songSearchHelpers.js";

const DEFAULT_SUGGESTION_LIMIT = 10;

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

  // Fallback for very short titles (e.g. 1-2 chars)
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

  // 1. Exact shared canonical title key
  for (const keyA of infoA.titleKeys) {
    if (infoB.titleKeys.includes(keyA)) {
      if (albumsConflict && !artistsMatch && !closeDuration) {
        return false;
      }
      return true;
    }
  }

  // 2. Prefix/subset title match ONLY when corroborated by same album or shared artist + similar duration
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

function extractTitleVariants(rawTitle) {
  if (typeof rawTitle !== "string" || !rawTitle.trim()) {
    return null;
  }

  const trimmed = rawTitle.trim();
  const fullClean = cleanText(trimmed);

  // Extract base title before "- Artist" or "(Movie/Remix)" if present
  let headRaw = trimmed;
  let tailRaw = "";

  const dashMatch = trimmed.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch) {
    headRaw = dashMatch[1].trim();
    tailRaw = dashMatch[2].trim();
  }

  const parenStripped = headRaw
    .replace(/\s*[\(\[][^\)\]]*[\)\]]\s*/g, " ")
    .replace(/\s+(?:feat\.?|ft\.?|by)\s+.+$/i, "")
    .trim();

  const headClean = cleanText(parenStripped);
  const tailClean = tailRaw ? cleanText(tailRaw) : "";

  const allNormalized = Array.from(
    new Set(
      [fullClean, headClean, tailClean].filter(
        (candidate) => candidate && candidate.length >= 2,
      ),
    ),
  );

  if (allNormalized.length === 0) {
    return null;
  }

  return {
    raw: trimmed,
    fullClean: fullClean.length >= 2 ? fullClean : "",
    headClean: headClean.length >= 2 ? headClean : "",
    tailClean: tailClean.length >= 2 ? tailClean : "",
    allNormalized,
  };
}

/**
 * Normalizes raw similarTracks strings using server/utils/clearTitle.js.
 */
export function buildSimilarTrackCandidates(rawSimilarTracks) {
  if (!Array.isArray(rawSimilarTracks) || rawSimilarTracks.length === 0) {
    return { entries: [], uniqueNormalized: [] };
  }

  const entries = [];
  const uniqueSet = new Set();

  rawSimilarTracks.forEach((rawTitle, index) => {
    const parsed = extractTitleVariants(rawTitle);
    if (!parsed) return;
    entries.push({ ...parsed, index });
    for (const norm of parsed.allNormalized) {
      uniqueSet.add(norm);
    }
  });

  return {
    entries,
    uniqueNormalized: Array.from(uniqueSet),
  };
}

function buildSimilarTrackMongoQuery(uniqueNormalized, excludedObjectIds) {
  const exactStrings = [];
  const orConditions = [];

  for (const norm of uniqueNormalized) {
    exactStrings.push(norm);
    const flex = buildFlexibleSpaceRegex(norm);
    if (!flex) continue;

    const exactRe = new RegExp(`^${flex}$`, "i");
    orConditions.push(
      { "metadata.title": exactRe },
      { "metadata.original_title": exactRe },
      { title: exactRe },
    );

    if (norm.length >= 3) {
      const prefixRe = new RegExp(`^${flex}(?:\\b|$)`, "i");
      orConditions.push(
        { title: prefixRe },
        { "metadata.title": prefixRe },
      );
    }

    if (norm.length >= 5) {
      const containsRe = new RegExp(`\\b${flex}\\b`, "i");
      orConditions.push({ title: containsRe });
    }
  }

  if (exactStrings.length > 0) {
    orConditions.unshift(
      { "metadata.title": { $in: exactStrings } },
      { title: { $in: exactStrings } },
    );
  }

  return {
    _id: { $nin: excludedObjectIds },
    $or: orConditions,
  };
}

function matchesWordPhrase(haystack, needle) {
  if (!haystack || !needle) return false;
  const re = new RegExp(`\\b${escapeRegex(needle)}\\b`, "i");
  return re.test(haystack);
}

/**
 * Scores how accurately a DB song matches one of the normalized similarTracks entries.
 */
export function scoreSimilarTrackMatch(song, entries) {
  const songMetaTitle = cleanText(song?.metadata?.title || "");
  const songTitle = cleanText(song?.title || "");
  const songOrigTitle = cleanText(song?.metadata?.original_title || "");

  let bestScore = 0;
  let bestIndex = Number.MAX_SAFE_INTEGER;

  for (const entry of entries) {
    let score = 0;

    if (entry.fullClean) {
      if (songMetaTitle === entry.fullClean || songTitle === entry.fullClean) {
        score = 100;
      } else if (songOrigTitle === entry.fullClean) {
        score = 88;
      } else if (
        songTitle.startsWith(`${entry.fullClean} `) ||
        songMetaTitle.startsWith(`${entry.fullClean} `)
      ) {
        score = 74;
      } else if (
        entry.fullClean.length >= 5 &&
        (matchesWordPhrase(songTitle, entry.fullClean) ||
          matchesWordPhrase(songMetaTitle, entry.fullClean))
      ) {
        score = 52;
      }
    }

    if (score < 88 && entry.headClean && entry.headClean !== entry.fullClean) {
      if (songMetaTitle === entry.headClean || songTitle === entry.headClean) {
        score = Math.max(score, 88);
      } else if (songOrigTitle === entry.headClean) {
        score = Math.max(score, 80);
      } else if (
        songTitle.startsWith(`${entry.headClean} `) ||
        songMetaTitle.startsWith(`${entry.headClean} `)
      ) {
        score = Math.max(score, 66);
      } else if (
        entry.headClean.length >= 5 &&
        (matchesWordPhrase(songTitle, entry.headClean) ||
          matchesWordPhrase(songMetaTitle, entry.headClean))
      ) {
        score = Math.max(score, 48);
      }
    }

    if (score < 60 && entry.tailClean) {
      if (songMetaTitle === entry.tailClean || songTitle === entry.tailClean) {
        score = Math.max(score, 60);
      }
    }

    if (
      score > bestScore ||
      (score > 0 && score === bestScore && entry.index < bestIndex)
    ) {
      bestScore = score;
      bestIndex = entry.index;
    }
  }

  return { score: bestScore, index: bestIndex };
}

function toExactRegexArray(values) {
  return values
    .map((v) => String(v || "").trim())
    .filter(Boolean)
    .map((v) => new RegExp(`^${escapeRegex(v)}$`, "i"));
}

function toLowerUnique(values) {
  if (!Array.isArray(values)) return [];
  const out = [];
  const seen = new Set();
  for (const val of values) {
    if (typeof val !== "string") continue;
    const norm = val.trim().toLowerCase();
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

function exactAlternativesPattern(values) {
  if (!values.length) return "";
  return `^(?:${values.map(escapeRegex).join("|")})$`;
}

/**
 * Builds the MongoDB aggregation pipeline to backfill suggestions using similar metadata
 * (same language + overlapping moods/activities/genres, excluding excluded IDs).
 */
export function buildBackfillPipeline(targetSong, excludedObjectIds, limit) {
  if (limit <= 0) return null;

  const langMatchers = getSongLanguageMatchers(targetSong);
  const moods = toLowerUnique(targetSong?.metadata?.moods);
  const activities = toLowerUnique(targetSong?.metadata?.activities);
  const rawGenre =
    typeof targetSong?.metadata?.genre === "string"
      ? targetSong.metadata.genre.trim().toLowerCase()
      : "";
  const genre = rawGenre && rawGenre !== "unclassified" ? rawGenre : "";
  const subGenres = toLowerUnique(targetSong?.metadata?.sub_genres);
  const vibes = toLowerUnique(targetSong?.metadata?.vibe_descriptors);
  const themes = toLowerUnique(targetSong?.metadata?.lyrical_themes);
  const timeOfDay = toLowerUnique(targetSong?.metadata?.best_time_of_day);
  const tempo =
    typeof targetSong?.metadata?.perceived_tempo === "string"
      ? targetSong.metadata.perceived_tempo.trim()
      : "";
  const energy = Number.isFinite(targetSong?.metadata?.perceived_energy)
    ? targetSong.metadata.perceived_energy
    : null;

  const targetArtists = toLowerUnique([
    ...(Array.isArray(targetSong?.metadata?.artists) ? targetSong.metadata.artists : []),
    ...(Array.isArray(targetSong?.metadata?.similar_artists)
      ? targetSong.metadata.similar_artists
      : []),
    ...(typeof targetSong?.artist === "string" &&
    targetSong.artist.trim().toLowerCase() !== "unknown"
      ? targetSong.artist.split(",")
      : []),
  ]);

  let sameLanguageClause = null;
  if (langMatchers) {
    const langBranches = [];
    if (langMatchers.nameRegex) {
      langBranches.push({ "metadata.language": langMatchers.nameRegex });
    }
    if (langMatchers.codes.length) {
      langBranches.push({
        lang: { $in: toExactRegexArray(langMatchers.codes) },
      });
    }
    if (langMatchers.regionRegex) {
      langBranches.push({ "metadata.region_or_scene": langMatchers.regionRegex });
    }
    if (langBranches.length) {
      sameLanguageClause =
        langBranches.length === 1 ? langBranches[0] : { $or: langBranches };
    }
  }

  const overlapClauses = [];
  if (moods.length) {
    overlapClauses.push({ "metadata.moods": { $in: toExactRegexArray(moods) } });
  }
  if (activities.length) {
    overlapClauses.push({
      "metadata.activities": { $in: toExactRegexArray(activities) },
    });
  }
  if (genre) {
    const genreRe = new RegExp(`^${escapeRegex(genre)}$`, "i");
    overlapClauses.push(
      { "metadata.genre": genreRe },
      { "metadata.sub_genres": genreRe },
    );
  }
  if (subGenres.length) {
    const subRegexes = toExactRegexArray(subGenres);
    overlapClauses.push(
      { "metadata.sub_genres": { $in: subRegexes } },
      { "metadata.genre": { $in: subRegexes } },
    );
  }
  if (vibes.length) {
    overlapClauses.push({
      "metadata.vibe_descriptors": { $in: toExactRegexArray(vibes) },
    });
  }
  if (themes.length) {
    overlapClauses.push({
      "metadata.lyrical_themes": { $in: toExactRegexArray(themes) },
    });
  }

  const matchFilter = { _id: { $nin: excludedObjectIds } };
  if (sameLanguageClause && overlapClauses.length > 0) {
    matchFilter.$and = [sameLanguageClause, { $or: overlapClauses }];
  } else if (sameLanguageClause) {
    Object.assign(matchFilter, sameLanguageClause);
  } else if (overlapClauses.length > 0) {
    matchFilter.$or = overlapClauses;
  } else if (targetArtists.length > 0) {
    const artistRegexes = toExactRegexArray(targetArtists);
    matchFilter.$or = [
      { "metadata.artists": { $in: artistRegexes } },
      { artist: { $in: artistRegexes } },
    ];
  } else {
    return null;
  }

  const scoreComponents = [];

  if (sameLanguageClause) {
    const langConditions = [];
    if (langMatchers.names.length) {
      langConditions.push(
        safeRegexMatchExpr(
          "$metadata.language",
          exactAlternativesPattern(langMatchers.names),
        ),
      );
    }
    if (langMatchers.codes.length) {
      langConditions.push(
        safeRegexMatchExpr("$lang", exactAlternativesPattern(langMatchers.codes)),
      );
    }
    if (langConditions.length) {
      scoreComponents.push({
        $cond: [
          langConditions.length === 1 ? langConditions[0] : { $or: langConditions },
          35,
          0,
        ],
      });
    }
  }

  if (moods.length) {
    scoreComponents.push({
      $multiply: [20, arrayMatchCountExpr("$metadata.moods", exactAlternativesPattern(moods))],
    });
  }
  if (activities.length) {
    scoreComponents.push({
      $multiply: [
        20,
        arrayMatchCountExpr("$metadata.activities", exactAlternativesPattern(activities)),
      ],
    });
  }
  if (genre) {
    scoreComponents.push({
      $cond: [
        safeRegexMatchExpr("$metadata.genre", `^${escapeRegex(genre)}$`),
        18,
        0,
      ],
    });
  }
  if (subGenres.length) {
    scoreComponents.push({
      $multiply: [
        14,
        arrayMatchCountExpr(
          "$metadata.sub_genres",
          exactAlternativesPattern(subGenres),
        ),
      ],
    });
  }
  if (vibes.length) {
    scoreComponents.push({
      $multiply: [
        10,
        arrayMatchCountExpr("$metadata.vibe_descriptors", exactAlternativesPattern(vibes)),
      ],
    });
  }
  if (themes.length) {
    scoreComponents.push({
      $multiply: [
        8,
        arrayMatchCountExpr("$metadata.lyrical_themes", exactAlternativesPattern(themes)),
      ],
    });
  }
  if (timeOfDay.length) {
    scoreComponents.push({
      $multiply: [
        6,
        arrayMatchCountExpr(
          "$metadata.best_time_of_day",
          exactAlternativesPattern(timeOfDay),
        ),
      ],
    });
  }
  if (targetArtists.length) {
    scoreComponents.push({
      $cond: [
        {
          $gt: [
            arrayMatchCountExpr(
              "$metadata.artists",
              exactAlternativesPattern(targetArtists),
            ),
            0,
          ],
        },
        6,
        0,
      ],
    });
  }
  if (tempo) {
    scoreComponents.push({
      $cond: [
        safeRegexMatchExpr("$metadata.perceived_tempo", `^${escapeRegex(tempo)}$`),
        6,
        0,
      ],
    });
  }
  if (energy !== null) {
    scoreComponents.push({
      $cond: [
        {
          $and: [
            { $isNumber: "$metadata.perceived_energy" },
            {
              $lte: [
                { $abs: { $subtract: ["$metadata.perceived_energy", energy] } },
                2,
              ],
            },
          ],
        },
        5,
        0,
      ],
    });
  }

  // Fallback tie-breaker ensuring positive score if only safeArrayExpr/language matched
  if (scoreComponents.length === 0) {
    scoreComponents.push(1);
  }

  return [
    { $match: matchFilter },
    { $project: SONG_WORKING_EXCLUDE_PROJECTION },
    {
      $addFields: {
        score:
          scoreComponents.length === 1
            ? scoreComponents[0]
            : { $add: scoreComponents },
      },
    },
    { $sort: { score: -1, createdAt: -1, _id: 1 } },
    { $limit: limit },
    { $project: { ...LIGHTWEIGHT_SONG_PROJECT, score: 1 } },
  ];
}

function parseExcludedObjectIds(targetId, excludeQuery) {
  const excludedSet = new Set([String(targetId)]);

  const rawValues = Array.isArray(excludeQuery)
    ? excludeQuery
    : typeof excludeQuery === "string"
      ? [excludeQuery]
      : [];

  for (const raw of rawValues) {
    for (const part of String(raw).split(",")) {
      const trimmed = part.trim();
      if (trimmed && mongoose.Types.ObjectId.isValid(trimmed)) {
        excludedSet.add(new mongoose.Types.ObjectId(trimmed).toString());
      }
    }
  }

  return Array.from(excludedSet).map((hex) => new mongoose.Types.ObjectId(hex));
}

export function createSuggestNextHandler({ model = musicModel } = {}) {
  return async (req, res) => {
    try {
      const { id } = req.params;
      if (!id || !mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({ error: "Invalid song id" });
      }

      const requestedLimit = Number.parseInt(req.query.limit, 10);
      const limit = Math.min(
        Math.max(
          Number.isFinite(requestedLimit) ? requestedLimit : DEFAULT_SUGGESTION_LIMIT,
          1,
        ),
        50,
      );

      const targetSong = await model
        .findById(id)
        .select(SONG_EXCLUDE_PROJECTION)
        .lean();

      if (!targetSong) {
        return res.status(404).json({ error: "Song not found" });
      }

      const excludedObjectIds = parseExcludedObjectIds(targetSong._id || id, req.query.exclude);

      const rawSimilarTracks = [
        ...(Array.isArray(targetSong?.metadata?.similar_tracks)
          ? targetSong.metadata.similar_tracks
          : []),
        ...(Array.isArray(targetSong?.metadata?.similarTracks)
          ? targetSong.metadata.similarTracks
          : []),
        ...(Array.isArray(targetSong?.similarTracks) ? targetSong.similarTracks : []),
      ];

      const { entries, uniqueNormalized } = buildSimilarTrackCandidates(rawSimilarTracks);
      let similarMatches = [];
      const examinedBackfillIds = new Set(
        excludedObjectIds.map((objId) => String(objId)),
      );

      if (uniqueNormalized.length > 0) {
        const query = buildSimilarTrackMongoQuery(uniqueNormalized, excludedObjectIds);
        const candidates = await model
          .find(query)
          .select({ ...LIGHTWEIGHT_SONG_PROJECT, "metadata.original_title": 1 })
          .limit(50)
          .lean();

        const scored = [];
        const seenIds = new Set();

        for (const doc of candidates) {
          const docId = String(doc?._id || "");
          if (!docId || seenIds.has(docId)) continue;
          const { score, index } = scoreSimilarTrackMatch(doc, entries);
          if (score > 0) {
            seenIds.add(docId);
            examinedBackfillIds.add(docId);
            scored.push({ doc, score, index });
          }
        }

        const dedupedMatches = dedupeSuggestedSongs(scored, { targetSong });
        similarMatches = dedupedMatches.slice(0, limit);
      }

      const songs = [...similarMatches];

      const toObjectIds = (idSet) =>
        Array.from(idSet)
          .filter((songId) => songId && mongoose.Types.ObjectId.isValid(songId))
          .map((songId) => new mongoose.Types.ObjectId(songId));

      if (songs.length < limit) {
        const remaining = limit - songs.length;
        const backfillPipeline = buildBackfillPipeline(
          targetSong,
          toObjectIds(examinedBackfillIds),
          remaining,
        );

        if (backfillPipeline) {
          const backfilled = await model.aggregate(backfillPipeline);
          for (const doc of backfilled) {
            if (doc?._id) examinedBackfillIds.add(String(doc._id));
          }
          const uniqueBackfilled = dedupeSuggestedSongs(backfilled, {
            targetSong,
            alreadyAccepted: songs,
            preserveOrder: true,
          });
          songs.push(...uniqueBackfilled.slice(0, remaining));

          // If duplicate uploads compressed the first batch short of limit, fetch one overflow batch
          if (backfilled.length >= remaining && songs.length < limit) {
            const overflowRemaining = limit - songs.length;
            const overflowLimit = Math.min(overflowRemaining * 3, 40);
            const overflowPipeline = buildBackfillPipeline(
              targetSong,
              toObjectIds(examinedBackfillIds),
              overflowLimit,
            );
            if (overflowPipeline) {
              const overflowBackfilled = await model.aggregate(overflowPipeline);
              const uniqueOverflow = dedupeSuggestedSongs(overflowBackfilled, {
                targetSong,
                alreadyAccepted: songs,
                preserveOrder: true,
              });
              songs.push(...uniqueOverflow.slice(0, overflowRemaining));
            }
          }
        }
      }

      return res.json({ songs });
    } catch (error) {
      console.error("Suggest next error:", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  };
}

export default createSuggestNextHandler();
