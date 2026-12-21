#!/usr/bin/env bash
# Step 2: widget state store, artwork loader, real-data Hero renderer, JS bridge.
# Run from the Expo app root (the folder that contains app.json).
set -e
[ -f app.json ] || { echo "ERROR: run this from the Expo app root (app.json not found)"; exit 1; }

M=modules/music-widget
K=$M/android/src/main/java/expo/modules/musicwidget
R=$M/android/src/main/res

# --- preconditions: Step 1.1 files must be the skeleton versions ---
grep -q "Skeleton build" $K/WidgetRenderer.kt || { echo "ERROR: $K/WidgetRenderer.kt is not the Step 1.1 version"; exit 1; }
grep -q "mw_default_artist" $R/values/strings.xml || { echo "ERROR: strings.xml is not the Step 1.1 version"; exit 1; }
[ ! -e $K/WidgetState.kt ] || { echo "ERROR: Step 2 already applied (WidgetState.kt exists)"; exit 1; }
[ -f src/app/_layout.jsx ] || { echo "ERROR: src/app/_layout.jsx not found"; exit 1; }
mkdir -p src/services test/widget

# ---------------------------------------------------------------- native
cat > $K/WidgetState.kt <<'EOF'
package expo.modules.musicwidget

import android.content.Context
import org.json.JSONObject

/** Snapshot of what the widget needs to draw. JS pushes it as JSON. */
data class WidgetState(
  val hasTrack: Boolean = false,
  val trackId: String = "",
  val title: String = "",
  val artist: String = "",
  val artwork: String = "",
  val isPlaying: Boolean = false,
  val durationMs: Long = 0L,
  val positionMs: Long = 0L,
  val updatedAtMs: Long = 0L
) {
  fun toJson(): String {
    val o = JSONObject()
    o.put("hasTrack", hasTrack)
    o.put("trackId", trackId)
    o.put("title", title)
    o.put("artist", artist)
    o.put("artwork", artwork)
    o.put("isPlaying", isPlaying)
    o.put("durationMs", durationMs)
    o.put("positionMs", positionMs)
    o.put("updatedAtMs", updatedAtMs)
    return o.toString()
  }

  companion object {
    fun fromJson(json: String?): WidgetState {
      if (json.isNullOrEmpty()) return WidgetState()
      return try {
        val o = JSONObject(json)
        WidgetState(
          hasTrack = o.optBoolean("hasTrack", false),
          trackId = o.optString("trackId", ""),
          title = o.optString("title", ""),
          artist = o.optString("artist", ""),
          artwork = o.optString("artwork", ""),
          isPlaying = o.optBoolean("isPlaying", false),
          durationMs = o.optLong("durationMs", 0L),
          positionMs = o.optLong("positionMs", 0L),
          updatedAtMs = o.optLong("updatedAtMs", 0L)
        )
      } catch (e: Exception) {
        WidgetState()
      }
    }
  }
}

object WidgetStateStore {
  private const val PREFS = "music_widget_state"
  private const val KEY = "now_playing"

  fun read(context: Context): WidgetState {
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    return WidgetState.fromJson(prefs.getString(KEY, null))
  }

  fun write(context: Context, state: WidgetState) {
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    prefs.edit().putString(KEY, state.toJson()).apply()
  }
}
EOF

cat > $K/ArtworkLoader.kt <<'EOF'
package expo.modules.musicwidget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import android.util.Log
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Loads widget artwork from http(s), file:// or data:image sources, downsamples it
 * once, and caches the downsampled JPEG on disk. Widget bitmaps count against the
 * system's per-widget memory budget, so the decoded size is capped.
 */
object ArtworkLoader {
  private const val TAG = "MusicWidget"
  private const val MAX_EDGE_PX = 640
  private const val MAX_DOWNLOAD_BYTES = 8 * 1024 * 1024
  private const val MAX_CACHE_FILES = 12

  @Volatile private var memSource: String? = null
  @Volatile private var memBitmap: Bitmap? = null

