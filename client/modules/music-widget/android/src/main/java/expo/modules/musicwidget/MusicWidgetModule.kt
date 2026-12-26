package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.os.SystemClock
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

class MusicWidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MusicWidget")

    Function("ping") {
      "pong from MusicWidget native module"
    }

    // Takes a JSON string (see WidgetState). Returns true when it was applied or redundant.
    Function("setState") { json: String ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        false
      } else {
        val now = System.currentTimeMillis()
        val incoming = WidgetState.fromJson(json).copy(updatedAtMs = now)
        val current = WidgetStateStore.read(context)
        val boot = PlaybackMath.bootTimeMs(now, SystemClock.elapsedRealtime())
        if (!UpdatePolicy.isRedundant(current, incoming, now, boot)) {
          WidgetStateStore.write(context, incoming)
          WidgetUpdater.updateAll(context, "state")
        }
        true
      }
    }

    // Takes a JSON array of queue items [{ id, title, artist, artwork, durationMs }].
    Function("setQueue") { json: String ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        false
      } else {
        WidgetQueueStore.set(context, WidgetQueueStore.parse(json))
        true
      }
    }

    // Takes the Music Player widget UI state as JSON (see PlayerWidgetState).
    Function("setWidgetPlayer") { json: String ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        false
      } else {
        PlayerWidgetStore.set(context, PlayerWidgetState.fromJson(json))
        WidgetUpdater.updateAll(context, "playerWidget")
        true
      }
    }

    // Takes the current track's lyrics as JSON (see LyricsStore.parse).
    Function("setLyrics") { json: String ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        false
      } else {
        LyricsStore.set(LyricsStore.parse(json))
        WidgetUpdater.updateAll(context, "lyrics")
        true
      }
    }

    Function("clear") {
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        false
      } else {
        WidgetStateStore.write(context, WidgetState())
        WidgetUpdater.updateAll(context, "clear")
        true
      }
    }

    // Global defaults. Takes a JSON string (see WidgetConfig).
    Function("setConfig") { json: String ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        false
      } else {
        WidgetConfigStore.write(context, WidgetConfig.fromJson(json))
        WidgetUpdater.updateAll(context, "config")
        true
      }
    }

    // Lists placed widgets as a JSON array: [{ id, kind, widthDp, heightDp }].
    Function("getWidgets") {
      val context = appContext.reactContext?.applicationContext
      val result = JSONArray()
      if (context != null) {
        val manager = AppWidgetManager.getInstance(context)
        for (target in WidgetRegistry.targets(context, manager)) {
          val (width, height) = WidgetLayouts.dimensions(manager, target.id)
          val o = JSONObject()
          o.put("id", target.id)
          o.put("kind", target.kind.name)
          o.put("widthDp", width)
          o.put("heightDp", height)
          result.put(o)
        }
      }
      result.toString()
    }

    // Per-widget overrides. Takes the widget id and a JSON string (see InstanceConfig).
    Function("setInstanceConfig") { id: Int, json: String ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        false
      } else {
        InstanceConfigStore.set(context, id, InstanceConfig.fromJson(json))
        WidgetUpdater.updateAll(context, "instanceConfig")
        true
      }
    }
  }
}
