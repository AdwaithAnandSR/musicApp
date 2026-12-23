import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(testDir, "../..");

const read = (relativePath) => readFile(path.join(clientDir, relativePath), "utf8");

const loadWidgetBridge = async ({ platform = "android" } = {}) => {
  const bridgePath = path.join(clientDir, "src/services/widgetBridge.js");
  const source = await readFile(bridgePath, "utf8");
  const context = vm.createContext({ console });
  const mod = new vm.SourceTextModule(source, {
    context,
    identifier: pathToFileURL(bridgePath).href,
  });

  const calls = { state: [], queue: [], lyrics: [] };
  const listeners = new Set();
  const player = {
    state: {
      currentTrack: {
        _id: "t1",
        lyrics: [],
        lyricsAsText: [],
        synced: false,
      },
      queue: [{ _id: "t1", url: "https://example.test/1.mp3" }],
    },
    getState() {
      return this.state;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(state) {
      this.state = state;
      for (const listener of listeners) listener(state);
    },
  };

  const linkSynthetic = (name, exports) =>
    new vm.SyntheticModule(
      Object.keys(exports),
      function initialize() {
        for (const [key, value] of Object.entries(exports)) {
          this.setExport(key, value);
        }
      },
      { context, identifier: `stub:${name}` },
    );

  await mod.link(async (specifier) => {
    if (specifier === "react-native") {
      return linkSynthetic(specifier, { Platform: { OS: platform } });
    }
    if (specifier === "@store/player") {
      return linkSynthetic(specifier, { usePlayer: player });
    }
    if (specifier === "../../modules/music-widget") {
      return linkSynthetic(specifier, {
        setWidgetState: (value) => calls.state.push(value),
        setWidgetQueue: (value) => calls.queue.push(value),
        setWidgetLyrics: (value) => calls.lyrics.push(value),
      });
    }
    if (
      specifier === "./widgetBridgeState" ||
      specifier === "./widgetBridgeState.js"
    ) {
      return linkSynthetic(specifier, {
        buildLyricsPayload: (track) => ({
          trackId: track._id,
          status: "none",
          synced: false,
          lines: [],
          text: [],
        }),
      });
    }
    throw new Error(`Missing stub for ${specifier}`);
  });
  await mod.evaluate();
  return { mod: mod.namespace, calls, player };
};

test("native playback service broadcasts widget state and queue to the widget receiver", async () => {
  const service = await read(
    "modules/expo-music/android/src/main/java/expo/modules/music/MusicPlaybackService.kt",
  );
  const receiver = await read(
    "modules/music-widget/android/src/main/java/expo/modules/musicwidget/WidgetSyncReceiver.kt",
  );
  const manifest = await read(
    "modules/music-widget/android/src/main/AndroidManifest.xml",
  );

  assert.match(service, /WIDGET_RECEIVER_CLASS = "expo\.modules\.musicwidget\.WidgetSyncReceiver"/);
  assert.match(service, /WIDGET_STATE_ACTION = "expo\.modules\.music\.action\.WIDGET_STATE"/);
  assert.match(service, /WIDGET_QUEUE_ACTION = "expo\.modules\.music\.action\.WIDGET_QUEUE"/);
  assert.match(service, /WIDGET_STATE_EXTRA = "state"/);
  assert.match(service, /WIDGET_QUEUE_EXTRA = "queue"/);
  assert.match(service, /broadcastWidgetUpdate\(snapshot\)/);
  assert.match(service, /sendWidgetBroadcast\(/);
  assert.match(service, /buildWidgetStateJson\(snapshot\)/);
  assert.match(service, /buildWidgetQueueJson\(queue\)/);
  assert.match(service, /MAX_WIDGET_QUEUE_ITEMS/);
  assert.match(service, /MAX_WIDGET_QUEUE_JSON_CHARS/);

  assert.match(receiver, /class WidgetSyncReceiver : BroadcastReceiver/);
  assert.match(receiver, /ACTION_STATE = "expo\.modules\.music\.action\.WIDGET_STATE"/);
  assert.match(receiver, /ACTION_QUEUE = "expo\.modules\.music\.action\.WIDGET_QUEUE"/);
  assert.match(receiver, /EXTRA_STATE = "state"/);
  assert.match(receiver, /EXTRA_QUEUE = "queue"/);
  assert.match(receiver, /WidgetStateStore\.write\(app, incoming\)/);
  assert.match(receiver, /WidgetUpdater\.updateAll\(app, "player"\)/);
  assert.match(receiver, /WidgetQueueStore\.set\(app/);

  assert.match(
    manifest,
    /<receiver\s+android:name="expo\.modules\.musicwidget\.WidgetSyncReceiver"\s+android:exported="false">/,
  );
  assert.match(manifest, /<action android:name="expo\.modules\.music\.action\.WIDGET_STATE" \/>/);
  assert.match(manifest, /<action android:name="expo\.modules\.music\.action\.WIDGET_QUEUE" \/>/);
});

test("widget transport buttons target the expo-music playback service", async () => {
  const actions = await read(
    "modules/music-widget/android/src/main/java/expo/modules/musicwidget/PlaybackActions.kt",
  );
  const service = await read(
    "modules/expo-music/android/src/main/java/expo/modules/music/MusicPlaybackService.kt",
  );
  const widgetModule = await read(
    "modules/music-widget/android/src/main/java/expo/modules/musicwidget/MusicWidgetModule.kt",
  );

  assert.doesNotMatch(actions, /expo\.modules\.audio/);
  assert.match(actions, /SERVICE_CLASS = "expo\.modules\.music\.MusicPlaybackService"/);
  assert.match(actions, /const val TOGGLE = "expo\.modules\.music\.TOGGLE"/);
  assert.match(actions, /const val NEXT_TRACK = "expo\.modules\.music\.NEXT"/);
  assert.match(actions, /const val PREVIOUS_TRACK = "expo\.modules\.music\.PREVIOUS"/);
  assert.match(service, /override fun onStartCommand\(/);
  assert.match(service, /isWidgetAction\(action\)/);
  assert.match(service, /MusicCommands\.TOGGLE/);
  assert.match(service, /MusicCommands\.NEXT/);
  assert.match(service, /MusicCommands\.PREVIOUS/);
  assert.doesNotMatch(widgetModule, /PlayerWatcher/);
});

test("JS widget bridge only pushes lyrics and leaves playback state to native", async () => {
  const { mod, calls, player } = await loadWidgetBridge();
  const stop = mod.startWidgetBridge();

  assert.equal(calls.state.length, 0);
  assert.equal(calls.queue.length, 0);
  assert.equal(calls.lyrics.length, 1);
  assert.equal(calls.lyrics[0].trackId, "t1");

  player.emit({
    currentTrack: {
      _id: "t2",
      lyrics: [{ line: "hello", start: 1 }],
      lyricsAsText: ["hello"],
      synced: true,
    },
    queue: [{ _id: "t2", url: "https://example.test/2.mp3" }],
  });

  assert.equal(calls.state.length, 0);
  assert.equal(calls.queue.length, 0);
  assert.equal(calls.lyrics.length, 2);
  assert.equal(calls.lyrics[1].trackId, "t2");

  player.emit(player.state);
  assert.equal(calls.lyrics.length, 2);

  stop();
  player.emit({
    currentTrack: {
      _id: "t3",
      lyrics: [],
      lyricsAsText: [],
      synced: false,
    },
    queue: [],
  });
  assert.equal(calls.lyrics.length, 2);
});