  private fun cacheDir(context: Context): File {
    val dir = File(context.applicationContext.cacheDir, "music_widget_art")
    if (!dir.exists()) dir.mkdirs()
    return dir
  }

  private fun keyFor(source: String): String {
    val digest = MessageDigest.getInstance("SHA-1").digest(source.toByteArray())
    return digest.joinToString("") { "%02x".format(it) }
  }

  /** Fast path: memory or disk cache only. Never touches the network. */
  fun peek(context: Context, source: String): Bitmap? {
    if (source.isEmpty()) return null
    if (source == memSource) return memBitmap
    val file = File(cacheDir(context), keyFor(source) + ".jpg")
    if (!file.exists()) return null
    val bitmap = BitmapFactory.decodeFile(file.absolutePath) ?: return null
    memSource = source
    memBitmap = bitmap
    return bitmap
  }

  /** Full path: may download or read the original. Call off the main thread. */
  fun load(context: Context, source: String): Bitmap? {
    if (source.isEmpty()) return null
    peek(context, source)?.let { return it }
    return try {
      val raw = readBytes(source) ?: return null
      val bitmap = decodeDownsampled(raw) ?: return null
      val file = File(cacheDir(context), keyFor(source) + ".jpg")
      FileOutputStream(file).use { out ->
        bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)
      }
      trimCache(context)
      memSource = source
      memBitmap = bitmap
      bitmap
    } catch (t: Throwable) {
      Log.w(TAG, "artwork load failed", t)
      null
    }
  }

  private fun readBytes(source: String): ByteArray? {
    return when {
      source.startsWith("http://") || source.startsWith("https://") -> download(source)
      source.startsWith("file://") -> {
        val path = Uri.parse(source).path ?: return null
        val file = File(path)
        if (file.exists()) file.readBytes() else null
      }
      source.startsWith("data:image") -> {
        val comma = source.indexOf(',')
        if (comma < 0) null else Base64.decode(source.substring(comma + 1), Base64.DEFAULT)
      }
      else -> null
    }
  }

  private fun download(url: String): ByteArray? {
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.connectTimeout = 8000
    conn.readTimeout = 10000
    conn.instanceFollowRedirects = true
    try {
      if (conn.responseCode !in 200..299) return null
      val out = ByteArrayOutputStream()
      val buffer = ByteArray(16 * 1024)
      conn.inputStream.use { input ->
        while (true) {
          val read = input.read(buffer)
          if (read < 0) break
          out.write(buffer, 0, read)
          if (out.size() > MAX_DOWNLOAD_BYTES) return null
        }
      }
      return out.toByteArray()
    } finally {
      conn.disconnect()
    }
  }

  private fun decodeDownsampled(data: ByteArray): Bitmap? {
    val bounds = BitmapFactory.Options()
    bounds.inJustDecodeBounds = true
    BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sample = 1
    while (bounds.outWidth / (sample * 2) >= MAX_EDGE_PX && bounds.outHeight / (sample * 2) >= MAX_EDGE_PX) {
      sample *= 2
    }
    val opts = BitmapFactory.Options()
    opts.inSampleSize = sample
    val decoded = BitmapFactory.decodeByteArray(data, 0, data.size, opts) ?: return null
    val longest = maxOf(decoded.width, decoded.height)
    if (longest <= MAX_EDGE_PX) return decoded
    val scale = MAX_EDGE_PX.toFloat() / longest
    val w = maxOf(1, (decoded.width * scale).toInt())
    val h = maxOf(1, (decoded.height * scale).toInt())
    return Bitmap.createScaledBitmap(decoded, w, h, true)
  }

  private fun trimCache(context: Context) {
    val files = cacheDir(context).listFiles() ?: return
    if (files.size <= MAX_CACHE_FILES) return
    files.sortedBy { it.lastModified() }
      .take(files.size - MAX_CACHE_FILES)
      .forEach { it.delete() }
  }
}
EOF

cat > $K/WidgetUpdater.kt <<'EOF'
package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.util.Log
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

object WidgetUpdater {
  private const val TAG = "MusicWidget"
  private val executor = Executors.newSingleThreadExecutor()
  private val generation = AtomicInteger(0)

