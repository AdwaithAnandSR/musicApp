import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { loadPlayerModule } from "../player/helpers/loadPlayerModule.mjs";
import * as playlistUtils from "../../src/utils/playlistUtils.js";
import {
  QUICK_SEARCH_CHIPS,
  assignDistinctGroupCovers,
  buildVirtualPlaylistPayload,
  formatDetectedEntityLabel,
  formatSongCountLabel,
  getGroupCover,
  shuffleSongsWithSeed,
} from "../../src/utils/smartSearchUtils.js";

const controllerPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../src/controllers/search.controller.js",
);

const loadSearchController = async (mockResponseData) => {
  const calls = [];
  const module = await loadPlayerModule(controllerPath, {
    "@services/axios": {
      default: {
        get: async (url, config) => {
          calls.push({ url, config });
          return { data: mockResponseData };
        },
      },
    },
    "@utils/playlistUtils.js": playlistUtils,
  });
  return { searchSongs: module.default, calls };
};

test("searchSongs calls GET /api/search/smart with pagination/group and normalizes songs & groupedPlaylists", async () => {
  const { searchSongs, calls } = await loadSearchController({
    songs: [{ _id: "1", title: "Malare", cover: "https://img/1.jpg", url: "https://a/1.mp3" }],
    hasMore: true,
    nextPage: 2,
    detectedEntity: { type: "movie", value: "Premam" },
    groupedPlaylists: [
      {
        id: "all",
        label: "All",
        songs: [{ _id: "1", title: "Malare", cover: "https://img/1.jpg", url: "https://a/1.mp3" }],
      },
      {
        id: "romantic",
        label: "Romantic",
        songs: [
          { _id: "1", title: "Malare", cover: "https://img/1.jpg", url: "https://a/1.mp3" },
          { _id: "2", title: "Aluva Puzha", url: "https://a/2.mp3" },
        ],
      },
    ],
  });

  const controller = new AbortController();
  const result = await searchSongs({
    query: "  Premam songs  ",
    page: 2,
    limit: 30,
    group: "romantic",
    signal: controller.signal,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/search/smart");
  assert.equal(calls[0].config.params.q, "Premam songs");
  assert.equal(calls[0].config.params.page, 2);
  assert.equal(calls[0].config.params.limit, 30);
  assert.equal(calls[0].config.params.group, "romantic");
  assert.equal(calls[0].config.signal, controller.signal);

  assert.equal(result.songs[0].id, "1");
  assert.equal(result.songs[0].artwork, "https://img/1.jpg");
  assert.equal(result.hasMore, true);
  assert.equal(result.nextPage, 2);
  assert.equal(result.detectedEntity.type, "movie");
  assert.equal(result.detectedEntity.value, "Premam");
  assert.equal(result.groupedPlaylists.length, 2);
  assert.equal(result.groupedPlaylists[1].songs[1].id, "2");

  const emptyResult = await searchSongs({ query: "   " });
  assert.equal(emptyResult.songs.length, 0);
  assert.equal(emptyResult.hasMore, false);
  assert.equal(emptyResult.nextPage, null);
  assert.equal(emptyResult.detectedEntity, null);
  assert.equal(emptyResult.groupedPlaylists.length, 0);
  assert.equal(calls.length, 1);
});

test("smartSearchUtils resolves covers, counts, entity labels, virtual playlists, and deterministic shuffle", () => {
  for (const expectedChip of [
    "Driving",
    "Romantic",
    "Malayalam Classic",
    "Sleeping",
    "Morning",
  ]) {
    assert.ok(QUICK_SEARCH_CHIPS.includes(expectedChip));
  }

  assert.equal(
    getGroupCover({ songs: [{ _id: "1" }, { _id: "2", cover: "https://c/2.jpg" }] }),
    "https://c/2.jpg",
  );
  assert.equal(getGroupCover({ songs: [{ _id: "1" }] }), null);

  assert.equal(formatSongCountLabel(0), "0 songs");
  assert.equal(formatSongCountLabel(1), "1 song");
  assert.equal(formatSongCountLabel(12), "12 songs");

  assert.equal(
    formatDetectedEntityLabel({ type: "artist", value: "Arijit Singh" }),
    "Artist · Arijit Singh",
  );
  assert.equal(
    formatDetectedEntityLabel({ type: "movie", value: "Premam" }),
    "Movie · Premam",
  );
  assert.equal(formatDetectedEntityLabel(null), null);

  const virtualAll = buildVirtualPlaylistPayload({
    group: {
      id: "all",
      label: "All",
      songs: [{ _id: "10", title: "Malare", cover: "https://c/10.jpg" }],
    },
    query: "Premam songs",
    detectedEntity: { type: "movie", value: "Premam" },
    smartHasMore: true,
  });

  assert.equal(virtualAll.id, "VIRTUAL-Premam songs-all");
  assert.equal(virtualAll.name, "Premam");
  assert.equal(virtualAll.cover, "https://c/10.jpg");
  assert.equal(virtualAll.desc, "1 song");
  assert.equal(virtualAll.isVirtualPlaylist, true);
  assert.equal(virtualAll.smartQuery, "Premam songs");
  assert.equal(virtualAll.smartGroupId, "all");
  assert.equal(virtualAll.smartHasMore, true);
  assert.equal(virtualAll.songs[0].id, "10");

  const virtualMood = buildVirtualPlaylistPayload({
    group: {
      id: "driving",
      label: "Driving",
      songs: [{ _id: "11" }, { _id: "12" }],
    },
    query: "Premam songs",
    detectedEntity: { type: "movie", value: "Premam" },
  });
  assert.equal(virtualMood.name, "Driving · Premam");
  assert.equal(virtualMood.desc, "2 songs");

  const input = [{ _id: "a" }, { _id: "b" }, { _id: "c" }, { _id: "d" }, { _id: "e" }];
  const s1 = shuffleSongsWithSeed(input, 0.42);
  const s2 = shuffleSongsWithSeed(input, 0.42);
  assert.deepEqual(s1, s2);
  assert.deepEqual(
    input.map((x) => x._id),
    ["a", "b", "c", "d", "e"],
  );
});

test("assignDistinctGroupCovers avoids duplicate artwork across smart playlist cards", () => {
  const s1 = { _id: "1", cover: "https://img/a.jpg" };
  const s2 = { _id: "2", cover: "https://img/b.jpg" };
  const s3 = { _id: "3", cover: "https://img/c.jpg" };
  const s4 = { _id: "4", cover: "https://img/d.jpg" };

  const assigned = assignDistinctGroupCovers([
    { id: "all", label: "All", songs: [s1, s2, s3, s4] },
    { id: "romantic", label: "Romantic", songs: [s1, s2, s4] },
    { id: "driving", label: "Driving", songs: [s1, s3, s4] },
    { id: "bedtime", label: "Bedtime", songs: [s1, s2, s4] },
    { id: "chill", label: "Chill", songs: [s1, s2] },
  ]);

  assert.deepEqual(
    assigned.slice(0, 4).map((g) => g.cover),
    [
      "https://img/a.jpg",
      "https://img/b.jpg",
      "https://img/c.jpg",
      "https://img/d.jpg",
    ],
  );
  // 5th group only has a & b (each used once); picks one evenly without failing
  assert.ok(
    assigned[4].cover === "https://img/a.jpg" ||
      assigned[4].cover === "https://img/b.jpg",
  );
  assert.equal(getGroupCover(assigned[1]), "https://img/b.jpg");
});
