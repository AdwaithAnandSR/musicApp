import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import test from "node:test";
import express from "express";
import mongoose from "mongoose";

import musicModel from "../models/musics.js";
import indexRoutes from "../routes/index.routes.js";
import cleanText from "../utils/clearTitle.js";
import {
  LIGHTWEIGHT_SONG_PROJECT,
  LIGHTWEIGHT_SONG_SELECT,
  SONG_WORKING_EXCLUDE_PROJECTION,
  buildEntityRegexPattern,
  getSongLanguageMatchers,
} from "../utils/songSearchHelpers.js";
import {
  buildGroupedPlaylists,
  buildSmartSearchPipeline,
  createSmartSearchHandler,
  detectPrimaryEntity,
  parseSmartQuery,
} from "../handlers/smartSearch.js";
import {
  areSameCanonicalSong,
  buildBackfillPipeline,
  buildSimilarTrackCandidates,
  createSuggestNextHandler,
  dedupeSuggestedSongs,
  extractCanonicalSongInfo,
  scoreSimilarTrackMatch,
} from "../handlers/suggestNext.js";

function makeObjectId(n) {
  return new mongoose.Types.ObjectId(String(n).padStart(24, "0"));
}

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

test("musics model defines pruned B-tree indexes for non-$search queries", () => {
  const indexes = musicModel.schema.indexes();
  const hasField = (field) =>
    indexes.some(([spec]) => Object.prototype.hasOwnProperty.call(spec, field));

  assert.equal(hasField("createdAt"), true);
  assert.equal(hasField("stableRandom"), true);
  assert.equal(hasField("artist"), true);
  assert.equal(hasField("lang"), true);
  assert.equal(hasField("metadata.language"), true);
  assert.equal(hasField("metadata.track_type"), true);
});

test("index.routes.js registers GET /api/search/smart and GET /api/songs/:id/suggest-next", () => {
  const routeLayers = indexRoutes.stack.filter((layer) => layer.route);
  const paths = routeLayers.map((layer) => ({
    path: layer.route.path,
    methods: layer.route.methods,
  }));

  assert.equal(
    paths.some((r) => r.path === "/api/search/smart" && r.methods.get),
    true,
  );
  assert.equal(
    paths.some((r) => r.path === "/api/songs/:id/suggest-next" && r.methods.get),
    true,
  );
});

test("clearTitle handles normal titles, noise words, non-strings, and unencoded % safely", () => {
  assert.equal(cleanText("Vennilave_Vennilave - 4K Audio Lyrics"), "Vennilave Vennilave");
  assert.equal(cleanText("100% Love (Official Video)"), "100% Love Official");
  assert.equal(cleanText(""), "");
  assert.equal(cleanText(null), "");
});

test("parseSmartQuery strips filler words and normalizes intents, languages, and eras", () => {
  const driving = parseSmartQuery("driving");
  assert.equal(driving.residualQuery, "");
  assert.ok(driving.activityTerms.includes("driving"));
  assert.ok(driving.activityTerms.includes("roadtrip"));
  assert.ok(driving.moodTerms.includes("upbeat"));

  const sleeping = parseSmartQuery("sleeping music");
  assert.equal(sleeping.cleanedQuery, "sleeping");
  assert.equal(sleeping.residualQuery, "");
  assert.ok(sleeping.activityTerms.includes("bedtime"));
  assert.ok(sleeping.moodTerms.includes("calm"));
  assert.ok(sleeping.moodTerms.includes("sleep"));
  assert.deepEqual(sleeping.timeOfDay, ["Late Night", "Evening"]);

  const night = parseSmartQuery("night hits");
  assert.equal(night.cleanedQuery, "night");
  assert.ok(night.moodTerms.includes("bedtime"));
  assert.ok(night.moodTerms.includes("calm"));

  const morning = parseSmartQuery("songs for morning");
  assert.equal(morning.residualQuery, "");
  assert.deepEqual(morning.timeOfDay, ["Morning"]);
  assert.ok(morning.activityTerms.includes("morning"));

  const malClassic = parseSmartQuery("Malayalam classic");
  assert.equal(malClassic.languages[0].name, "Malayalam");
  assert.equal(malClassic.languages[0].code, "ml");
  assert.equal(malClassic.era.type, "classic");
  assert.equal(malClassic.residualQuery, "");

  const movie = parseSmartQuery("Premam songs");
  assert.equal(movie.cleanedQuery, "Premam");
  assert.equal(movie.residualQuery, "Premam");

  const artist = parseSmartQuery("Arijit Singh hits");
  assert.equal(artist.cleanedQuery, "Arijit Singh");
  assert.equal(artist.residualQuery, "Arijit Singh");

  const arMal = parseSmartQuery("AR Rahman Malayalam tracks");
  assert.equal(arMal.languages[0].name, "Malayalam");
  assert.equal(arMal.residualQuery, "AR Rahman");
  assert.match("A.R. Rahman", new RegExp(buildEntityRegexPattern(arMal.residualQuery), "i"));

  const emptyFiller = parseSmartQuery("songs hits music");
  assert.equal(emptyFiller.cleanedQuery, "");
});

