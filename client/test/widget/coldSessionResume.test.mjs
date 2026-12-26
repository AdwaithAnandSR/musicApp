import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const widgetServicePath = path.resolve(
  testDir,
  "../../src/services/widgetService.js",
);

const loadWidgetService = async (stubs, dynamicRequire) => {
  const source = await readFile(widgetServicePath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
    fileName: widgetServicePath,
  });
  const context = vm.createContext({ console, require: dynamicRequire });
  const module = new vm.SourceTextModule(outputText, {
    context,
    identifier: pathToFileURL(widgetServicePath).href,
  });
  await module.link(async (specifier) => {
    if (!(specifier in stubs)) {
      throw new Error(`Missing widget service stub for ${specifier}`);
    }
    const exports = stubs[specifier];
    return new vm.SyntheticModule(
      Object.keys(exports),
      function initialize() {
        for (const [name, value] of Object.entries(exports)) {
          this.setExport(name, value);
        }
      },
      { context, identifier: `stub:${specifier}` },
    );
  });
  await module.evaluate();
  return module.namespace;
};

const plain = (value) => JSON.parse(JSON.stringify(value));

const track = (id, extra = {}) => ({
  _id: id,
  id,
  title: `Song ${id}`,
  artist: `Artist ${id}`,
  album: "Album",
  url: `https://music.example/${id}`,
  cloudUrl: `https://music.example/${id}`,
  duration: 180,
  ...extra,
});

const createColdWidgetHarness = async ({ session, pages, playerState = {} }) => {
  const storageValues = new Map();
  const changeCalls = [];
  const smartRefreshes = [];
  const fetchDescriptors = [];
  let smartPreference =
    typeof session?.smartQueueEnabled === "boolean"
      ? session.smartQueueEnabled
      : false;
  let savedSession = session ? JSON.parse(JSON.stringify(session)) : null;

  const storageObject = {
    getString: (key) => storageValues.get(key),
    set: (key, value) => storageValues.set(key, value),
    delete: (key) => storageValues.delete(key),
    getBoolean: () => false,
    getNumber: () => null,
  };
  const dynamicStorage = {
    getLastPlaybackSession: () =>
      savedSession ? JSON.parse(JSON.stringify(savedSession)) : null,
    getSmartQueueEnabled: () => smartPreference,
    setSmartQueueEnabled: (value) => {
      smartPreference = Boolean(value);
    },
  };
  const state = {
    player: null,
    queue: [],
    smartQueueEnabled: smartPreference,
    changePlaylistAndPlay: async (payload) => {
      changeCalls.push(payload);
      return true;
    },
    playByIndex: async () => {
      throw new Error("cold widget action must not restart stale queue index 0");
    },
    refreshSmartSuggestions: async (options) => {
      smartRefreshes.push(options);
    },
    ...playerState,
  };
  const usePlayer = {
    getState: () => state,
    setState: (patch) => {
      Object.assign(state, patch);
    },
  };
  const fetchPlugin = {
    fetchQueuePaginationPage: async (descriptor) => {
      fetchDescriptors.push(JSON.parse(JSON.stringify(descriptor)));
      const page =
        (typeof pages === "function" ? pages(descriptor, fetchDescriptors.length) : pages?.[fetchDescriptors.length - 1]) ||
        {};
      return {
        tracks: Array.isArray(page.tracks) ? page.tracks : [],
        nextPageParam: page.nextPageParam ?? null,
        hasMore: Boolean(page.hasMore),
      };
    },
  };

  const dynamicRequire = (id) => {
    if (id === "./storage.js") return dynamicStorage;
    if (id === "../player/queuePagination.js") return fetchPlugin;
    if (id === "@controllers/playlists/fetch") {
      return {
        getPlaylistSongs: async () => {
          throw new Error("unexpected legacy playlist fetch");
        },
      };
    }
    throw new Error(`Unexpected cold widget require: ${id}`);
  };

  const module = await loadWidgetService(
    {
      react: { default: { createElement: () => null } },
      "react-native": { Platform: { OS: "android" } },
      "expo-file-system": { File: class File {} },
      "react-native-android-widget": {
        requestWidgetUpdate: async () => {},
      },
      "@/widgets/MusicWidget": { MusicWidget: () => null },
      "@store/player": { usePlayer },
      "./colors": {
        isDarkColor: () => false,
        makeLightColor: () => "#ffffff",
      },
      "./storage": { storage: storageObject },
    },
    dynamicRequire,
  );

  return {
    module,
    state,
    changeCalls,
    smartRefreshes,
    fetchDescriptors,
    storageObject,
    setSavedSession: (next) => {
      savedSession = next
        ? JSON.parse(JSON.stringify(next))
        : null;
    },
    getSmartPreference: () => smartPreference,
  };
};

