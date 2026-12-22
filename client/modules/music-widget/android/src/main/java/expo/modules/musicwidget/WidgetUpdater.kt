package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.os.SystemClock
import android.util.Log
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

object WidgetUpdater {
  private const val TAG = "MusicWidget"
  private val executor = Executors.newSingleThreadExecutor()
  private val generation = AtomicInteger(0)

  /** What was last sent to each widget, so identical renders are skipped (less flicker). */
  private val lastSignature = ConcurrentHashMap<Int, String>()

  fun forget(ids: IntArray) {
    for (id in ids) lastSignature.remove(id)
    WidgetLayouts.forget(ids)
  }

  /** Synchronous render from caches only. Safe to call from a broadcast receiver. */
  fun renderNow(context: Context, ids: IntArray, reason: String, force: Boolean) {
    val app = context.applicationContext
    val manager = AppWidgetManager.getInstance(app)
    val state = WidgetStateStore.read(app)
    val art = if (state.hasTrack) ArtworkLoader.peek(app, state.artwork) else null
    renderIds(app, manager, ids, state, art, reason, force)
  }

  /** Re-renders every Hero widget from the stored state. Bursts are coalesced. */
  fun updateAll(context: Context, reason: String) {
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
        renderIds(app, manager, ids, state, art, reason, false)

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

  private fun renderIds(
    app: Context,
    manager: AppWidgetManager,
    ids: IntArray,
    state: WidgetState,
    art: Bitmap?,
    reason: String,
    force: Boolean
  ) {
    val now = System.currentTimeMillis()
    val stale = PlaybackMath.isStale(state.updatedAtMs, PlaybackMath.bootTimeMs(now, SystemClock.elapsedRealtime()))
    val scrim = WidgetConfigStore.read(app).scrimPercent
    for (id in ids) {
      val sizeClass = WidgetLayouts.sizeClassFor(manager, id)
      val signature = listOf(
        sizeClass.name, state.hasTrack, state.trackId, state.title, state.artist,
        state.artwork, art != null, state.isPlaying, stale, state.durationMs,
        state.positionMs, state.updatedAtMs, scrim
      ).joinToString("|")
      if (!force && lastSignature[id] == signature) continue
      manager.updateAppWidget(id, WidgetRenderer.buildHero(app, sizeClass, state, art))
      lastSignature[id] = signature
      WidgetLayouts.remember(id, sizeClass)
      Log.d(TAG, "render id=$id reason=$reason size=$sizeClass hasTrack=${state.hasTrack} playing=${state.isPlaying} art=${art != null}")
    }
  }
}