test("buildSmartSearchPipeline produces valid weighted stages and safe numeric/array guards", () => {
  const parsedClassic = parseSmartQuery("Malayalam classic");
  const pipeline = buildSmartSearchPipeline(parsedClassic, 25);
  assert.ok(Array.isArray(pipeline));
  assert.equal(pipeline[0].$match.$or[0].$and.length, 2);

  // Verify heavy fields are excluded BEFORE $sort, $limit immediately follows $sort (Top-K), and lightweight projection is final
  const serialized = JSON.stringify(pipeline);
  assert.ok(serialized.includes('"$isNumber":"$metadata.release_year"'));
  assert.ok(serialized.includes('"$isArray"'));
  assert.ok(serialized.includes('"onError":""'));
  assert.equal(serialized.includes('"$toString"'), false);
  const projectIndex = pipeline.findIndex((s) => s.$project);
  const sortIndex = pipeline.findIndex((s) => s.$sort);
  assert.ok(projectIndex > 0 && projectIndex < sortIndex);
  assert.deepEqual(pipeline[projectIndex].$project, SONG_WORKING_EXCLUDE_PROJECTION);
  assert.equal(sortIndex + 1, pipeline.length - 2);
  assert.equal(pipeline.at(-2).$limit, 25);
  assert.deepEqual(pipeline.at(-1).$project, {
    ...LIGHTWEIGHT_SONG_PROJECT,
    score: 1,
  });
  assert.equal(pipeline.some((s) => Boolean(s.$facet)), false);

  const parsedDriving = parseSmartQuery("driving");
  const drivingPipeline = buildSmartSearchPipeline(parsedDriving, 50);
  assert.ok(JSON.stringify(drivingPipeline).includes("roadtrip"));
  assert.ok(JSON.stringify(drivingPipeline).includes("perceived_tempo"));
});

test("detectPrimaryEntity identifies artist, movie, language, or null accurately", () => {
  const artistParsed = parseSmartQuery("Arijit Singh songs");
  const artistSongs = [
    { _id: "1", artist: "Arijit Singh", metadata: { artists: ["Arijit Singh"], album_or_movie: "Aashiqui 2" } },
    { _id: "2", artist: "Arijit Singh, Shreya Ghoshal", metadata: { artists: ["Arijit Singh", "Shreya Ghoshal"] } },
  ];
  assert.deepEqual(detectPrimaryEntity(artistParsed, artistSongs), {
    type: "artist",
    value: "Arijit Singh",
  });

  const movieParsed = parseSmartQuery("Premam songs");
  const movieSongs = [
    { _id: "3", artist: "Vijay Yesudas", metadata: { artists: ["Vijay Yesudas"], album_or_movie: "Premam" } },
    { _id: "4", artist: "Vineeth Sreenivasan", metadata: { artists: ["Vineeth Sreenivasan"], album_or_movie: "Premam" } },
  ];
  assert.deepEqual(detectPrimaryEntity(movieParsed, movieSongs), {
    type: "movie",
    value: "Premam",
  });

  const nightMovieParsed = parseSmartQuery("Kumbalangi Nights");
  const nightMovieSongs = [
    { _id: "5", metadata: { album_or_movie: "Kumbalangi Nights", artists: ["Sushin Shyam"] } },
  ];
  assert.deepEqual(detectPrimaryEntity(nightMovieParsed, nightMovieSongs), {
    type: "movie",
    value: "Kumbalangi Nights",
  });

  const langParsed = parseSmartQuery("Malayalam classic");
  assert.deepEqual(detectPrimaryEntity(langParsed, [{ _id: "6", metadata: { language: "Malayalam" } }]), {
    type: "language",
    value: "Malayalam",
  });

  const moodParsed = parseSmartQuery("driving");
  assert.equal(detectPrimaryEntity(moodParsed, [{ _id: "7", metadata: { activities: ["Driving"] } }]), null);
});

