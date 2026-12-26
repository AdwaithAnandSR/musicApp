import assert from "node:assert/strict";
import test from "node:test";

import { createPlayerStoreHarness } from "./helpers/loadPlayerModule.mjs";

const track = (id) => ({
  _id: id,
  id,
  title: `Title ${id}`,
  artist: `Artist ${id}`,
  album: "Album",
  url: `https://music.example/${id}`,
  cloudUrl: `https://music.example/${id}`,
  duration: 180,
});

test("playback context persists track, playlist, sorting, filtering, pagination, and smart preference", async () => {
  const harness = await createPlayerStoreHarness({
    smartPreference: true,
  });
  const descriptor = {
    source: "playlist",
    playlistId: "playlist-42",
    random: true,
    seed: 0.375,
    limit: 50,
    search: "rain song",
    nextPageParam: "cursor-8",
  };
  harness
    .getState()
    .setQueuePagination("playlist-42", descriptor, true);

  await harness.getState().changePlaylistAndPlay({
    playlistId: "playlist-42",
    trackId: "b",
    tracksOverride: [track("a"), track("b"), track("c")],
    isRandomPlaylist: true,
    randomSeed: 0.375,
  });
  harness.getState().toggleSmartQueue();
  await harness.flush();

  const saved = harness.services.savedSessions.at(-1);
  assert.equal(saved.playlistId, "playlist-42");
  assert.equal(saved.playlistType, "playlist");
  assert.equal(saved.songId, "b");
  assert.equal(saved.trackId, "b");
  assert.equal(saved.isRandom, true);
  assert.equal(saved.isRandomPlaylist, true);
  assert.equal(saved.randomSeed, 0.375);
  assert.equal(saved.isLocal, false);
  assert.equal(saved.queueHasMore, true);
  assert.deepEqual(saved.queuePagination, descriptor);
  assert.equal(saved.search, "rain song");
  assert.equal(saved.filter, "rain song");
  assert.equal(saved.searchQuery, "rain song");
  assert.equal(saved.sorting.mode, "random");
  assert.equal(saved.sorting.seed, 0.375);
  assert.equal(saved.filtering.query, "rain song");
  assert.equal(saved.currentTrack.title, "Title b");
  assert.equal(saved.currentTrack.url, "https://music.example/b");
  assert.equal(saved.smartQueueEnabled, false);
  assert.equal(saved.repeatMode, "queue");
  assert.equal(saved.queueLength, 3);
  assert.equal(saved.nextSongId, "c");
});

test("smart virtual playlist context persists smart query, group, random seed, filter, and smart state", async () => {
  const harness = await createPlayerStoreHarness({
    smartPreference: true,
  });
  const descriptor = {
    source: "smart-search",
    query: "party mix",
    group: "hindi",
    limit: 50,
    random: true,
    seed: 0.82,
    search: "night",
    nextPageParam: { offset: 50 },
  };
  harness
    .getState()
    .setQueuePagination("VIRTUAL-party", descriptor, true);
  await harness.getState().changePlaylistAndPlay({
    playlistId: "VIRTUAL-party",
    trackId: "a",
    tracksOverride: [track("a"), track("b")],
    isRandomPlaylist: true,
    randomSeed: 0.82,
  });
  await harness.flush();

  const saved = harness.services.savedSessions.at(-1);
  assert.equal(saved.playlistType, "smart-search");
  assert.equal(saved.smartQuery, "party mix");
  assert.equal(saved.smartGroupId, "hindi");
  assert.equal(saved.smartQueueEnabled, true);
  assert.deepEqual(saved.queuePagination, descriptor);
  assert.equal(saved.filtering.group, "hindi");
  assert.equal(saved.search, "night");
});

