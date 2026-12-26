package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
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

  /** Last data revision sent to the Music Player widget's playlist/song ListView. */
  private val lastListSignature = ConcurrentHashMap<Int, String>()

  fun forget(ids: IntArray) {
    for (id in ids) {
      lastSignature.remove(id)
      lastListSignature.remove(id)
    }
    WidgetLayouts.forget(ids)
  }

  /** Synchronous render from caches only. Safe to call from a broadcast receiver. */
  fun renderNow(context: Context, kind: WidgetKind, ids: IntArray, reason: String, force: Boolean) {
    val app = context.applicationContext
    val manager = AppWidgetManager.getInstance(app)
    val state = WidgetStateStore.read(app)
    val art = if (state.hasTrack) ArtworkLoader.peek(app, state.artwork) else null
    val targets = ids.map { WidgetTarget(it, kind) }
    renderTargets(app, manager, targets, state, art, reason, force)
  }

  /** Re-renders every placed widget from the stored state. Bursts are coalesced. */
  fun updateAll(context: Context, reason: String) {
    val app = context.applicationContext
    val gen = generation.incrementAndGet()
    executor.execute {
      if (gen != generation.get()) return@execute
      try {
        val manager = AppWidgetManager.getInstance(app)
        val targets = WidgetRegistry.targets(app, manager)
        if (targets.isEmpty()) {
          ProgressTicker.stop()
          LyricsTicker.stop()
          return@execute
        }
        val state = WidgetStateStore.read(app)
        val art = if (state.hasTrack) ArtworkLoader.load(app, state.artwork) else null
        renderTargets(app, manager, targets, state, art, reason, false)

        val now = System.currentTimeMillis()
        val stale = PlaybackMath.isStale(state.updatedAtMs, PlaybackMath.bootTimeMs(now, SystemClock.elapsedRealtime()))
        if (state.hasTrack && state.isPlaying && !stale) {
          ProgressTicker.start(app)
        } else {
          ProgressTicker.stop()
        }
        LyricsTicker.refresh(app)
      } catch (t: Throwable) {
        Log.w(TAG, "widget update failed", t)
      }
    }
  }

  private fun renderTargets(
    app: Context,
    manager: AppWidgetManager,
    targets: List<WidgetTarget>,
    state: WidgetState,
    art: Bitmap?,
    reason: String,
    force: Boolean
  ) {
    val now = System.currentTimeMillis()
    val stale = PlaybackMath.isStale(state.updatedAtMs, PlaybackMath.bootTimeMs(now, SystemClock.elapsedRealtime()))
    for (target in targets) {
      val (width, height) = WidgetLayouts.dimensions(manager, target.id)
      val layout = WidgetLayouts.layoutFor(target.kind, width, height)
      val sizeClass = SizeClassifier.classify(width, height)
      val playerMode = if (target.kind == WidgetKind.PLAYER) sizeClass.name else ""
      val scrim = InstanceConfigStore.effectiveScrimPercent(app, target.id)
      val signature = listOf(
        target.kind.name, layout, state.hasTrack, state.trackId, state.title, state.artist,
        state.artwork, art != null, state.isPlaying, stale, state.durationMs,
        state.positionMs, state.updatedAtMs, state.queueBoundaryState,
        state.queueBoundaryAttempt, state.queueBoundaryMaxAttempts, scrim,
        state.timerEndMs, PlayerWidgetStore.version(), LyricsStore.version(), playerMode
      ).joinToString("|")
      if (!force && lastSignature[target.id] == signature) continue
      manager.updateAppWidget(
        target.id,
        WidgetRenderer.build(app, target.id, target.kind, layout, sizeClass, state, art)
      )
      if (target.kind == WidgetKind.PLAYER && layout == R.layout.mw_player) {
        val listSignature =
          "${state.trackId}|${state.artwork}|${art != null}|${PlayerWidgetStore.version()}"
        if (lastListSignature[target.id] != listSignature) {
          manager.notifyAppWidgetViewDataChanged(target.id, R.id.mw_player_list)
          lastListSignature[target.id] = listSignature
        }
      } else if (target.kind == WidgetKind.PLAYER) {
        lastListSignature.remove(target.id)
      }
      lastSignature[target.id] = signature
      WidgetLayouts.remember(target.id, layout)
      Log.d(TAG, "render id=${target.id} kind=${target.kind} reason=$reason hasTrack=${state.hasTrack} playing=${state.isPlaying} art=${art != null}")
    }
  }
}