test("buildGroupedPlaylists creates All first and mood/activity groups >= 2 sorted descending", () => {
  const s1 = { _id: "1", title: "S1", metadata: { moods: ["Romantic", "Calm"], activities: ["Bedtime"] } };
  const s2 = { _id: "2", title: "S2", metadata: { moods: ["romantic"], activities: ["Driving", "Bedtime"] } };
  const s3 = { _id: "3", title: "S3", metadata: { moods: ["Romantic"], activities: ["Driving", "Driving"] } };
  const s4 = { _id: "4", title: "S4", metadata: { moods: ["Dance"], activities: ["RareTag"] } };

  const { groupedPlaylists: playlists } = buildGroupedPlaylists([s1, s2, s3, s4]);

  assert.equal(playlists[0].id, "all");
  assert.equal(playlists[0].label, "All");
  assert.equal(playlists[0].count, 4);

  assert.deepEqual(
    playlists.slice(1).map((p) => ({ id: p.id, label: p.label, count: p.count })),
    [
      { id: "romantic", label: "Romantic", count: 3 },
      { id: "bedtime", label: "Bedtime", count: 2 },
      { id: "driving", label: "Driving", count: 2 },
    ],
  );
  // Ensure S3 isn't duplicated inside Driving
  const drivingGroup = playlists.find((p) => p.id === "driving");
  assert.equal(drivingGroup.count, 2);
  assert.equal(drivingGroup.songIds.length, 2);
});

test("suggestNext normalizes similarTracks via clearTitle and scores matches properly", () => {
  const { entries, uniqueNormalized } = buildSimilarTrackCandidates([
    "Uyire - A.R. Rahman",
    "Munbe Vaa (Sillunu Oru Kaadhal)",
    "4K Audio Lyrics",
    "100% Love",
  ]);

  assert.equal(entries.length, 3);
  assert.ok(uniqueNormalized.includes("Uyire"));
  assert.ok(uniqueNormalized.includes("Munbe Vaa"));
  assert.ok(uniqueNormalized.includes("100% Love"));

  const exactMetaDoc = { title: "Uyire Song Bombay", metadata: { title: "Uyire" } };
  const prefixTitleDoc = { title: "Munbe Vaa Sillunu Oru Kaadhal Full Song", metadata: {} };
  const unrelatedDoc = { title: "Random Song", metadata: { title: "Random Song" } };

  assert.ok(scoreSimilarTrackMatch(exactMetaDoc, entries).score >= 88);
  assert.ok(scoreSimilarTrackMatch(prefixTitleDoc, entries).score >= 60);
  assert.equal(scoreSimilarTrackMatch(unrelatedDoc, entries).score, 0);
});

test("buildBackfillPipeline enforces same language + overlapping moods/activities/genres", () => {
  const target = {
    _id: makeObjectId(1),
    metadata: {
      language: "Malayalam",
      moods: ["Romantic", "Calm"],
      activities: ["Driving"],
      genre: "Film Score",
      sub_genres: ["Melody"],
    },
  };
  const pipeline = buildBackfillPipeline(target, [makeObjectId(1), makeObjectId(2)], 7);
  assert.ok(Array.isArray(pipeline));
  assert.equal(pipeline[0].$match._id.$nin.length, 2);
  assert.equal(pipeline[0].$match.$and.length, 2);
  const projectIdx = pipeline.findIndex((s) => s.$project);
  const sortIdx = pipeline.findIndex((s) => s.$sort);
  assert.ok(projectIdx > 0 && projectIdx < sortIdx);
  assert.deepEqual(pipeline[projectIdx].$project, SONG_WORKING_EXCLUDE_PROJECTION);
  assert.equal(sortIdx + 1, pipeline.length - 2);
  assert.equal(pipeline.at(-2).$limit, 7);
  assert.deepEqual(pipeline.at(-1).$project, {
    ...LIGHTWEIGHT_SONG_PROJECT,
    score: 1,
  });

  const langMatcher = getSongLanguageMatchers({ lang: "ml" });
  assert.equal(langMatcher.names[0], "Malayalam");
});