test("cold widget play resumes the last filtered shuffled playlist track from page data", async () => {
  const session = {
    version: 2,
    playlistId: "playlist-7",
    playlistType: "playlist",
    songId: "b",
    isRandom: true,
    randomSeed: 0.42,
    isLocal: false,
    smartQueueEnabled: true,
    repeatMode: "one",
    search: "rain",
    queueHasMore: true,
    queuePagination: {
      source: "playlist",
      playlistId: "playlist-7",
      random: true,
      seed: 0.42,
      limit: 50,
      search: "rain",
      nextPageParam: "saved-tail-cursor",
    },
    currentTrack: track("b"),
  };
  const harness = await createColdWidgetHarness({
    session,
    pages: [
      { tracks: [track("a")], nextPageParam: "cursor-2", hasMore: true },
      { tracks: [track("b"), track("c")], nextPageParam: "cursor-3", hasMore: true },
    ],
    playerState: {
      queue: [track("stale")],
      smartQueueEnabled: true,
    },
  });

  await harness.module.handleWidgetAction("play_pause", {}, {});

  assert.equal(harness.fetchDescriptors.length, 2);
  assert.equal(harness.fetchDescriptors[0].nextPageParam, null);
  assert.equal(harness.fetchDescriptors[0].search, "rain");
  assert.equal(harness.fetchDescriptors[0].random, true);
  assert.equal(harness.fetchDescriptors[0].seed, 0.42);
  assert.equal(harness.fetchDescriptors[1].nextPageParam, "cursor-2");
  assert.equal(harness.changeCalls.length, 1);
  const call = harness.changeCalls[0];
  assert.equal(call.playlistId, "playlist-7");
  assert.equal(call.trackId, "b");
  assert.deepEqual(plain(call.tracksOverride.map((item) => item.id)), [
    "a",
    "b",
    "c",
  ]);
  assert.equal(call.isRandomPlaylist, true);
  assert.equal(call.randomSeed, 0.42);
  assert.equal(call.queueHasMore, true);
  assert.equal(call.search, "rain");
  assert.equal(call.queuePagination.source, "playlist");
  assert.equal(call.queuePagination.nextPageParam, "cursor-3");
  assert.equal(call.queuePagination.search, "rain");
  assert.equal(call.repeatMode, "one");
  assert.equal(harness.state.repeatMode, "one");
  assert.deepEqual(plain(harness.smartRefreshes), [{ force: true }]);
});

test("cold widget play resumes downloaded local playlists with filtering and no pagination", async () => {
  const session = {
    playlistId: "local-dl-5",
    playlistType: "local",
    songId: "l2",
    isLocal: true,
    isRandom: false,
    smartQueueEnabled: false,
    search: "night",
    queuePagination: {
      source: "local",
      playlistId: "dl-5",
      nextPageParam: null,
      search: "night",
    },
    currentTrack: track("l2", { localUrl: "file://l2", isLocal: true }),
  };
  const harness = await createColdWidgetHarness({
    session,
    pages: [
      {
        tracks: [
          track("l1", { localUrl: "file://l1", isLocal: true }),
          track("l2", { localUrl: "file://l2", isLocal: true }),
        ],
        nextPageParam: null,
        hasMore: false,
      },
    ],
    playerState: {
      queue: [track("stale")],
      smartQueueEnabled: false,
    },
  });

  await harness.module.handleWidgetAction("play_pause", {}, {});

  assert.equal(harness.fetchDescriptors[0].source, "local");
  assert.equal(harness.fetchDescriptors[0].playlistId, "dl-5");
  assert.equal(harness.fetchDescriptors[0].search, "night");
  assert.equal(harness.fetchDescriptors[0].nextPageParam, null);
  const call = harness.changeCalls[0];
  assert.equal(call.playlistId, "local-dl-5");
  assert.equal(call.trackId, "l2");
  assert.equal(call.isLocal, true);
  assert.equal(call.isRandomPlaylist, false);
  assert.equal(call.queueHasMore, false);
  assert.deepEqual(plain(call.queuePagination), {
    source: "local",
    playlistId: "dl-5",
    nextPageParam: null,
    search: "night",
    random: false,
    seed: null,
  });
  assert.equal(harness.smartRefreshes.length, 0);
});

