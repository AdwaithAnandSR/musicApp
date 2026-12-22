package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.os.SystemClock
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
        if (ids.isEmpty()) {
          ProgressTicker.stop()
          return@execute
        }
        val state = WidgetStateStore.read(app)
        val art = if (state.hasTrack) ArtworkLoader.load(app, state.artwork) else null
        for (id in ids) {
          manager.updateAppWidget(id, WidgetRenderer.buildHero(app, state, art))
        }
        val now = System.currentTimeMillis()
        val stale = PlaybackMath.isStale(state.updatedAtMs, PlaybackMath.bootTimeMs(now, SystemClock.elapsedRealtime()))
        if (state.hasTrack && state.isPlaying && !stale) {
          ProgressTicker.start(app)
        } else {
          ProgressTicker.stop()
        }
      } catch (t: Throwable) {
        Log.w(TAG, "widget update failed", t)
      }
    }
  }
}