test("HTTP integration: GET /api/search/smart returns songs, detectedEntity, and groupedPlaylists", async () => {
  const sampleSongs = [
    { _id: "s1", title: "Malare", metadata: { album_or_movie: "Premam", moods: ["Romantic", "Calm"], activities: ["Driving"] } },
    { _id: "s2", title: "Aluva Puzha", metadata: { album_or_movie: "Premam", moods: ["Romantic"], activities: ["Driving"] } },
    { _id: "s3", title: "Scene Contra", metadata: { album_or_movie: "Premam", moods: ["Energetic"], activities: ["Dance"] } },
  ];

  let capturedPipeline = null;
  const mockModel = {
    aggregate: async (pipeline) => {
      capturedPipeline = pipeline;
      return sampleSongs;
    },
  };

  const app = express();
  app.get("/api/search/smart", createSmartSearchHandler({ model: mockModel }));

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/search/smart?q=Premam%20songs`);
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.ok(capturedPipeline);
    assert.equal(body.songs.length, 3);
    assert.deepEqual(body.detectedEntity, { type: "movie", value: "Premam" });
    assert.equal(body.groupedPlaylists[0].id, "all");
    assert.equal(body.groupedPlaylists[0].count, 3);
    assert.deepEqual(
      body.groupedPlaylists.slice(1).map((g) => g.id),
      ["driving", "romantic"],
    );

    assert.equal(body.hasMore, false);
    assert.equal(body.nextPage, null);

    const emptyRes = await fetch(`${baseUrl}/api/search/smart?q=songs`);
    assert.equal(emptyRes.status, 200);
    const emptyBody = await emptyRes.json();
    assert.deepEqual(emptyBody.songs, []);
    assert.equal(emptyBody.hasMore, false);
    assert.equal(emptyBody.nextPage, null);
    assert.equal(emptyBody.detectedEntity, null);
    assert.equal(emptyBody.groupedPlaylists[0].id, "all");
    assert.equal(emptyBody.groupedPlaylists[0].count, 0);
  });
});

test("HTTP integration: GET /api/search/smart supports page/limit pagination, Top-K groupPool, and group filter", async () => {
  const allDocs = Array.from({ length: 6 }, (_, i) => ({
    _id: `s${i + 1}`,
    title: `Track ${i + 1}`,
    metadata: { moods: i % 2 === 0 ? ["Romantic"] : ["Energetic"], activities: ["Driving"] },
  }));

  const capturedPipelines = [];
  const mockModel = {
    aggregate: async (pipeline) => {
      capturedPipelines.push(pipeline);
      const skipStage = pipeline.find((s) => s.$skip !== undefined);
      if (!skipStage && !pipeline.some((s) => s.$match?.$or?.[0]?.["metadata.moods"])) {
        return allDocs;
      }
      return allDocs.slice(2, 4);
    },
  };

  const app = express();
  app.get("/api/search/smart", createSmartSearchHandler({ model: mockModel }));

  await withServer(app, async (baseUrl) => {
    const p1Res = await fetch(`${baseUrl}/api/search/smart?q=driving&page=1&limit=2`);
    const p1 = await p1Res.json();
    assert.equal(p1.songs.length, 2);
    assert.equal(p1.hasMore, true);
    assert.equal(p1.nextPage, 2);
    assert.equal(p1.groupedPlaylists[0].count, 6);
    assert.equal(capturedPipelines[0].some((s) => Boolean(s.$facet)), false);
    assert.equal(capturedPipelines[0].at(-2).$limit, 101);
    assert.deepEqual(capturedPipelines[0].at(-1).$project, {
      ...LIGHTWEIGHT_SONG_PROJECT,
      score: 1,
      _searchTotal: 1,
    });

    const p2Res = await fetch(`${baseUrl}/api/search/smart?q=driving&page=2&limit=2`);
    const p2 = await p2Res.json();
    assert.equal(p2.songs.length, 2);
    assert.equal(p2.hasMore, false);
    assert.equal(p2.nextPage, null);
    assert.equal(p2.groupedPlaylists.length, 0);
    assert.equal(
      capturedPipelines[1].find((s) => s.$skip !== undefined).$skip,
      2,
    );
    assert.equal(capturedPipelines[1].at(-2).$limit, 3);
    assert.deepEqual(capturedPipelines[1].at(-1).$project, {
      ...LIGHTWEIGHT_SONG_PROJECT,
      score: 1,
      _searchTotal: 1,
    });

    const groupRes = await fetch(`${baseUrl}/api/search/smart?q=driving&group=romantic&page=1&limit=2`);
    assert.equal(groupRes.status, 200);
    const groupPipeline = capturedPipelines[2];
    assert.ok(
      groupPipeline.some((s) => s.$match && s.$match.$or && s.$match.$or[0]["metadata.moods"]),
    );
  });
});

test("HTTP integration: GET /api/songs/:id/suggest-next matches similarTracks, excludes IDs, and backfills to 10", async () => {
  const targetId = makeObjectId(10);
  const excludedId = makeObjectId(20);
  const simMatchId1 = makeObjectId(30);
  const simMatchId2 = makeObjectId(31);

  const targetDoc = {
    _id: targetId,
    title: "Vennilave Vennilave",
    lang: "ta",
    metadata: {
      language: "Tamil",
      moods: ["Romantic", "Dreamy"],
      activities: ["Late Night Drive"],
      genre: "Melody",
      similar_tracks: [
        "Uyire - A.R. Rahman",
        "Munbe Vaa (Lyrics)",
        "Excluded Song",
      ],
    },
  };

  const dbDocs = [
    { _id: simMatchId1, title: "Uyire Song Bombay", metadata: { title: "Uyire" } },
    { _id: simMatchId2, title: "Munbe Vaa", metadata: { title: "Munbe Vaa" } },
  ];

  const backfillDocs = Array.from({ length: 8 }, (_, idx) => ({
    _id: makeObjectId(100 + idx),
    title: `Backfill Song ${idx + 1}`,
    metadata: { language: "Tamil", moods: ["Romantic"] },
  }));

  let capturedFindQuery = null;
  let capturedAggregatePipeline = null;

  const mockModel = {
    findById: (id) => ({
      select: () => ({
        lean: async () => (String(id) === String(targetId) ? targetDoc : null),
      }),
    }),
    find: (query) => {
      capturedFindQuery = query;
      return {
        select: () => ({
          limit: () => ({
            lean: async () => dbDocs,
          }),
        }),
      };
    },
    aggregate: async (pipeline) => {
      capturedAggregatePipeline = pipeline;
      return backfillDocs;
    },
  };

  const app = express();
  app.get("/api/songs/:id/suggest-next", createSuggestNextHandler({ model: mockModel }));

  await withServer(app, async (baseUrl) => {
    const badRes = await fetch(`${baseUrl}/api/songs/not-an-id/suggest-next`);
    assert.equal(badRes.status, 400);

    const missingRes = await fetch(`${baseUrl}/api/songs/${makeObjectId(999)}/suggest-next`);
    assert.equal(missingRes.status, 404);

    const res = await fetch(
      `${baseUrl}/api/songs/${targetId}/suggest-next?exclude=${excludedId},invalid-token`,
    );
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.songs.length, 10);
    assert.deepEqual(
      body.songs.slice(0, 2).map((s) => s.title),
      ["Munbe Vaa", "Uyire Song Bombay"],
    );

    // Verify target and excludedId were passed to find $nin
    const findNin = capturedFindQuery._id.$nin.map(String);
    assert.ok(findNin.includes(String(targetId)));
    assert.ok(findNin.includes(String(excludedId)));

    // Verify target, excludedId, and matched similarTrack IDs were passed to backfill $nin, and limit is 8
    const backfillMatch = capturedAggregatePipeline[0].$match;
    const backfillNin = backfillMatch._id.$nin.map(String);
    assert.ok(backfillNin.includes(String(targetId)));
    assert.ok(backfillNin.includes(String(excludedId)));
    assert.ok(backfillNin.includes(String(simMatchId1)));
    assert.ok(backfillNin.includes(String(simMatchId2)));
    assert.equal(
      capturedAggregatePipeline.find((s) => s.$limit !== undefined).$limit,
      8,
    );
  });
});

test("HTTP integration: suggest-next skips backfill when >= 10 similarTracks match", async () => {
  const targetId = makeObjectId(50);
  const similarTracks = Array.from({ length: 12 }, (_, i) => `Track ${i + 1}`);
  const targetDoc = {
    _id: targetId,
    title: "Target",
    metadata: { similar_tracks: similarTracks },
  };
  const dbDocs = Array.from({ length: 12 }, (_, i) => ({
    _id: makeObjectId(200 + i),
    title: `Track ${i + 1}`,
    metadata: { title: `Track ${i + 1}` },
  }));

  let backfillCalled = false;
  const mockModel = {
    findById: () => ({
      select: () => ({
        lean: async () => targetDoc,
      }),
    }),
    find: () => ({
      select: () => ({
        limit: () => ({
          lean: async () => dbDocs,
        }),
      }),
    }),
    aggregate: async () => {
      backfillCalled = true;
      return [];
    },
  };

  const app = express();
  app.get("/api/songs/:id/suggest-next", createSuggestNextHandler({ model: mockModel }));

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/songs/${targetId}/suggest-next`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.songs.length, 10);
    assert.equal(backfillCalled, false);
  });
});

