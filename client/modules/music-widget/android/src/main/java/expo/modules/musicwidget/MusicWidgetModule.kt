package expo.modules.musicwidget

import android.os.SystemClock
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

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

    // Takes a JSON string (see WidgetConfig). Returns true when it was applied.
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
  }
}
