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

    // Takes a JSON string (see WidgetConfig). Returns true when it was applied.
    Function("setConfig") { json: String ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        false
      } else {
        WidgetConfigStore.write(context, WidgetConfig.fromJson(json))
        WidgetUpdater.updateAll(context)
        true
      }
    }
  }
}