  /** Re-renders every Hero widget from the stored state. Bursts are coalesced. */
  fun updateAll(context: Context) {
    val app = context.applicationContext
    val gen = generation.incrementAndGet()
    executor.execute {
      if (gen != generation.get()) return@execute
      try {
        val manager = AppWidgetManager.getInstance(app)
        val ids = manager.getAppWidgetIds(ComponentName(app, HeroWidgetProvider::class.java))
        if (ids.isEmpty()) return@execute
        val state = WidgetStateStore.read(app)
        val art = if (state.hasTrack) ArtworkLoader.load(app, state.artwork) else null
        for (id in ids) {
          manager.updateAppWidget(id, WidgetRenderer.buildHero(app, state, art))
        }
      } catch (t: Throwable) {
        Log.w(TAG, "widget update failed", t)
      }
    }
  }
}
EOF

cat > $K/WidgetRenderer.kt <<'EOF'
package expo.modules.musicwidget

import android.content.Context
import android.graphics.Bitmap
import android.widget.RemoteViews

object WidgetRenderer {
  fun buildHero(context: Context, state: WidgetState, art: Bitmap?): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.mw_hero)

    if (state.hasTrack) {
      views.setTextViewText(R.id.mw_title, state.title.ifEmpty { context.getString(R.string.mw_unknown_title) })
      views.setTextViewText(R.id.mw_artist, state.artist.ifEmpty { context.getString(R.string.mw_unknown_artist) })
    } else {
      views.setTextViewText(R.id.mw_title, context.getString(R.string.mw_default_title))
      views.setTextViewText(R.id.mw_artist, context.getString(R.string.mw_default_artist))
    }

    if (art != null) {
      views.setImageViewBitmap(R.id.mw_art, art)
    } else {
      views.setImageViewResource(R.id.mw_art, R.drawable.mw_art_placeholder)
    }

    if (state.isPlaying) {
      views.setImageViewResource(R.id.mw_play, R.drawable.mw_ic_pause)
      views.setContentDescription(R.id.mw_play, context.getString(R.string.mw_cd_pause))
    } else {
      views.setImageViewResource(R.id.mw_play, R.drawable.mw_ic_play)
      views.setContentDescription(R.id.mw_play, context.getString(R.string.mw_cd_play))
    }

    views.setOnClickPendingIntent(
      R.id.mw_prev,
      PlaybackActions.serviceIntent(context, PlaybackActions.PREVIOUS_TRACK)
    )
    views.setOnClickPendingIntent(
      R.id.mw_play,
      PlaybackActions.serviceIntent(context, PlaybackActions.TOGGLE)
    )
    views.setOnClickPendingIntent(
      R.id.mw_next,
      PlaybackActions.serviceIntent(context, PlaybackActions.NEXT_TRACK)
    )
    PlaybackActions.openAppIntent(context)?.let {
      views.setOnClickPendingIntent(R.id.mw_scrim, it)
    }

    return views
  }
}
EOF

cat > $K/HeroWidgetProvider.kt <<'EOF'
package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context

class HeroWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    val app = context.applicationContext
    val state = WidgetStateStore.read(app)
    // Quick first paint from caches only (no network on the receiver thread).
    val art = if (state.hasTrack) ArtworkLoader.peek(app, state.artwork) else null
    for (id in appWidgetIds) {
      appWidgetManager.updateAppWidget(id, WidgetRenderer.buildHero(app, state, art))
    }
    // Then fetch anything missing in the background.
    WidgetUpdater.updateAll(app)
  }
}
EOF

cat > $K/MusicWidgetModule.kt <<'EOF'
package expo.modules.musicwidget

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MusicWidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MusicWidget")

    Function("ping") {
      "pong from MusicWidget native module"
    }

    // Takes a JSON string (see WidgetState). Returns true when it was applied.
    Function("setState") { json: String ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        false
      } else {
        val state = WidgetState.fromJson(json).copy(updatedAtMs = System.currentTimeMillis())
        WidgetStateStore.write(context, state)
        WidgetUpdater.updateAll(context)
        true
      }
    }

    Function("clear") {
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        false
      } else {
        WidgetStateStore.write(context, WidgetState())
        WidgetUpdater.updateAll(context)
        true
      }
    }
  }
}
EOF