function getPathValue(obj, dotPath) {
  return dotPath.split(".").reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
}

function matchesMongoCondition(doc, cond) {
  if (!cond || typeof cond !== "object") return true;
  if (cond.$and && !cond.$and.every((sub) => matchesMongoCondition(doc, sub))) {
    return false;
  }
  if (cond.$or && !cond.$or.some((sub) => matchesMongoCondition(doc, sub))) {
    return false;
  }

  for (const [field, expected] of Object.entries(cond)) {
    if (field === "$and" || field === "$or") continue;
    const val = getPathValue(doc, field);
    const values = Array.isArray(val) ? val : [val];

    if (expected instanceof RegExp) {
      if (!values.some((v) => typeof v === "string" && expected.test(v))) return false;
      continue;
    }
    if (expected && typeof expected === "object") {
      if (expected.$in) {
        const hit = expected.$in.some((item) =>
          item instanceof RegExp
            ? values.some((v) => typeof v === "string" && item.test(v))
            : values.includes(item),
        );
        if (!hit) return false;
        continue;
      }
      if (expected.$nin) {
        const hit = expected.$nin.some((item) => values.some((v) => String(v) === String(item)));
        if (hit) return false;
        continue;
      }
      if (expected.$gte !== undefined || expected.$lte !== undefined) {
        const hit = values.some(
          (v) =>
            typeof v === "number" &&
            (expected.$gte === undefined || v >= expected.$gte) &&
            (expected.$lte === undefined || v <= expected.$lte),
        );
        if (!hit) return false;
        continue;
      }
    }
    if (!values.includes(expected)) return false;
  }
  return true;
}

