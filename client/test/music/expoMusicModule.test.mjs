import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(testDir, "../..");
const moduleIndexPath = path.join(clientDir, "modules/expo-music/index.ts");

const makeNative = () => {
  const commands = [];
  const listeners = new Map();
  return {
    commands,
    async connect() {
      return true;
    },
    async sendCommand(action, payload) {
      commands.push({ action, payload: JSON.parse(payload) });
      return JSON.stringify({
        revision: 1,
        updatedAtMs: 1000,
        connected: true,
        queue: [],
        playNextQueue: [],
        smartHistory: [],
        smartNextTrack: null,
        currentTrack: null,
        currentTrackId: null,
        currentTrackIndex: -1,
        currentOverrideKind: null,
        isPlayingFromPlayNext: false,
        isPlaying: false,
        playWhenReady: false,
        isBuffering: false,
        isLoaded: false,
        isStopped: true,
        hasEnded: false,
        playbackState: "idle",
        timelineIndex: -1,
        timelineCount: 0,
        positionMs: 0,
        durationMs: 0,
        bufferedPositionMs: 0,
        playbackRate: 1,
        repeatMode: "queue",
        queueRepeatAllowed: true,
        loopMode: "all",
        smartQueueEnabled: false,
        timerEndMs: null,
        error: null,
        currentPlaylistId: null,
        isRandomPlaylist: false,
        randomSeed: null,
        isLocalPlaylist: false,
      });
    },
    addListener(eventName, listener) {
      if (!listeners.has(eventName)) listeners.set(eventName, new Set());
      listeners.get(eventName).add(listener);
      return {
        remove() {
          listeners.get(eventName)?.delete(listener);
        },
      };
    },
    emit(eventName, payload) {
      for (const listener of listeners.get(eventName) || []) listener(payload);
    },
  };
};

const loadModule = async (native) => {
  const source = await readFile(moduleIndexPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: moduleIndexPath,
  });
  const context = vm.createContext({ console });
  const mod = new vm.SourceTextModule(outputText, {
    context,
    identifier: pathToFileURL(moduleIndexPath).href,
  });
  await mod.link(async (specifier) => {
    if (specifier !== "expo-modules-core") {
      throw new Error(`Missing stub for ${specifier}`);
    }
    const exports = {
      requireOptionalNativeModule: (name) => {
        assert.equal(name, "ExpoMusic");
        return native;
      },
    };
    return new vm.SyntheticModule(
      Object.keys(exports),
      function initialize() {
        for (const [name, value] of Object.entries(exports)) {
          this.setExport(name, value);
        }
      },
      { context, identifier: "stub:expo-modules-core" },
    );
  });
  await mod.evaluate();
  return mod.namespace;
};

test("expo-music native module is android-only and declares the playback service", async () => {
  const config = JSON.parse(
    await readFile(
      path.join(clientDir, "modules/expo-music/expo-module.config.json"),
      "utf8",
    ),
  );
  assert.deepEqual(config.platforms, ["android"]);
  assert.deepEqual(config.android.modules, [
    "expo.modules.music.ExpoMusicModule",
  ]);

  const manifest = await readFile(
    path.join(clientDir, "modules/expo-music/android/src/main/AndroidManifest.xml"),
    "utf8",
  );
  assert.match(manifest, /expo\.modules\.music\.MusicPlaybackService/);
  assert.match(manifest, /android:foregroundServiceType="mediaPlayback"/);
  assert.match(manifest, /androidx\.media3\.session\.MediaLibraryService/);
  assert.match(manifest, /androidx\.media3\.session\.MediaButtonReceiver/);

  const gradle = await readFile(
    path.join(clientDir, "modules/expo-music/android/build.gradle"),
    "utf8",
  );
  assert.match(gradle, /androidx\.media3:media3-exoplayer:1\.9\.1/);
  assert.match(gradle, /androidx\.media3:media3-session:1\.9\.1/);
});

test("expo-music wrapper command keys match the native command registry", async () => {
  const native = makeNative();
  const mod = await loadModule(native);

  const kotlin = await readFile(
    path.join(
      clientDir,
      "modules/expo-music/android/src/main/java/expo/modules/music/MusicModels.kt",
    ),
    "utf8",
  );
  const nativeActions = new Set(
    Array.from(
      kotlin.matchAll(/const val [A-Z_]+ = "\$\{PREFIX\}([^"]+)"/g),
      (m) => `expo.modules.music.${m[1]}`,
    ),
  );
  assert.equal(nativeActions.size, 25);
  assert.deepEqual(
    Object.values(mod.musicCommands).sort(),
    Array.from(nativeActions).sort(),
  );
});

