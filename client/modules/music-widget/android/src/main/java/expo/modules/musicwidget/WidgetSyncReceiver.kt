package expo.modules.musicwidget

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.SystemClock

/**
 * Receives playback snapshots broadcast by the expo-music foreground service.
 * The service owns playback and sends updates even when no JS runtime is alive.
 */
class WidgetSyncReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val app = context.applicationContext
    when (intent?.action) {
      ACTION_STATE -> handleState(app, intent.getStringExtra(EXTRA_STATE))
      ACTION_QUEUE -> handleQueue(app, intent.getStringExtra(EXTRA_QUEUE))
    }
  }

  private fun handleState(app: Context, json: String?) {
    if (json.isNullOrEmpty()) return
    val now = System.currentTimeMillis()
    val parsed = WidgetState.fromJson(json)
    val incoming = if (parsed.hasTrack && parsed.updatedAtMs <= 0L) {
      parsed.copy(updatedAtMs = now)
    } else {
      parsed
    }
    val current = WidgetStateStore.read(app)
    val boot = PlaybackMath.bootTimeMs(now, SystemClock.elapsedRealtime())
    if (!UpdatePolicy.isRedundant(current, incoming, now, boot)) {
      WidgetStateStore.write(app, incoming)
      WidgetUpdater.updateAll(app, "player")
    }
  }

  private fun handleQueue(app: Context, json: String?) {
    if (json == null) return
    WidgetQueueStore.set(app, WidgetQueueStore.parse(json))
  }

  companion object {
    const val ACTION_STATE = "expo.modules.music.action.WIDGET_STATE"
    const val ACTION_QUEUE = "expo.modules.music.action.WIDGET_QUEUE"
    const val EXTRA_STATE = "state"
    const val EXTRA_QUEUE = "queue"
  }
}
