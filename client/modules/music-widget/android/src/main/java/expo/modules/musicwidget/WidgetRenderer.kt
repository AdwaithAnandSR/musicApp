package expo.modules.musicwidget

import android.content.Context
import android.graphics.Bitmap
import android.os.SystemClock
import android.util.TypedValue
import android.text.format.DateUtils
import android.view.View
import android.widget.RemoteViews
import kotlin.math.max
import kotlin.math.roundToInt

object WidgetRenderer {
  private const val THUMB_PX = 192
  private const val THUMB_RADIUS_PX = 36f

  @Volatile private var lumBitmap: Bitmap? = null
  @Volatile private var lumValue: Double = 0.0
  @Volatile private var bgBitmap: Bitmap? = null
  @Volatile private var bgValue: Int = Palette.DEFAULT_BACKGROUND

  /**
   * One binding routine for every layout. Views that a layout does not contain are
   * ignored by RemoteViews, so compact layouts simply have fewer things to show.
   */
  fun build(
    context: Context,
    id: Int,
    kind: WidgetKind,
    layout: Int,
    sizeClass: SizeClass,
    state: WidgetState,
    art: Bitmap?
  ): RemoteViews {
    val views = RemoteViews(context.packageName, layout)

    val now = System.currentTimeMillis()
    val elapsed = SystemClock.elapsedRealtime()
    val stale = PlaybackMath.isStale(state.updatedAtMs, PlaybackMath.bootTimeMs(now, elapsed))
    val playing = state.hasTrack && state.isPlaying && !stale
    val position = PlaybackMath.currentPositionMs(playing, state.positionMs, state.durationMs, state.updatedAtMs, now)

    bindText(context, views, state)
    bindPlayButton(context, views, playing)
    views.setProgressBar(
      R.id.mw_progress,
      1000,
      if (state.hasTrack) PlaybackMath.progressPermille(position, state.durationMs) else 0,
      false
    )

    when (kind) {
      WidgetKind.HERO -> {
        bindHeroArt(context, id, views, art)
        bindTimeLabels(views, state, playing, position, elapsed)
        bindQueueStatus(context, views, state, playing)
      }
      WidgetKind.COMPACT -> bindCompactArt(views, art)
      WidgetKind.LYRICS -> bindLyrics(context, views, sizeClass, state, art, position)
    }

    bindClicks(context, views)
    return views
  }

  private fun bindText(context: Context, views: RemoteViews, state: WidgetState) {
    if (state.hasTrack) {
      views.setTextViewText(R.id.mw_title, state.title.ifEmpty { context.getString(R.string.mw_unknown_title) })
      views.setTextViewText(R.id.mw_artist, state.artist.ifEmpty { context.getString(R.string.mw_unknown_artist) })
    } else {
      views.setTextViewText(R.id.mw_title, context.getString(R.string.mw_default_title))
      views.setTextViewText(R.id.mw_artist, context.getString(R.string.mw_default_artist))
    }
  }

  private fun bindPlayButton(context: Context, views: RemoteViews, playing: Boolean) {
    if (playing) {
      views.setImageViewResource(R.id.mw_play, R.drawable.mw_ic_pause)
      views.setContentDescription(R.id.mw_play, context.getString(R.string.mw_cd_pause))
    } else {
      views.setImageViewResource(R.id.mw_play, R.drawable.mw_ic_play)
      views.setContentDescription(R.id.mw_play, context.getString(R.string.mw_cd_play))
    }
  }

  private fun bindHeroArt(context: Context, id: Int, views: RemoteViews, art: Bitmap?) {
    if (art != null) {
      views.setImageViewBitmap(R.id.mw_art, art)
    } else {
      views.setImageViewResource(R.id.mw_art, R.drawable.mw_art_placeholder)
    }
    val userScrim = InstanceConfigStore.effectiveScrimPercent(context, id) / 100f
    val minScrim = if (art != null) Contrast.minScrimForWhiteText(textZoneLuminance(art)) else 0f
    val scrimAlpha = (max(userScrim, minScrim) * 255f).roundToInt().coerceIn(0, 255)
    views.setInt(R.id.mw_scrim, "setImageAlpha", scrimAlpha)
  }

  private fun bindCompactArt(views: RemoteViews, art: Bitmap?) {
    if (art != null) {
      views.setImageViewBitmap(R.id.mw_thumb, Thumbnails.rounded(art, THUMB_PX, THUMB_RADIUS_PX))
      views.setInt(android.R.id.background, "setBackgroundColor", backgroundColorFor(art))
    } else {
      views.setImageViewResource(R.id.mw_thumb, R.drawable.mw_thumb_placeholder)
      views.setInt(android.R.id.background, "setBackgroundColor", Palette.DEFAULT_BACKGROUND)
    }
  }