test("cold widget resume restores normalized descriptor shapes for every playlist source", async () => {
  const cases = [
    {
      name: "home",
      session: {
        playlistId: "HOME",
        playlistType: "home",
        songId: "h1",
        queuePagination: { source: "home", nextPageParam: { startAt: 0, cursor: 99 } },
      },
      expectDescriptor: (descriptor) => {
        assert.equal(descriptor.source, "home");
        assert.equal(descriptor.nextPageParam, null);
      },
      expectCall: (call) => {
        assert.equal(call.playlistId, "HOME");
        assert.equal(call.queuePagination.source, "home");
      },
    },
    {
      name: "search",
      session: {
        playlistId: "SEARCH-jazz",
        playlistType: "search",
        songId: "s1",
        queuePagination: {
          source: "search",
          query: "jazz",
          limit: 25,
          nextPageParam: 4,
        },
      },
      expectDescriptor: (descriptor) => {
        assert.equal(descriptor.source, "search");
        assert.equal(descriptor.query, "jazz");
        assert.equal(descriptor.nextPageParam, null);
      },
      expectCall: (call) => {
        assert.equal(call.playlistId, "SEARCH-jazz");
        assert.equal(call.queuePagination.query, "jazz");
      },
    },
    {
      name: "artist",
      session: {
        playlistId: "artist_Rafi",
        playlistType: "artist",
        songId: "ar1",
        isRandom: true,
        randomSeed: 0.7,
        queuePagination: {
          source: "artist",
          playlistId: "artist_Rafi",
          artistName: "Rafi",
          random: true,
          seed: 0.7,
          limit: 50,
          nextPageParam: "artist-next",
        },
      },
      expectDescriptor: (descriptor) => {
        assert.equal(descriptor.source, "artist");
        assert.equal(descriptor.artistName, "Rafi");
        assert.equal(descriptor.random, true);
        assert.equal(descriptor.seed, 0.7);
      },
      expectCall: (call) => {
        assert.equal(call.playlistId, "artist_Rafi");
        assert.equal(call.isRandomPlaylist, true);
        assert.equal(call.randomSeed, 0.7);
      },
    },
    {
      name: "smart-search",
      session: {
        playlistId: "VIRTUAL-party",
        playlistType: "smart-search",
        songId: "v1",
        isRandom: true,
        randomSeed: 0.31,
        smartQueueEnabled: true,
        queuePagination: {
          source: "smart-search",
          query: "party",
          group: "all",
          random: true,
          seed: 0.31,
          limit: 50,
          nextPageParam: { offset: 50 },
        },
      },
      expectDescriptor: (descriptor) => {
        assert.equal(descriptor.source, "smart-search");
        assert.equal(descriptor.query, "party");
        assert.equal(descriptor.group, "all");
        assert.equal(descriptor.random, true);
        assert.equal(descriptor.seed, 0.31);
      },
      expectCall: (call) => {
        assert.equal(call.playlistId, "VIRTUAL-party");
        assert.equal(call.queuePagination.query, "party");
        assert.equal(call.isRandomPlaylist, true);
      },
    },
  ];

  for (const fixture of cases) {
    const harness = await createColdWidgetHarness({
      session: fixture.session,
      pages: [
        {
          tracks: [track(fixture.session.songId)],
          nextPageParam: null,
          hasMore: false,
        },
      ],
      playerState: {
        smartQueueEnabled: Boolean(fixture.session.smartQueueEnabled),
      },
    });
    await harness.module.handleWidgetAction("play_pause", {}, {});
    assert.equal(harness.fetchDescriptors.length, 1, fixture.name);
    fixture.expectDescriptor(harness.fetchDescriptors[0]);
    assert.equal(harness.changeCalls.length, 1, fixture.name);
    fixture.expectCall(harness.changeCalls[0]);
  }
});

test("cold widget resume falls back to the saved current track when catalog fetch fails", async () => {
  const savedTrack = track("offline-1");
  const harness = await createColdWidgetHarness({
    session: {
      playlistId: "playlist-offline",
      songId: "offline-1",
      repeatMode: "off",
      currentTrack: savedTrack,
      queuePagination: {
        source: "playlist",
        playlistId: "playlist-offline",
        nextPageParam: null,
      },
    },
    pages: (descriptor, callNumber) => {
      if (callNumber === 1) throw new Error("offline");
      return { tracks: [], nextPageParam: null, hasMore: false };
    },
    playerState: { smartQueueEnabled: false },
  });

  await harness.module.handleWidgetAction("play_pause", {}, {});

  assert.equal(harness.changeCalls.length, 1);
  const call = harness.changeCalls[0];
  assert.equal(call.playlistId, "playlist-offline");
  assert.equal(call.trackId, "offline-1");
  assert.deepEqual(plain(call.tracksOverride.map((item) => item.id)), [
    "offline-1",
  ]);
  assert.equal(call.isRandomPlaylist, false);
  assert.equal(call.repeatMode, "off");
  assert.equal(harness.state.repeatMode, "off");
});