test("$match stages accurately filter realistic catalog documents for smart search and backfill", () => {
  const catalog = [
    {
      _id: makeObjectId(1),
      title: "Nee Oru Puzhayay Thilakkam Evergreen Malayalam",
      lang: "ml",
      metadata: {
        title: "Nee Oru Puzhayay",
        album_or_movie: "Thilakkam",
        language: "Malayalam",
        release_year: 2003,
        decade: "2000s",
        moods: ["Nostalgic", "Calm"],
        activities: ["Sleeping"],
        best_time_of_day: ["Late Night"],
        perceived_tempo: "Slow",
      },
    },
    {
      _id: makeObjectId(2),
      title: "Pacha Parishkari Malayalam Rap 2024",
      lang: "ml",
      metadata: {
        title: "Pacha Parishkari",
        language: "Malayalam",
        release_year: 2024,
        decade: "2020s",
        moods: ["Energetic", "Upbeat"],
        activities: ["Driving", "Party"],
        perceived_tempo: "Upbeat",
      },
    },
    {
      _id: makeObjectId(3),
      title: "Lag Ja Gale Old Hindi Classic",
      lang: "hi",
      metadata: {
        title: "Lag Ja Gale",
        language: "Hindi",
        release_year: 1964,
        decade: "1960s",
        moods: ["Romantic", "Nostalgic"],
        activities: ["Bedtime"],
        best_time_of_day: ["Late Night"],
      },
    },
    {
      _id: makeObjectId(4),
      title: "Tum Hi Ho",
      artist: "Arijit Singh",
      lang: "hi",
      metadata: {
        title: "Tum Hi Ho",
        artists: ["Arijit Singh"],
        album_or_movie: "Aashiqui 2",
        language: "Hindi",
        release_year: 2013,
        decade: "2010s",
        moods: ["Romantic"],
        activities: ["Driving"],
      },
    },
  ];

  const malClassicMatch = buildSmartSearchPipeline(parseSmartQuery("Malayalam classic"), 10)[0].$match;
  assert.deepEqual(
    catalog.filter((d) => matchesMongoCondition(d, malClassicMatch)).map((d) => d.metadata.title),
    ["Nee Oru Puzhayay"],
  );

  const sleepingMatch = buildSmartSearchPipeline(parseSmartQuery("sleeping"), 10)[0].$match;
  assert.deepEqual(
    catalog.filter((d) => matchesMongoCondition(d, sleepingMatch)).map((d) => d.metadata.title),
    ["Nee Oru Puzhayay", "Lag Ja Gale"],
  );

  const drivingMatch = buildSmartSearchPipeline(parseSmartQuery("driving"), 10)[0].$match;
  assert.deepEqual(
    catalog.filter((d) => matchesMongoCondition(d, drivingMatch)).map((d) => d.metadata.title),
    ["Pacha Parishkari", "Tum Hi Ho"],
  );

  const arijitMatch = buildSmartSearchPipeline(parseSmartQuery("Arijit Singh songs"), 10)[0].$match;
  assert.deepEqual(
    catalog.filter((d) => matchesMongoCondition(d, arijitMatch)).map((d) => d.metadata.title),
    ["Tum Hi Ho"],
  );

  const backfillMatch = buildBackfillPipeline(catalog[2], [catalog[2]._id], 10)[0].$match;
  assert.deepEqual(
    catalog.filter((d) => matchesMongoCondition(d, backfillMatch)).map((d) => d.metadata.title),
    ["Tum Hi Ho"],
  );
});

test("lightweight projection parity includes lockscreen/UI metadata and excludes heavy fields", () => {
  const selectFields = LIGHTWEIGHT_SONG_SELECT.split(" ");
  assert.ok(selectFields.includes("colors"));
  assert.deepEqual(
    selectFields.filter((f) => f !== "colors"),
    Object.keys(LIGHTWEIGHT_SONG_PROJECT),
  );
  for (const field of Object.keys(LIGHTWEIGHT_SONG_PROJECT)) {
    assert.equal(LIGHTWEIGHT_SONG_PROJECT[field], 1);
  }

  // Required lockscreen (audioEngine.js) and UI metadata fields
  for (const requiredField of [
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
  ]) {
    assert.ok(selectFields.includes(requiredField), `Expected ${requiredField} in lightweight select`);
  }

  // Heavy fields must remain excluded
  for (const heavyField of [
    "lyrics",
    "lyricsAsText",
    "metadata.similar_tracks",
    "metadata.similarTracks",
    "metadata.similar_artists",
    "metadata.semantic_summary",
  ]) {
    assert.equal(selectFields.includes(heavyField), false, `Unexpected heavy field ${heavyField}`);
    assert.equal(LIGHTWEIGHT_SONG_PROJECT[heavyField], undefined);
  }
});