cat > $R/values/strings.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="mw_hero_label">Music Hero (v2)</string>
    <string name="mw_hero_description">Full-artwork player with controls</string>
    <string name="mw_cd_prev">Previous track</string>
    <string name="mw_cd_play">Play</string>
    <string name="mw_cd_pause">Pause</string>
    <string name="mw_cd_next">Next track</string>
    <string name="mw_default_title">Nothing playing</string>
    <string name="mw_default_artist">Tap to open Music</string>
    <string name="mw_unknown_title">Unknown title</string>
    <string name="mw_unknown_artist">Unknown artist</string>
</resources>
EOF

# ---------------------------------------------------------------- JS side
cat > $M/index.ts <<'EOF'
import { requireOptionalNativeModule } from "expo-modules-core";

export type MusicWidgetState = {
  hasTrack: boolean;
  trackId: string;
  title: string;
  artist: string;
  artwork: string;
  isPlaying: boolean;
  durationMs: number;
  positionMs: number;
};

type MusicWidgetNative = {
  ping(): string;
  setState(json: string): boolean;
  clear(): boolean;
};

const native = requireOptionalNativeModule<MusicWidgetNative>("MusicWidget");

export function ping(): string {
  return native ? native.ping() : "native-module-missing";
}

export function setWidgetState(state: MusicWidgetState): boolean {
  if (!native) return false;
  try {
    return native.setState(JSON.stringify(state));
  } catch (e) {
    return false;
  }
}

export function clearWidgetState(): boolean {
  if (!native) return false;
  try {
    return native.clear();
  } catch (e) {
    return false;
  }
}

export default native;
EOF

cat > src/services/widgetBridgeState.js <<'EOF'
// Pure helpers for the widget bridge (no imports, so they are unit-testable).

const firstArtist = (artist) => {
  if (typeof artist !== "string") return "";
  const first = artist.split(",")[0].trim();
  return first || artist.trim();
};

const toMs = (seconds) => {
  const n = Number(seconds);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : 0;
};

/** Builds the JSON-safe state object the native widget expects. */
export const buildWidgetState = (player, progress) => {
  const track = player?.currentTrack;
  if (!track) {
    return {
      hasTrack: false,
      trackId: "",
      title: "",
      artist: "",
      artwork: "",
      isPlaying: false,
      durationMs: 0,
      positionMs: 0,
    };
  }
  const durationSeconds = progress?.duration || track.duration || 0;
  return {
    hasTrack: true,
    trackId: String(track._id || track.id || ""),
    title: typeof track.title === "string" ? track.title : "",
    artist: firstArtist(track.artist),
    artwork: String(track.cover || track.artwork || ""),
    isPlaying: Boolean(player.isPlaying),
    durationMs: toMs(durationSeconds),
    positionMs: toMs(progress?.position),
  };
};

/** Fields whose change should trigger a native update (position is excluded). */
export const widgetStateKey = (state) =>
  [
    state.hasTrack ? 1 : 0,
    state.trackId,
    state.title,
    state.artist,
    state.artwork,
    state.isPlaying ? 1 : 0,
    state.durationMs,
  ].join("|");
EOF

cat > src/services/widgetBridge.js <<'EOF'
import { Platform } from "react-native";

import { usePlayer, useProgress } from "@store/player";

import { setWidgetState } from "../../modules/music-widget";
import { buildWidgetState, widgetStateKey } from "./widgetBridgeState";

let lastKey = "";

const push = () => {
  const state = buildWidgetState(usePlayer.getState(), useProgress.getState());
  const key = widgetStateKey(state);
  if (key === lastKey) return;
  lastKey = key;
  setWidgetState(state);
};

/**
 * Pushes now-playing changes to the native widget. Returns a stop function.
 * Position ticks are intentionally ignored; only duration changes are pushed.
 */
