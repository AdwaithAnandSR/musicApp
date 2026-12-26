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
  assert.doesNotMatch(service, /WIDGET_QUEUE_ACTION/);
  assert.match(service, /WIDGET_STATE_EXTRA = "state"/);
  assert.doesNotMatch(service, /WIDGET_QUEUE_EXTRA/);
  assert.match(service, /broadcastWidgetUpdate\(snapshot\)/);
  assert.match(service, /sendWidgetBroadcast\(/);
  assert.match(service, /buildWidgetStateJson\(snapshot\)/);
  assert.doesNotMatch(service, /buildWidgetQueueJson/);
  assert.doesNotMatch(service, /MAX_WIDGET_QUEUE_ITEMS/);
  assert.doesNotMatch(service, /MAX_WIDGET_QUEUE_JSON_CHARS/);
  assert.match(service, /queueBoundaryState/);
  assert.match(service, /queueBoundaryAttempt/);
  assert.match(service, /queueBoundaryMaxAttempts/);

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

test("Hero widgets serialize, update, and render queue continuation status", async () => {
  const state = await read(
    "modules/music-widget/android/src/main/java/expo/modules/musicwidget/WidgetState.kt",
  );
  const policy = await read(
    "modules/music-widget/android/src/main/java/expo/modules/musicwidget/UpdatePolicy.kt",
  );
  const updater = await read(
    "modules/music-widget/android/src/main/java/expo/modules/musicwidget/WidgetUpdater.kt",
  );
  const renderer = await read(
    "modules/music-widget/android/src/main/java/expo/modules/musicwidget/WidgetRenderer.kt",
  );
  const strings = await read(
    "modules/music-widget/android/src/main/res/values/strings.xml",
  );
  const service = await read(
    "modules/expo-music/android/src/main/java/expo/modules/music/MusicPlaybackService.kt",
  );

  assert.match(state, /val queueBoundaryState: String = "idle"/);
  assert.match(state, /val queueBoundaryAttempt: Int = 0/);
  assert.match(state, /val queueBoundaryMaxAttempts: Int = 5/);
  assert.match(state, /o\.put\("queueBoundaryState", queueBoundaryState\)/);
  assert.match(state, /o\.put\("queueBoundaryAttempt", queueBoundaryAttempt\)/);
  assert.match(
    state,
    /o\.put\("queueBoundaryMaxAttempts", queueBoundaryMaxAttempts\)/,
  );
  assert.match(state, /o\.optString\("queueBoundaryState", "idle"\)/);
  assert.match(state, /o\.optInt\("queueBoundaryAttempt", 0\)/);
  assert.match(state, /o\.optInt\("queueBoundaryMaxAttempts", 5\)/);

  assert.match(policy, /old\.queueBoundaryState != incoming\.queueBoundaryState/);
  assert.match(policy, /old\.queueBoundaryAttempt != incoming\.queueBoundaryAttempt/);
  assert.match(
    policy,
    /old\.queueBoundaryMaxAttempts != incoming\.queueBoundaryMaxAttempts/,
  );

  assert.match(updater, /state\.queueBoundaryState/);
  assert.match(updater, /state\.queueBoundaryAttempt/);
  assert.match(updater, /state\.queueBoundaryMaxAttempts/);

  assert.match(renderer, /bindQueueStatus\(context, views, state, playing\)/);
  assert.match(renderer, /R\.id\.mw_queue_status/);
  assert.match(renderer, /state\.hasTrack && !playing/);
  assert.match(renderer, /boundaryState == "fetching"/);
  assert.match(renderer, /boundaryState == "retrying"/);
  assert.match(renderer, /boundaryState == "failed"/);
  assert.match(renderer, /R\.string\.mw_queue_loading/);
  assert.match(renderer, /R\.string\.mw_queue_retrying/);
  assert.match(renderer, /R\.string\.mw_queue_failed/);
  assert.match(renderer, /View\.GONE/);
  assert.match(renderer, /View\.VISIBLE/);

  assert.match(strings, />Loading more songs…</);
  assert.match(strings, />Retrying…</);
  assert.match(strings, />Couldn\\'t load more songs</);

  for (const layout of [
    "mw_hero.xml",
    "mw_hero_large.xml",
    "mw_hero_square.xml",
    "mw_hero_wide.xml",
  ]) {
    const xml = await read(
      `modules/music-widget/android/src/main/res/layout/${layout}`,
    );
    assert.match(xml, /android:id="@\+id\/mw_queue_status"/);
  }
  for (const layout of ["mw_hero_tiny.xml", "mw_hero_loading.xml"]) {
    const xml = await read(
      `modules/music-widget/android/src/main/res/layout/${layout}`,
    );
    assert.doesNotMatch(xml, /android:id="@\+id\/mw_queue_status"/);
  }

  assert.match(service, /out\.put\("queueBoundaryState", snapshot\.optString/);
  assert.match(service, /out\.put\("queueBoundaryAttempt", snapshot\.optInt/);
  assert.match(
    service,
    /out\.put\("queueBoundaryMaxAttempts", snapshot\.optInt/,
  );
  assert.match(service, /put\("queueBoundaryState", "idle"\)/);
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
