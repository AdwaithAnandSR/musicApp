package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.widget.RemoteViews

/**
 * Advances the progress bar once a second while music plays and the screen is on.
 * Uses partial updates (only the progress bar changes). Time labels use a
 * Chronometer and need no ticking.
 */
object ProgressTicker {
  private const val TICK_MS = 1000L

  private val handler = Handler(Looper.getMainLooper())
  private var running = false
  private var appContext: Context? = null

  private val tick = object : Runnable {
    override fun run() {
      val app = appContext
      if (app == null || !running) return
      val keepGoing = tickOnce(app)
      if (keepGoing) {
        handler.postDelayed(this, TICK_MS)
      } else {
        running = false
      }
    }
  }

  @Synchronized
  fun start(context: Context) {
    appContext = context.applicationContext
    if (running) return
    running = true
    handler.postDelayed(tick, TICK_MS)
  }

  @Synchronized
  fun stop() {
    running = false
    handler.removeCallbacks(tick)
  }

  /** Returns false when ticking is no longer needed. */
  private fun tickOnce(app: Context): Boolean {
    val state = WidgetStateStore.read(app)
    val now = System.currentTimeMillis()
    val boot = PlaybackMath.bootTimeMs(now, SystemClock.elapsedRealtime())
    if (!state.hasTrack || !state.isPlaying || PlaybackMath.isStale(state.updatedAtMs, boot)) {
      return false
    }
    val manager = AppWidgetManager.getInstance(app)
    val ids = manager.getAppWidgetIds(ComponentName(app, HeroWidgetProvider::class.java))
    if (ids.isEmpty()) return false

    val power = app.getSystemService(Context.POWER_SERVICE) as PowerManager
    if (power.isInteractive) {
      val pos = PlaybackMath.currentPositionMs(true, state.positionMs, state.durationMs, state.updatedAtMs, now)
      val permille = PlaybackMath.progressPermille(pos, state.durationMs)
      for (id in ids) {
        val sizeClass = WidgetLayouts.recall(id) ?: continue
        if (!SizeClassifier.hasProgressBar(sizeClass)) continue
        val views = RemoteViews(app.packageName, WidgetLayouts.layoutFor(sizeClass))
        views.setProgressBar(R.id.mw_progress, 1000, permille, false)
        manager.partiallyUpdateAppWidget(id, views)
      }
    }
    return true
  }
}