  private fun bindLyrics(
    context: Context,
    views: RemoteViews,
    sizeClass: SizeClass,
    state: WidgetState,
    art: Bitmap?,
    position: Long
  ) {
    views.setInt(
      android.R.id.background,
      "setBackgroundColor",
      if (art != null) backgroundColorFor(art) else Palette.DEFAULT_BACKGROUND
    )
    // Header: "Title · Artist", replacing the separate title/artist views.
    val header = if (state.hasTrack) {
      listOf(state.title, state.artist).filter { it.isNotEmpty() }.joinToString(" \u00B7 ")
    } else {
      ""
    }
    views.setTextViewText(R.id.mw_title, header)
    if (sizeClass == SizeClass.LARGE) {
      views.setTextViewTextSize(R.id.mw_lyric_current, TypedValue.COMPLEX_UNIT_SP, 26f)
      views.setTextViewTextSize(R.id.mw_lyric_prev, TypedValue.COMPLEX_UNIT_SP, 15f)
      views.setTextViewTextSize(R.id.mw_lyric_next, TypedValue.COMPLEX_UNIT_SP, 15f)
    }
    bindLyricsTexts(context, views, state, position)
  }

  /** The three lyric lines. Also used by the line-change ticker for partial updates. */
  fun bindLyricsTexts(context: Context, views: RemoteViews, state: WidgetState, position: Long) {
    val presentation = LyricsPresenter.present(LyricsStore.get(), state.trackId, state.hasTrack, position)
    val current = when (presentation.mode) {
      LyricsMode.NO_TRACK -> context.getString(R.string.mw_default_title)
      LyricsMode.LOADING -> context.getString(R.string.mw_lyrics_loading)
      LyricsMode.NONE -> context.getString(R.string.mw_lyrics_none)
      LyricsMode.INSTRUMENTAL -> context.getString(R.string.mw_lyrics_instrumental)
      LyricsMode.SYNCED, LyricsMode.PLAIN -> presentation.current
    }
    val prev = if (presentation.mode == LyricsMode.PLAIN) {
      context.getString(R.string.mw_lyrics_unsynced)
    } else {
      presentation.prev
    }
    views.setTextViewText(R.id.mw_lyric_prev, prev)
    views.setTextViewText(R.id.mw_lyric_current, current)
    views.setTextViewText(R.id.mw_lyric_next, presentation.next)
  }

  private fun bindQueueStatus(
    context: Context,
    views: RemoteViews,
    state: WidgetState,
    playing: Boolean
  ) {
    val boundaryState = state.queueBoundaryState
    val stoppedAtBoundary = state.hasTrack && !playing &&
      (boundaryState == "fetching" || boundaryState == "retrying" || boundaryState == "failed")
    if (!stoppedAtBoundary) {
      views.setViewVisibility(R.id.mw_queue_status, View.GONE)
      return
    }
    val text = when (boundaryState) {
      "fetching" -> context.getString(R.string.mw_queue_loading)
      "retrying" -> context.getString(R.string.mw_queue_retrying)
      else -> context.getString(R.string.mw_queue_failed)
    }
    views.setTextViewText(R.id.mw_queue_status, text)
    views.setViewVisibility(R.id.mw_queue_status, View.VISIBLE)
  }

  private fun bindTimeLabels(
    views: RemoteViews,
    state: WidgetState,
    playing: Boolean,
    position: Long,
    elapsed: Long
  ) {
    if (!state.hasTrack) {
      views.setViewVisibility(R.id.mw_time_row, View.GONE)
      return
    }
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
  }

  private fun bindClicks(context: Context, views: RemoteViews) {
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
      views.setOnClickPendingIntent(R.id.mw_thumb, it)
      views.setOnClickPendingIntent(R.id.mw_text, it)
      views.setOnClickPendingIntent(R.id.mw_lyrics_root, it)
    }
  }

  private fun samplePixels(bitmap: Bitmap, cols: Int, rows: Int, top: Double, span: Double): IntArray {
    val pixels = IntArray(cols * rows)
    var i = 0
    for (r in 0 until rows) {
      val y = ((top + span * (r + 0.5) / rows) * bitmap.height).toInt().coerceIn(0, bitmap.height - 1)
      for (c in 0 until cols) {
        val x = (((c + 0.5) / cols) * bitmap.width).toInt().coerceIn(0, bitmap.width - 1)
        pixels[i++] = bitmap.getPixel(x, y)
      }
    }
    return pixels
  }

  /** Average luminance of the middle-to-lower part of the artwork (where text sits). */
  private fun textZoneLuminance(bitmap: Bitmap): Double {
    if (bitmap === lumBitmap) return lumValue
    val lum = Contrast.averageLuminance(samplePixels(bitmap, 16, 8, 0.35, 0.55))
    lumBitmap = bitmap
    lumValue = lum
    return lum
  }

  /** Card background for the Compact widget: the artwork's average, darkened for text. */
  private fun backgroundColorFor(bitmap: Bitmap): Int {
    if (bitmap === bgBitmap) return bgValue
    val color = Palette.backgroundFor(samplePixels(bitmap, 8, 8, 0.0, 1.0))
    bgBitmap = bitmap
    bgValue = color
    return color
  }
}
