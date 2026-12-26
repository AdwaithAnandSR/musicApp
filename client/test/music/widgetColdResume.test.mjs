import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(testDir, "../..");
const readClientFile = (relativePath) =>
  readFile(path.join(clientDir, relativePath), "utf8");

test("native playback and widget services hand cold widget actions to headless JS", async () => {
  const [playbackService, resumeService, manifest, gradle] = await Promise.all([
    readClientFile(
      "modules/expo-music/android/src/main/java/expo/modules/music/MusicPlaybackService.kt",
    ),
    readClientFile(
      "modules/expo-music/android/src/main/java/expo/modules/music/MusicWidgetResumeService.kt",
    ),
    readClientFile("modules/expo-music/android/src/main/AndroidManifest.xml"),
    readClientFile("modules/expo-music/android/build.gradle"),
  ]);

  assert.match(
    playbackService,
    /val hasTimeline = player\.mediaItemCount > 0 && player\.currentMediaItem != null/,
  );
  assert.match(
    playbackService,
    /if \(!hasTimeline\)[\s\S]*if \(action != MusicCommands\.PAUSE\)[\s\S]*MusicWidgetResumeService\.launch\(applicationContext, action!!\)[\s\S]*stopSelf\(\)/,
  );
  assert.match(
    playbackService,
    /boundaryState == "fetching"[\s\S]*MusicWidgetResumeService\.WAKE_ACTION/,
  );
  assert.match(resumeService, /class MusicWidgetResumeService : HeadlessJsTaskService\(\)/);
  assert.match(resumeService, /const val TASK_KEY = "MusicWidgetResume"/);
  assert.match(resumeService, /const val EXTRA_ACTION = "widgetAction"/);
  assert.match(resumeService, /const val WAKE_ACTION = "wake"/);
  assert.match(resumeService, /HeadlessJsTaskConfig\(/);
  assert.match(manifest, /MusicWidgetResumeService[\s\S]*android:exported="false"/);
  assert.match(gradle, /com\.facebook\.react:react-android/);
});

test("headless widget action registration and player cold start avoid stale queues", async () => {
  const [indexSource, widgetServiceSource] = await Promise.all([
    readClientFile("index.js"),
    readClientFile("src/services/widgetService.js"),
  ]);

  assert.match(
    indexSource,
    /AppRegistry\.registerHeadlessTask\(['"]MusicWidgetResume['"]/,
  );
  assert.match(indexSource, /TOGGLE: 'play_pause'/);
  assert.match(indexSource, /PLAY: 'play_pause'/);
  assert.match(indexSource, /NEXT: 'next'/);
  assert.match(indexSource, /PREVIOUS: 'prev'/);
  assert.match(indexSource, /rawAction === 'wake'/);
  assert.match(indexSource, /_nativeQueueBoundaryState/);
  assert.match(indexSource, /handleWidgetAction\(target, data, \{\}\)/);
  assert.match(
    widgetServiceSource,
    /case "play_pause":[\s\S]*if \(player\.player\)[\s\S]*await resumeLastPlaybackSession\("play"\)/,
  );
  assert.match(
    widgetServiceSource,
    /async function resumeLastPlaybackSession[\s\S]*fetchResumeDescriptorPage\(pageDescriptor\)/,
  );
  assert.match(
    widgetServiceSource,
    /getLastPlaybackSession[\s\S]*getSmartQueueEnabled[\s\S]*setSmartQueueEnabled/,
  );
});
