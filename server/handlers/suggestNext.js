import mongoose from "mongoose";

import musicModel from "../models/musics.js";
import cleanText from "../utils/clearTitle.js";
import {
  LIGHTWEIGHT_SONG_PROJECT,
  SONG_EXCLUDE_PROJECTION,
  SONG_WORKING_EXCLUDE_PROJECTION,
  areSameCanonicalSong,
  arrayMatchCountExpr,
  buildFlexibleSpaceRegex,
  computeSongQualityScore,
  dedupeSuggestedSongs,
  escapeRegex,
  extractCanonicalSongInfo,
  getSongLanguageMatchers,
  safeRegexMatchExpr,
} from "../utils/songSearchHelpers.js";

export {
  areSameCanonicalSong,
  computeSongQualityScore,
  dedupeSuggestedSongs,
  extractCanonicalSongInfo,
};

const DEFAULT_SUGGESTION_LIMIT = 10;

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
