package expo.modules.musicwidget

import android.content.Context
import android.content.Intent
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
  private const val COLOR_MUTED = 0xFFA1A1AA.toInt()
  private const val COLOR_HINT = 0xFF71717A.toInt()
  private const val COLOR_ACCENT = 0xFF38BDF8.toInt()
  private const val COLOR_TILE_TEXT = 0xFFE4E4E7.toInt()
  private const val COLOR_TILE_ICON = 0xFFFFFFFF.toInt()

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

    bindText(
      context,
      views,
      state,
      if (kind == WidgetKind.PLAYER) R.string.mw_player_default_title else R.string.mw_default_title
    )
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
      WidgetKind.LYRICS -> bindLyrics(context, id, views, sizeClass, state, art, position)
      WidgetKind.PLAYER -> bindPlayer(
        context, views, layout, sizeClass, state, art, playing, position, elapsed
      )
    }

    bindClicks(context, views)
    return views
  }

  private fun bindText(
    context: Context,
    views: RemoteViews,
    state: WidgetState,
    emptyTitleRes: Int = R.string.mw_default_title
  ) {
    if (state.hasTrack) {
      views.setTextViewText(R.id.mw_title, state.title.ifEmpty { context.getString(R.string.mw_unknown_title) })
      views.setTextViewText(R.id.mw_artist, state.artist.ifEmpty { context.getString(R.string.mw_unknown_artist) })
    } else {
      views.setTextViewText(R.id.mw_title, context.getString(emptyTitleRes))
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
    id: Int,
    views: RemoteViews,
    sizeClass: SizeClass,
    state: WidgetState,
    art: Bitmap?,
    position: Long
  ) {
    bindHeroArt(context, id, views, art)
    bindLyricsThumb(views, art)
    if (sizeClass == SizeClass.LARGE) {
      views.setTextViewTextSize(R.id.mw_lyric_current, TypedValue.COMPLEX_UNIT_SP, 26f)
      views.setTextViewTextSize(R.id.mw_lyric_prev, TypedValue.COMPLEX_UNIT_SP, 16f)
      views.setTextViewTextSize(R.id.mw_lyric_next, TypedValue.COMPLEX_UNIT_SP, 16f)
      views.setTextViewTextSize(R.id.mw_lyric_status, TypedValue.COMPLEX_UNIT_SP, 14f)
    }
    bindLyricsTexts(context, views, state, position)
  }

  private fun bindLyricsThumb(views: RemoteViews, art: Bitmap?) {
    if (art != null) {
      views.setImageViewBitmap(R.id.mw_thumb, Thumbnails.rounded(art, THUMB_PX, THUMB_RADIUS_PX))
    } else {
      views.setImageViewResource(R.id.mw_thumb, R.drawable.mw_thumb_placeholder)
    }
  }

  private fun bindPlayer(
    context: Context,
    views: RemoteViews,
    layout: Int,
    sizeClass: SizeClass,
    state: WidgetState,
    art: Bitmap?,
    playing: Boolean,
    position: Long,
    elapsed: Long
  ) {
    bindPlayerVisuals(views, art)
    bindLyricsThumb(views, art)
    if (layout == R.layout.mw_player_compact) return

    val expanded = sizeClass == SizeClass.LARGE
    val showProgress = expanded && state.hasTrack
    views.setViewVisibility(
      R.id.mw_player_progress_row,
      if (showProgress) View.VISIBLE else View.GONE
    )
    if (showProgress) {
      bindTimeLabels(views, state, playing, position, elapsed)
    }

    val ui = PlayerWidgetStore.read(context)
    val accent = PlayerArtwork.accent(art) ?: COLOR_ACCENT
    bindPlayerActions(context, views, ui, state, accent)
    bindPlayerBrowser(context, views, ui)
    bindPlayerPanelClicks(context, views)
  }

  private fun bindPlayerVisuals(views: RemoteViews, art: Bitmap?) {
    val wash = PlayerArtwork.wash(art)
    if (wash != null) {
      views.setImageViewBitmap(R.id.mw_player_bg, wash)
      views.setViewVisibility(R.id.mw_player_bg, View.VISIBLE)
    } else {
      views.setViewVisibility(R.id.mw_player_bg, View.GONE)
    }
  }

  private fun bindPlayerActions(
    context: Context,
    views: RemoteViews,
    ui: PlayerWidgetState,
    state: WidgetState,
    accent: Int
  ) {
    views.setInt(
      R.id.mw_action_random,
      "setBackgroundResource",
      if (ui.isRandomOn) R.drawable.mw_action_bg_active else R.drawable.mw_action_bg
    )
    views.setImageViewResource(
      R.id.mw_random_icon,
      if (ui.isRandomOn) R.drawable.mw_ic_shuffle_active else R.drawable.mw_ic_shuffle
    )
    views.setInt(
      R.id.mw_random_icon,
      "setColorFilter",
      if (ui.isRandomOn) accent else COLOR_TILE_ICON
    )
    views.setTextColor(
      R.id.mw_random_label,
      if (ui.isRandomOn) COLOR_TILE_ICON else COLOR_TILE_TEXT
    )
    views.setContentDescription(
      R.id.mw_action_random,
      context.getString(
        if (ui.isRandomOn) R.string.mw_cd_random_on else R.string.mw_cd_random_off
      )
    )

    val now = System.currentTimeMillis()
    val timerEnd = when {
      ui.timerEndMs > 0L -> ui.timerEndMs
      state.timerEndMs > 0L -> state.timerEndMs
      else -> 0L
    }
    val timerActive = if (timerEnd > 0L) timerEnd > now else ui.isTimerOn
    views.setInt(
      R.id.mw_action_timer,
      "setBackgroundResource",
      if (timerActive) R.drawable.mw_action_bg_active else R.drawable.mw_action_bg
    )
    views.setImageViewResource(
      R.id.mw_timer_icon,
      if (timerActive) R.drawable.mw_ic_timer_active else R.drawable.mw_ic_timer
    )
    views.setInt(
      R.id.mw_timer_icon,
      "setColorFilter",
      if (timerActive) accent else COLOR_TILE_ICON
    )
    val activeLabel = ui.timerLabel.ifEmpty {
      if (timerActive && timerEnd > now) timerLabelFor(timerEnd - now) else ""
    }
    val idleLabel = context.getString(R.string.mw_player_action_timer)
    val timerLabel = if (timerActive) activeLabel.ifEmpty { idleLabel } else idleLabel
    views.setTextViewText(R.id.mw_timer_label, timerLabel)
    views.setTextColor(
      R.id.mw_timer_label,
      if (timerActive) COLOR_TILE_ICON else COLOR_TILE_TEXT
    )
    views.setViewVisibility(R.id.mw_timer_label, View.VISIBLE)
    views.setContentDescription(
      R.id.mw_action_timer,
      if (timerActive && activeLabel.isNotEmpty()) {
        context.getString(R.string.mw_cd_timer_on, activeLabel)
      } else {
        context.getString(if (timerActive) R.string.mw_cd_timer else R.string.mw_cd_timer_off)
      }
    )
  }

  private fun timerLabelFor(remainingMs: Long): String {
    val totalMinutes = ((remainingMs.coerceAtLeast(1L) + 59_999L) / 60_000L).coerceAtLeast(1L)
    if (totalMinutes >= 60L) {
      val hours = ((totalMinutes + 30L) / 60L).coerceAtLeast(1L)
      return "$hours hr"
    }
    return "$totalMinutes min"
  }

  private fun bindPlayerBrowser(
    context: Context,
    views: RemoteViews,
    ui: PlayerWidgetState
  ) {
    val isControls = ui.view != PlayerWidgetState.VIEW_PLAYLISTS &&
      ui.view != PlayerWidgetState.VIEW_SONGS
    views.setViewVisibility(R.id.mw_player_actions, if (isControls) View.VISIBLE else View.GONE)
    views.setViewVisibility(R.id.mw_player_browsing, if (isControls) View.GONE else View.VISIBLE)
    if (isControls) return

    val isPlaylists = ui.view == PlayerWidgetState.VIEW_PLAYLISTS
    views.setViewVisibility(R.id.mw_player_back, if (isPlaylists) View.GONE else View.VISIBLE)
    views.setViewVisibility(R.id.mw_player_exit, if (isPlaylists) View.VISIBLE else View.GONE)
    views.setTextViewText(
      R.id.mw_player_list_title,
      if (isPlaylists) {
        context.getString(R.string.mw_player_playlists_title)
      } else {
        ui.selectedPlaylistName.ifBlank { context.getString(R.string.mw_player_songs_title) }
      }
    )
    val adapterIntent = Intent(context, PlayerWidgetRemoteViewsService::class.java)
    views.setRemoteAdapter(R.id.mw_player_list, adapterIntent)
    views.setPendingIntentTemplate(
      R.id.mw_player_list,
      PlaybackActions.widgetListTemplateIntent(context)
    )

    if (isPlaylists) {
      val showEmpty = ui.playlists.isEmpty()
      views.setViewVisibility(R.id.mw_player_list, if (showEmpty) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.mw_player_empty_state, if (showEmpty) View.VISIBLE else View.GONE)
      views.setViewVisibility(R.id.mw_player_loading_spinner, View.GONE)
      if (showEmpty) {
        views.setTextViewText(R.id.mw_player_empty, context.getString(R.string.mw_player_no_downloads))
        views.setTextColor(R.id.mw_player_empty, COLOR_MUTED)
        views.setTextViewText(
          R.id.mw_player_empty_hint,
          context.getString(R.string.mw_player_empty_downloads_hint)
        )
        views.setTextColor(R.id.mw_player_empty_hint, COLOR_HINT)
        views.setViewVisibility(R.id.mw_player_empty_hint, View.VISIBLE)
      }
      views.setViewVisibility(R.id.mw_player_load_more, View.GONE)
    } else {
      val loading = ui.isLoadingInitial
      val showList = !loading && ui.songs.isNotEmpty()
      views.setViewVisibility(R.id.mw_player_list, if (showList) View.VISIBLE else View.GONE)
      views.setViewVisibility(R.id.mw_player_empty_state, if (showList) View.GONE else View.VISIBLE)
      views.setViewVisibility(
        R.id.mw_player_loading_spinner,
        if (loading) View.VISIBLE else View.GONE
      )
      if (loading) {
        views.setTextViewText(
          R.id.mw_player_empty,
          context.getString(R.string.mw_player_loading_songs)
        )
        views.setTextColor(R.id.mw_player_empty, COLOR_ACCENT)
        views.setViewVisibility(R.id.mw_player_empty_hint, View.GONE)
      } else if (ui.songs.isEmpty()) {
        views.setTextViewText(R.id.mw_player_empty, context.getString(R.string.mw_player_no_songs))
        views.setTextColor(R.id.mw_player_empty, COLOR_MUTED)
        views.setTextViewText(
          R.id.mw_player_empty_hint,
          context.getString(R.string.mw_player_empty_songs_hint)
        )
        views.setTextColor(R.id.mw_player_empty_hint, COLOR_HINT)
        views.setViewVisibility(R.id.mw_player_empty_hint, View.VISIBLE)
      }
      val showFooter = showList && ui.hasMoreSongs
      views.setViewVisibility(R.id.mw_player_load_more, if (showFooter) View.VISIBLE else View.GONE)
      if (showFooter) {
        views.setTextViewText(
          R.id.mw_player_load_more,
          context.getString(if (ui.isLoadingMore) R.string.mw_player_loading else R.string.mw_player_load_more)
        )
      }
    }
  }

  private fun bindPlayerPanelClicks(context: Context, views: RemoteViews) {
    views.setOnClickPendingIntent(
      R.id.mw_action_download,
      PlaybackActions.widgetActionIntent(context, "download")
    )
    views.setOnClickPendingIntent(
      R.id.mw_action_fav,
      PlaybackActions.widgetActionIntent(context, "fav")
    )
    views.setOnClickPendingIntent(
      R.id.mw_action_random,
      PlaybackActions.widgetActionIntent(context, "random")
    )
    views.setOnClickPendingIntent(
      R.id.mw_action_timer,
      PlaybackActions.widgetActionIntent(context, "timer")
    )
    views.setOnClickPendingIntent(
      R.id.mw_player_back,
      PlaybackActions.widgetActionIntent(context, "back_to_playlists")
    )
    views.setOnClickPendingIntent(
      R.id.mw_player_exit,
      PlaybackActions.widgetActionIntent(context, "exit_to_controls")
    )
    views.setOnClickPendingIntent(
      R.id.mw_player_load_more,
      PlaybackActions.widgetActionIntent(context, "load_more_songs")
    )
  }

  /** Lyric lines and status. Also used by the line-change ticker for partial updates. */
  fun bindLyricsTexts(context: Context, views: RemoteViews, state: WidgetState, position: Long) {
    val presentation = LyricsPresenter.present(LyricsStore.get(), state.trackId, state.hasTrack, position)
    val status: String = when (presentation.mode) {
      LyricsMode.NO_TRACK -> context.getString(R.string.mw_lyrics_idle)
      LyricsMode.LOADING -> context.getString(R.string.mw_lyrics_loading)
      LyricsMode.NONE -> context.getString(R.string.mw_lyrics_none)
      LyricsMode.INSTRUMENTAL -> context.getString(R.string.mw_lyrics_instrumental_label)
      LyricsMode.PLAIN -> context.getString(R.string.mw_lyrics_unsynced)
      LyricsMode.SYNCED -> ""
    }
    val showPrev = presentation.mode == LyricsMode.SYNCED
    val showCurrent = presentation.mode == LyricsMode.SYNCED || presentation.mode == LyricsMode.PLAIN
    val showNext = presentation.mode == LyricsMode.SYNCED || presentation.mode == LyricsMode.INSTRUMENTAL
    views.setTextViewText(R.id.mw_lyric_prev, presentation.prev)
    views.setTextViewText(R.id.mw_lyric_current, presentation.current)
    views.setTextViewText(R.id.mw_lyric_next, presentation.next)
    views.setTextViewText(R.id.mw_lyric_status, status)
    views.setViewVisibility(R.id.mw_lyric_prev, if (showPrev) View.VISIBLE else View.GONE)
    views.setViewVisibility(R.id.mw_lyric_current, if (showCurrent) View.VISIBLE else View.GONE)
    views.setViewVisibility(R.id.mw_lyric_next, if (showNext) View.VISIBLE else View.GONE)
    views.setViewVisibility(R.id.mw_lyric_status, if (status.isEmpty()) View.GONE else View.VISIBLE)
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
      views.setOnClickPendingIntent(R.id.mw_player_bg, it)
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
