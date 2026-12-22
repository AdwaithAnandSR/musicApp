package expo.modules.musicwidget

import android.content.Context
import android.graphics.Bitmap
import android.os.SystemClock
import android.text.format.DateUtils
import android.view.View
import android.widget.RemoteViews
import kotlin.math.max
import kotlin.math.roundToInt

object WidgetRenderer {
  @Volatile private var lumBitmap: Bitmap? = null
  @Volatile private var lumValue: Double = 0.0

  /**
   * One binding routine for every layout. Views that a layout does not contain are
   * ignored by RemoteViews, so a compact layout simply has fewer things to show.
   */
  fun buildHero(context: Context, sizeClass: SizeClass, state: WidgetState, art: Bitmap?): RemoteViews {
    val views = RemoteViews(context.packageName, WidgetLayouts.layoutFor(sizeClass))
    val config = WidgetConfigStore.read(context)

    val now = System.currentTimeMillis()
    val elapsed = SystemClock.elapsedRealtime()
    val stale = PlaybackMath.isStale(state.updatedAtMs, PlaybackMath.bootTimeMs(now, elapsed))
    val playing = state.hasTrack && state.isPlaying && !stale
    val position = PlaybackMath.currentPositionMs(playing, state.positionMs, state.durationMs, state.updatedAtMs, now)

    // Text
    if (state.hasTrack) {
      views.setTextViewText(R.id.mw_title, state.title.ifEmpty { context.getString(R.string.mw_unknown_title) })
      views.setTextViewText(R.id.mw_artist, state.artist.ifEmpty { context.getString(R.string.mw_unknown_artist) })
    } else {
      views.setTextViewText(R.id.mw_title, context.getString(R.string.mw_default_title))
      views.setTextViewText(R.id.mw_artist, context.getString(R.string.mw_default_artist))
    }

    // Artwork and contrast-aware scrim
    if (art != null) {
      views.setImageViewBitmap(R.id.mw_art, art)
    } else {
      views.setImageViewResource(R.id.mw_art, R.drawable.mw_art_placeholder)
    }
    val userScrim = config.scrimPercent / 100f
    val minScrim = if (art != null) Contrast.minScrimForWhiteText(textZoneLuminance(art)) else 0f
    val scrimAlpha = (max(userScrim, minScrim) * 255f).roundToInt().coerceIn(0, 255)
    views.setInt(R.id.mw_scrim, "setImageAlpha", scrimAlpha)

    // Play / pause button
    if (playing) {
      views.setImageViewResource(R.id.mw_play, R.drawable.mw_ic_pause)
      views.setContentDescription(R.id.mw_play, context.getString(R.string.mw_cd_pause))
    } else {
      views.setImageViewResource(R.id.mw_play, R.drawable.mw_ic_play)
      views.setContentDescription(R.id.mw_play, context.getString(R.string.mw_cd_play))
    }

    // Progress bar (not in the tiny layout)
    views.setProgressBar(
      R.id.mw_progress,
      1000,
      if (state.hasTrack) PlaybackMath.progressPermille(position, state.durationMs) else 0,
      false
    )

    // Time labels (only the full and large layouts contain them)
    if (state.hasTrack) {
      views.setViewVisibility(R.id.mw_time_row, View.VISIBLE)
      views.setTextViewText(
        R.id.mw_duration,
        if (state.durationMs > 0L) DateUtils.formatElapsedTime(state.durationMs / 1000L) else "--:--"
      )
      // The Chronometer counts on its own while playing. When paused it must not be
      // shown (a stopped Chronometer drifts if the launcher re-inflates it).
      views.setChronometer(R.id.mw_elapsed, elapsed - position, null, playing)
      if (playing) {
        views.setViewVisibility(R.id.mw_elapsed, View.VISIBLE)
        views.setViewVisibility(R.id.mw_elapsed_static, View.GONE)
      } else {
        views.setViewVisibility(R.id.mw_elapsed, View.GONE)
        views.setViewVisibility(R.id.mw_elapsed_static, View.VISIBLE)
        views.setTextViewText(R.id.mw_elapsed_static, DateUtils.formatElapsedTime(position / 1000L))
      }
    } else {
      views.setViewVisibility(R.id.mw_time_row, View.GONE)
    }

    // Clicks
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

  /** Average luminance of the middle-to-lower part of the artwork (where text sits). */
  private fun textZoneLuminance(bitmap: Bitmap): Double {
    if (bitmap === lumBitmap) return lumValue
    val cols = 16
    val rows = 8
    val pixels = IntArray(cols * rows)
    var i = 0
    for (r in 0 until rows) {
      val y = ((0.35 + 0.55 * (r + 0.5) / rows) * bitmap.height).toInt().coerceIn(0, bitmap.height - 1)
      for (c in 0 until cols) {
        val x = (((c + 0.5) / cols) * bitmap.width).toInt().coerceIn(0, bitmap.width - 1)
        pixels[i++] = bitmap.getPixel(x, y)
      }
    }
    val lum = Contrast.averageLuminance(pixels)
    lumBitmap = bitmap
    lumValue = lum
    return lum
  }
}