test("local, artist, favourites, recently added, and home contexts persist their playlist identity", async () => {
  const harness = await createPlayerStoreHarness();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "local-downloaded-7",
    trackId: "l1",
    tracksOverride: [{ ...track("l1"), localUrl: "file://l1", isLocal: true }],
    isLocal: true,
    isRandomPlaylist: false,
  });
  await harness.flush();
  let saved = harness.services.savedSessions.at(-1);
  assert.equal(saved.playlistId, "local-downloaded-7");
  assert.equal(saved.playlistType, "local");
  assert.equal(saved.isLocal, true);
  assert.equal(saved.isRandom, false);

  await harness.getState().changePlaylistAndPlay({
    playlistId: "artist_Asha",
    trackId: "a1",
    tracksOverride: [track("a1")],
    isRandomPlaylist: true,
    randomSeed: 0.2,
    queueHasMore: false,
    queuePagination: {
      source: "artist",
      playlistId: "artist_Asha",
      artistName: "Asha",
      random: true,
      seed: 0.2,
      limit: 50,
      nextPageParam: null,
    },
  });
  await harness.flush();
  saved = harness.services.savedSessions.at(-1);
  assert.equal(saved.playlistType, "artist");
  assert.equal(saved.queuePagination.artistName, "Asha");
  assert.equal(saved.isRandomPlaylist, true);

  await harness.getState().changePlaylistAndPlay({
    playlistId: "FAVOURITES_PLAYLIST_ID",
    trackId: "f1",
    tracksOverride: [track("f1")],
    queueHasMore: false,
    queuePagination: {
      source: "playlist",
      playlistId: "FAVOURITES_PLAYLIST_ID",
      limit: 50,
      nextPageParam: null,
    },
  });
  await harness.flush();
  saved = harness.services.savedSessions.at(-1);
  assert.equal(saved.playlistId, "FAVOURITES_PLAYLIST_ID");

  await harness.getState().changePlaylistAndPlay({
    playlistId: "6a3e689cfba948ae55682fe3",
    trackId: "r1",
    tracksOverride: [track("r1")],
    queueHasMore: false,
    queuePagination: {
      source: "playlist",
      playlistId: "6a3e689cfba948ae55682fe3",
      limit: 50,
      nextPageParam: null,
    },
  });
  await harness.flush();
  saved = harness.services.savedSessions.at(-1);
  assert.equal(saved.playlistId, "6a3e689cfba948ae55682fe3");

  await harness.getState().changePlaylistAndPlay({
    playlistId: "HOME",
    trackId: "h1",
    tracksOverride: [track("h1")],
    queueHasMore: false,
    queuePagination: {
      source: "home",
      nextPageParam: null,
    },
  });
  await harness.flush();
  saved = harness.services.savedSessions.at(-1);
  assert.equal(saved.playlistId, "HOME");
  assert.equal(saved.playlistType, "home");
});

test("local random playback and its persisted seed are deterministic", async () => {
  const localTracks = ["a", "b", "c", "d", "e", "f"].map((id) => ({
    ...track(id),
    localUrl: `file://${id}`,
    isLocal: true,
  }));
  const descriptor = {
    source: "local",
    playlistId: "seed-album",
    random: true,
    seed: 0.43,
    nextPageParam: null,
  };

  const start = async () => {
    const harness = await createPlayerStoreHarness();
    await harness.getState().changePlaylistAndPlay({
      playlistId: "local-seed-album",
      trackId: "a",
      tracksOverride: localTracks,
      isLocal: true,
      isRandomPlaylist: true,
      randomSeed: 0.43,
      queuePagination: descriptor,
    });
    await harness.flush();
    return harness;
  };

  const first = await start();
  const second = await start();
  const firstIds = Array.from(
    first.getState().queue,
    (item) => item.id || item._id,
  );
  const secondIds = Array.from(
    second.getState().queue,
    (item) => item.id || item._id,
  );
  assert.deepEqual(firstIds, secondIds);
  assert.equal(firstIds[0], "a");

  const saved = first.services.savedSessions.at(-1);
  assert.equal(saved.randomSeed, 0.43);
  assert.equal(saved.sorting.seed, 0.43);
  assert.deepEqual(JSON.parse(JSON.stringify(saved.queuePagination)), descriptor);
});

test("clearing playback removes the persisted last playback session", async () => {
  const harness = await createPlayerStoreHarness();
  await harness.getState().changePlaylistAndPlay({
    playlistId: "p",
    trackId: "a",
    tracksOverride: [track("a")],
  });
  await harness.flush();
  assert.ok(harness.services.storageValues.get("last_playback_session"));
  assert.ok(harness.services.savedSessions.length > 0);

  harness.getState().clearPlayer();
  await harness.flush();
  assert.equal(
    harness.services.storageValues.has("last_playback_session"),
    false,
  );
  assert.equal(harness.services.clearedSessions, 1);
});