export const startWidgetBridge = () => {
  if (Platform.OS !== "android") return () => {};

  push();
  const stopPlayer = usePlayer.subscribe(push);
  const stopProgress = useProgress.subscribe((state, prev) => {
    if (state.duration !== prev.duration) push();
  });

  return () => {
    stopPlayer();
    stopProgress();
    lastKey = "";
  };
};
EOF

cat > test/widget/widgetBridgeState.test.mjs <<'EOF'
import assert from "node:assert/strict";
import test from "node:test";

import {
  buildWidgetState,
  widgetStateKey,
} from "../../src/services/widgetBridgeState.js";

test("no current track yields an empty state", () => {
  const state = buildWidgetState({ currentTrack: null, isPlaying: true }, {});
  assert.equal(state.hasTrack, false);
  assert.equal(state.isPlaying, false);
  assert.equal(state.title, "");
});

test("maps track fields, first artist, cover and ms durations", () => {
  const state = buildWidgetState(
    {
      currentTrack: {
        _id: "abc",
        title: "Song",
        artist: "A, B",
        cover: "https://x/y.jpg",
        duration: 200,
      },
      isPlaying: true,
    },
    { duration: 215.4, position: 12.5 },
  );
  assert.deepEqual(state, {
    hasTrack: true,
    trackId: "abc",
    title: "Song",
    artist: "A",
    artwork: "https://x/y.jpg",
    isPlaying: true,
    durationMs: 215400,
    positionMs: 12500,
  });
});

test("falls back to artwork and track duration, tolerates bad numbers", () => {
  const state = buildWidgetState(
    {
      currentTrack: { id: 7, title: "T", artist: "Solo", artwork: "file:///a.png", duration: 90 },
      isPlaying: false,
    },
    { duration: 0, position: NaN },
  );
  assert.equal(state.trackId, "7");
  assert.equal(state.artwork, "file:///a.png");
  assert.equal(state.durationMs, 90000);
  assert.equal(state.positionMs, 0);
});

test("key ignores position but reacts to play state and track changes", () => {
  const player = { currentTrack: { _id: "1", title: "T", artist: "A" }, isPlaying: true };
  const a = widgetStateKey(buildWidgetState(player, { duration: 100, position: 1 }));
  const b = widgetStateKey(buildWidgetState(player, { duration: 100, position: 50 }));
  const c = widgetStateKey(buildWidgetState({ ...player, isPlaying: false }, { duration: 100, position: 50 }));
  assert.equal(a, b);
  assert.notEqual(b, c);
});
EOF

# --- wire the bridge into _layout.jsx (each FIND must match exactly once) ---
node - <<'NODE_EOF'
const fs = require("fs");
const file = "src/app/_layout.jsx";
let src = fs.readFileSync(file, "utf8");
const edits = [
  [
    'import { usePlayer } from "@store/player";',
    'import { usePlayer } from "@store/player";\nimport { startWidgetBridge } from "@services/widgetBridge";',
  ],
  [
    "const widgetSub = initWidgetInteractionListener();",
    "const widgetSub = initWidgetInteractionListener();\n    const stopWidgetBridge = startWidgetBridge();",
  ],
  [
    "widgetSub?.remove?.();",
    "widgetSub?.remove?.();\n      stopWidgetBridge?.();",
  ],
];
for (const [find, replace] of edits) {
  const count = src.split(find).length - 1;
  if (count !== 1) {
    console.error("ABORT: expected exactly 1 match, found " + count + " for: " + find);
    process.exit(1);
  }
  src = src.replace(find, () => replace);
}
fs.writeFileSync(file, src);
console.log("OK edited " + file);
NODE_EOF

echo
echo "=== created/changed ==="
git status --short || true
echo
echo "=== unit test ==="
node --test test/widget/widgetBridgeState.test.mjs 2>&1 | tail -15
echo
echo "=== xml check ==="
if command -v python3 >/dev/null 2>&1; then
  python3 -c "import sys, xml.dom.minidom as m; m.parse(sys.argv[1])" $R/values/strings.xml && echo "OK strings.xml"
else
  echo "python3 not found: skipped"
fi