test("suggest-next applies lightweight projection, strips internal original_title, and handles legacy/null metadata", async () => {
  const targetId = makeObjectId(71);
  const simMatchId = makeObjectId(72);
  const nullMetaId = makeObjectId(73);
  const undefMetaId = makeObjectId(74);
  const partialMetaId = makeObjectId(75);

  const targetDoc = {
    _id: targetId,
    title: "Harimuraleeravam",
    lang: "ml",
    metadata: {
      language: "Malayalam",
      moods: ["Classical"],
      similar_tracks: ["Devasabhathalam"],
    },
  };

  let capturedSelectArg = null;
  const mockModel = {
    findById: () => ({
      select: () => ({
        lean: async () => targetDoc,
      }),
    }),
    find: () => ({
      select: (sel) => {
        capturedSelectArg = sel;
        return {
          limit: () => ({
            lean: async () => [
              {
                _id: simMatchId,
                title: "Devasabhathalam",
                metadata: {
                  title: "Devasabhathalam",
                  original_title: "Devasabhathalam (His Highness Abdullah)",
                  artists: ["K.J. Yesudas"],
                  album_or_movie: "His Highness Abdullah",
                },
              },
            ],
          }),
        };
      },
    }),
    aggregate: async () => [
      { _id: nullMetaId, title: "Legacy Null Meta Song", metadata: null },
      { _id: undefMetaId, title: "Legacy Missing Meta Song" },
      {
        _id: partialMetaId,
        title: "Partial Meta Song",
        metadata: { artists: ["K.S. Chithra"] },
      },
    ],
  };

  const app = express();
  app.get("/api/songs/:id/suggest-next", createSuggestNextHandler({ model: mockModel }));

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/songs/${targetId}/suggest-next`);
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.deepEqual(capturedSelectArg, {
      ...LIGHTWEIGHT_SONG_PROJECT,
      "metadata.original_title": 1,
    });

    assert.equal(body.songs.length, 4);
    assert.equal(body.songs[0].metadata.original_title, undefined);
    assert.equal(body.songs[0].metadata.album_or_movie, "His Highness Abdullah");
    assert.equal(body.songs[1].metadata, null);
    assert.equal("metadata" in body.songs[2], false);
    assert.deepEqual(body.songs[3].metadata, { artists: ["K.S. Chithra"] });
  });
});

test("Home and Playlist song endpoints use shared LIGHTWEIGHT_SONG_* projections", () => {
  const routesSource = fs.readFileSync(
    new URL("../routes/index.routes.js", import.meta.url),
    "utf8",
  );
  const smartSearchSource = fs.readFileSync(
    new URL("../handlers/smartSearch.js", import.meta.url),
    "utf8",
  );
  const playlistSongsSource = fs.readFileSync(
    new URL("../handlers/playlists/songs.playlist.js", import.meta.url),
    "utf8",
  );

  assert.match(routesSource, /\.select\(LIGHTWEIGHT_SONG_SELECT\)/);
  assert.match(smartSearchSource, /\.\.\.LIGHTWEIGHT_SONG_PROJECT,\s*score:\s*1/);
  assert.match(smartSearchSource, /\$project:\s*projectStage/);
  assert.ok(
    playlistSongsSource.includes("LIGHTWEIGHT_SONG_SELECT") &&
      playlistSongsSource.includes(".select(MUSIC_SELECT_FIELDS)"),
  );
});

test("suggest-next deduplicates multi-channel song duplicates, excludes target canonical copy, and keeps variants", () => {
  const target = {
    _id: makeObjectId(300),
    title: "Enna Solla Pogirai (Official Audio)",
    metadata: { title: "Enna Solla Pogirai", album_or_movie: "Kandukondain Kandukondain" },
  };

  // Different IDs & messy channel titles for the same song ("Malare"), plus another variant ("Unplugged"),
  // plus a canonical duplicate of target itself, plus a distinct track from the same movie ("Aluva Puzha").
  const dupTargetUpload = {
    _id: makeObjectId(301),
    title: "Enna Solla Pogirai | Tamil Video Song 4K",
    cover: "https://img/target-dup.jpg",
    metadata: { title: "Enna Solla Pogirai", album_or_movie: "Kandukondain Kandukondain" },
  };
  const malareLowQuality = {
    _id: makeObjectId(302),
    title: "Malare 8D Bass Boosted WhatsApp Status",
    cover: "",
    synced: false,
    duration: 315,
    metadata: null,
  };
  const malareBestCopy = {
    _id: makeObjectId(303),
    title: "Malare | Premam Official Video Song | Muzik247",
    cover: "https://img/malare.jpg",
    videoUrl: "https://vid/malare.mp4",
    synced: true,
    duration: 314,
    metadata: {
      title: "Malare",
      artists: ["Vijay Yesudas"],
      album_or_movie: "Premam",
    },
  };
  const malareThirdChannel = {
    _id: makeObjectId(304),
    title: "Malare Ninne Song - Premam Lyrics",
    cover: "https://img/malare2.jpg",
    synced: false,
    duration: 313,
    metadata: {
      title: "Malare",
      artists: ["Vijay Yesudas"],
      album_or_movie: "Premam",
    },
  };
  const malareUnplugged = {
    _id: makeObjectId(305),
    title: "Malare (Unplugged Version)",
    cover: "https://img/malare-unplugged.jpg",
    duration: 240,
    metadata: {
      title: "Malare Unplugged",
      artists: ["Vijay Yesudas"],
      album_or_movie: "Premam",
    },
  };
  const aluvaPuzha = {
    _id: makeObjectId(306),
    title: "Aluva Puzha",
    cover: "https://img/aluva.jpg",
    metadata: {
      title: "Aluva Puzha",
      artists: ["Vineeth Sreenivasan"],
      album_or_movie: "Premam",
    },
  };

  assert.equal(
    areSameCanonicalSong(
      extractCanonicalSongInfo(malareBestCopy),
      extractCanonicalSongInfo(malareThirdChannel),
    ),
    true,
  );
  assert.equal(
    areSameCanonicalSong(
      extractCanonicalSongInfo(malareBestCopy),
      extractCanonicalSongInfo(malareUnplugged),
    ),
    false,
  );

  const unique = dedupeSuggestedSongs(
    [
      { doc: dupTargetUpload, score: 100, index: 0 },
      { doc: malareLowQuality, score: 90, index: 1 },
      { doc: malareThirdChannel, score: 85, index: 2 },
      { doc: malareBestCopy, score: 74, index: 3 },
      { doc: malareUnplugged, score: 70, index: 4 },
      { doc: aluvaPuzha, score: 65, index: 5 },
    ],
    { targetSong: target },
  );

  // Target duplicate dropped; 3 Malare uploads collapsed to malareBestCopy while preserving rank; variant + distinct song kept
  assert.deepEqual(
    unique.map((d) => String(d._id)),
    [
      String(malareBestCopy._id),
      String(malareUnplugged._id),
      String(aluvaPuzha._id),
    ],
  );
});

test("HTTP integration: suggest-next dedupes similarTracks & backfill and fetches overflow to fill limit", async () => {
  const targetId = makeObjectId(400);
  const targetDoc = {
    _id: targetId,
    title: "Seed Song",
    lang: "ml",
    metadata: {
      language: "Malayalam",
      moods: ["Romantic"],
      similar_tracks: ["Uyire", "Different Track"],
    },
  };

  const uyireSpam = {
    _id: makeObjectId(401),
    title: "Uyire Bass Boosted 8D Status",
    metadata: { title: "Uyire" },
  };
  const uyireClean = {
    _id: makeObjectId(402),
    title: "Uyire Official",
    cover: "https://img/uyire.jpg",
    synced: true,
    metadata: { title: "Uyire", artists: ["Hariharan"], album_or_movie: "Bombay" },
  };

  const backfillBatch1 = [
    { _id: makeObjectId(403), title: "Backfill A | Channel 1", cover: "https://img/a.jpg", synced: true, metadata: { title: "Backfill A" } },
    { _id: makeObjectId(404), title: "Backfill A Official Audio", metadata: { title: "Backfill A" } },
    { _id: makeObjectId(405), title: "Backfill B", cover: "https://img/b.jpg", metadata: { title: "Backfill B" } },
  ];
  const backfillBatch2 = [
    { _id: makeObjectId(406), title: "Backfill C", cover: "https://img/c.jpg", metadata: { title: "Backfill C" } },
  ];

  let aggCall = 0;
  const mockModel = {
    findById: () => ({ select: () => ({ lean: async () => targetDoc }) }),
    find: () => ({
      select: () => ({
        limit: () => ({ lean: async () => [uyireSpam, uyireClean] }),
      }),
    }),
    aggregate: async () => {
      aggCall += 1;
      return aggCall === 1 ? backfillBatch1 : backfillBatch2;
    },
  };

  const app = express();
  app.get("/api/songs/:id/suggest-next", createSuggestNextHandler({ model: mockModel }));

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/songs/${targetId}/suggest-next?limit=4`);
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(aggCall, 2);
    assert.deepEqual(
      body.songs.map((s) => String(s._id)),
      [
        String(uyireClean._id),
        String(makeObjectId(403)),
        String(makeObjectId(405)),
        String(makeObjectId(406)),
      ],
    );
  });
});