test("expo-music wrapper parses snapshots and forwards native events", async () => {
  const native = makeNative();
  const mod = await loadModule(native);

  assert.equal(await mod.connectNativeMusic(), true);
  const snapshot = await mod.getNativeMusicSnapshot();
  assert.equal(snapshot.revision, 1);
  assert.equal(snapshot.repeatMode, "queue");
  assert.equal(snapshot.playWhenReady, false);
  assert.deepEqual(native.commands[0], {
    action: "expo.modules.music.GET_STATE",
    payload: {},
  });

  const stateEvents = [];
  const progressEvents = [];
  const unsubscribeState = mod.onNativePlaybackState((value) =>
    stateEvents.push(value),
  );
  const unsubscribeProgress = mod.onNativePlaybackProgress((value) =>
    progressEvents.push(value),
  );

  native.emit("onPlaybackState", {
    snapshot: JSON.stringify({ ...snapshot, revision: 2, isPlaying: true }),
  });
  native.emit("onPlaybackProgress", {
    positionMs: 1500,
    bufferedPositionMs: 3000,
    durationMs: 120000,
    isPlaying: true,
    isBuffering: false,
    playbackState: 3,
    currentIndex: 0,
    updatedAtMs: 1000,
  });
  native.emit("onPlaybackProgress", { positionMs: "bad" });

  assert.equal(stateEvents.length, 1);
  assert.equal(stateEvents[0].revision, 2);
  assert.equal(stateEvents[0].isPlaying, true);
  assert.equal(progressEvents.length, 1);
  assert.equal(progressEvents[0].positionMs, 1500);

  unsubscribeState();
  unsubscribeProgress();
  native.emit("onPlaybackState", {
    snapshot: JSON.stringify({ ...snapshot, revision: 3 }),
  });
  assert.equal(stateEvents.length, 1);
});

test("expo-music wrapper rejects failed native commands and parses timeline parts", async () => {
  const native = makeNative();
  native.sendCommand = async () => {
    throw new Error("native command rejected");
  };
  const calls = [];
  native.getTimelinePart = async (kind, offset, limit) => {
    calls.push({ kind, offset, limit });
    return JSON.stringify({
      kind: "playNextQueue",
      offset: 2,
      total: 5,
      items: [{ id: "t3" }],
    });
  };
  const mod = await loadModule(native);

  assert.equal(
    await mod.sendNativeMusicCommand("expo.modules.music.APPEND_QUEUE", {
      items: [],
    }),
    null,
  );
  const part = await mod.getNativeTimelinePart("playNext", 2, 50);
  assert.deepEqual(calls, [{ kind: "playNext", offset: 2, limit: 50 }]);
  assert.equal(part.kind, "playNextQueue");
  assert.equal(part.offset, 2);
  assert.equal(part.total, 5);
  assert.equal(part.items.length, 1);
  assert.equal(part.items[0].id, "t3");

  native.getTimelinePart = async () => "{not-json";
  assert.equal(await mod.getNativeTimelinePart("queue", 0, 100), null);
});

