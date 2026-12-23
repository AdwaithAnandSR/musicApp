package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.widget.RemoteViews

/**
 * Changes the lyric lines of lyrics widgets exactly when the song reaches the next
 * line, using the playback position anchor (no JS involved). Timers use uptime, so
 * they simply pause while the device sleeps and cost nothing.
 */
object LyricsTicker {
  private const val SCREEN_OFF_POLL_MS = 2000L

  private val handler = Handler(Looper.getMainLooper())
  private var appContext: Context? = null
  private val run = Runnable { tick() }

  /** Re-plans the next line change. Call after any state or lyrics change. */
  fun refresh(context: Context) {
    appContext = context.applicationContext
    handler.removeCallbacks(run)
    handler.post(run)
  }

  fun stop() {
    handler.removeCallbacks(run)
  }

  private fun tick() {
    val app = appContext ?: return
    val manager = AppWidgetManager.getInstance(app)
    val targets = WidgetRegistry.targets(app, manager).filter { it.kind == WidgetKind.LYRICS }
    val state = WidgetStateStore.read(app)
    if (targets.isEmpty() || !state.hasTrack) return

    val now = System.currentTimeMillis()
    val stale = PlaybackMath.isStale(state.updatedAtMs, PlaybackMath.bootTimeMs(now, SystemClock.elapsedRealtime()))
    val playing = state.isPlaying && !stale
    val position = PlaybackMath.currentPositionMs(playing, state.positionMs, state.durationMs, state.updatedAtMs, now)
    val power = app.getSystemService(Context.POWER_SERVICE) as PowerManager
    val interactive = power.isInteractive

    if (interactive) {
      for (target in targets) {
        val layout = WidgetLayouts.recall(target.id) ?: continue
        if (!WidgetLayouts.isLyrics(layout)) continue
        val views = RemoteViews(app.packageName, layout)
        WidgetRenderer.bindLyricsTexts(app, views, state, position)
        manager.partiallyUpdateAppWidget(target.id, views)
      }
    }

    // Only a playing, synced track has line changes ahead.
    if (!playing) return
    val lyrics = LyricsStore.get()
    val following = lyrics != null &&
      lyrics.trackId == state.trackId &&
      lyrics.status == LyricsStatus.READY &&
      lyrics.synced &&
      lyrics.lines.isNotEmpty()
    if (!following) return
    val delay = if (interactive) {
      LyricsMath.nextChangeDelayMs(lyrics!!.lines, position)
    } else {
      SCREEN_OFF_POLL_MS
    }
    if (delay < 0L) return
    handler.postDelayed(run, delay)
  }
}