test("expo-music bridge strictly rejects non-success results and streams slim timeline parts", async () => {
  const moduleKotlin = await readFile(
    path.join(
      clientDir,
      "modules/expo-music/android/src/main/java/expo/modules/music/ExpoMusicModule.kt",
    ),
    "utf8",
  );
  const service = await readFile(
    path.join(
      clientDir,
      "modules/expo-music/android/src/main/java/expo/modules/music/MusicPlaybackService.kt",
    ),
    "utf8",
  );
  const models = await readFile(
    path.join(
      clientDir,
      "modules/expo-music/android/src/main/java/expo/modules/music/MusicModels.kt",
    ),
    "utf8",
  );
  const store = await readFile(
    path.join(
      clientDir,
      "modules/expo-music/android/src/main/java/expo/modules/music/MusicSessionStore.kt",
    ),
    "utf8",
  );

  assert.match(
    moduleKotlin,
    /result\.resultCode != SessionResult\.RESULT_SUCCESS[\s\S]*?promise\.reject/,
  );
  assert.match(moduleKotlin, /AsyncFunction\("getTimelinePart"\)/);
  assert.match(moduleKotlin, /RESULT_TIMELINE_PART/);
  assert.match(
    moduleKotlin,
    /result\.extras\?\.getString\(MusicCommands\.RESULT_TIMELINE_PART\)/,
  );
  assert.match(moduleKotlin, /SessionCommand\(MusicCommands\.GET_TIMELINE_PART/);
  assert.match(models, /RESULT_TIMELINE_PART = "timelinePart"/);
  assert.match(models, /GET_TIMELINE_PART/);

  const snapshotBody = service.slice(
    service.indexOf("private fun buildSnapshotJson"),
    service.indexOf("companion object", service.indexOf("private fun buildSnapshotJson")),
  );
  assert.match(snapshotBody, /put\("queueCount"/);
  assert.match(snapshotBody, /put\("playNextCount"/);
  assert.match(snapshotBody, /put\("smartHistoryCount"/);
  assert.match(snapshotBody, /put\("timelineFingerprint"/);
  assert.match(snapshotBody, /put\("queueBoundaryState"/);
  assert.doesNotMatch(snapshotBody, /put\("(queue|playNextQueue|smartHistory)"/);
  assert.doesNotMatch(snapshotBody, /put\("timeline"/);

  const timelinePartBody = service.slice(
    service.indexOf("private fun buildTimelinePart"),
    service.indexOf("private fun updateSnapshot"),
  );
  assert.match(timelinePartBody, /coerceIn\(1, 200\)/);
  assert.match(timelinePartBody, /total\.toLong\(\) >= offset/);
  assert.match(timelinePartBody, /put\("total", total\)/);
  assert.match(timelinePartBody, /MusicItem\.toJsonArray\(items\)/);
  assert.match(models, /fun toJsonArray/);

  assert.match(service, /override fun onPlaybackResumption\(/);
  assert.match(service, /MediaSession\.MediaItemsWithStartPosition/);
  assert.match(service, /MediaItemsWithStartPosition\(mediaItems, startIndex, startPositionMs\)/);
  assert.match(service, /startIndex = C\.INDEX_UNSET/);
  assert.match(service, /startPositionMs = C\.TIME_UNSET/);
  assert.match(service, /playWhenReady = false/);
  assert.match(service, /SessionResult\.RESULT_INFO_SKIPPED/);
  assert.match(service, /MAX_BOUNDARY_ATTEMPTS = 5/);
  assert.match(
    service,
    /BOUNDARY_RETRY_DELAYS_MS = longArrayOf\(2000L, 5000L, 15000L, 30000L\)/,
  );
  assert.match(store, /root\.optBoolean\("queueHasMore", false\)/);
  assert.match(store, /root\.optJSONObject\("queuePagination"\)/);
  assert.match(store, /tmp\.writeText\(json\)\s*if \(!tmp\.renameTo\(file\)\)/);
  assert.doesNotMatch(store, /file\.delete\(\)\s*if \(!tmp\.renameTo/);
});

test("expo-music service keeps the MediaSession binder and handles custom playback commands", async () => {
  const service = await readFile(
    path.join(
      clientDir,
      "modules/expo-music/android/src/main/java/expo/modules/music/MusicPlaybackService.kt",
    ),
    "utf8",
  );
  assert.doesNotMatch(service, /override fun onBind\b/);
  assert.match(service, /class MusicPlaybackService : MediaLibraryService\(\)/);
  assert.match(service, /override fun onGetSession\(/);
  assert.match(service, /override fun onCustomCommand\(/);
  assert.match(service, /override fun onPlayerCommandRequest\(/);
  assert.match(service, /DefaultMediaNotificationProvider\.Builder/);
  assert.match(service, /setChannelId\("expo_music_playback"\)/);
  assert.match(service, /setChannelName\(R\.string\.expo_music_notification_channel\)/);
  assert.match(service, /setNotificationId\(2001\)/);

  const module = await readFile(
    path.join(
      clientDir,
      "modules/expo-music/android/src/main/java/expo/modules/music/ExpoMusicModule.kt",
    ),
    "utf8",
  );
  assert.match(module, /MediaController\.Builder\(context, token\)/);
  assert.match(module, /SessionToken\(/);
  assert.doesNotMatch(module, /AudioPlaybackServiceBinder/);
});

test("legacy expo-audio dependency, plugin, patch, and JS widget mirror are removed", async () => {
  const pkg = JSON.parse(
    await readFile(path.join(clientDir, "package.json"), "utf8"),
  );
  assert.equal(pkg.dependencies["expo-audio"], undefined);
  assert.equal(pkg.devDependencies["patch-package"], undefined);
  assert.equal(pkg.scripts.postinstall, undefined);
  assert.equal(pkg.expo, undefined);

  const app = JSON.parse(
    await readFile(path.join(clientDir, "app.json"), "utf8"),
  );
  assert.equal(JSON.stringify(app).includes("expo-audio"), false);

  await assert.rejects(
    readFile(path.join(clientDir, "patches/expo-audio+58.0.12.patch"), "utf8"),
  );

  const bridgeState = await readFile(
    path.join(clientDir, "src/services/widgetBridgeState.js"),
    "utf8",
  );
  assert.match(bridgeState, /export const buildLyricsPayload/);
  assert.doesNotMatch(
    bridgeState,
    /buildWidgetState|buildWidgetQueue|toWidgetItem|shouldPush|hasPositionDrifted|widgetStateKey/,
  );
});
