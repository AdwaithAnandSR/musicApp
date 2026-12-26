package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import java.util.concurrent.ConcurrentHashMap

/** Chooses a layout per widget instance from its kind and size, and remembers it. */
object WidgetLayouts {
  private val byId = ConcurrentHashMap<Int, Int>()

  /** Uses the smallest reported size so content never clips in either orientation. */
  fun dimensions(manager: AppWidgetManager, id: Int): Pair<Int, Int> {
    val options = manager.getAppWidgetOptions(id)
    val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
    val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)
    return Pair(width, height)
  }

  fun layoutFor(kind: WidgetKind, widthDp: Int, heightDp: Int): Int = when (kind) {
    WidgetKind.HERO -> heroLayout(SizeClassifier.classify(widthDp, heightDp))
    WidgetKind.COMPACT ->
      if (SizeClassifier.compactUsesRow(widthDp)) R.layout.mw_compact else R.layout.mw_compact_small
    WidgetKind.LYRICS -> lyricsLayout(SizeClassifier.classify(widthDp, heightDp))
    WidgetKind.PLAYER ->
      if (SizeClassifier.playerUsesCompact(widthDp, heightDp)) R.layout.mw_player_compact
      else R.layout.mw_player
  }

  private fun lyricsLayout(sizeClass: SizeClass): Int = when (sizeClass) {
    SizeClass.WIDE -> R.layout.mw_lyrics_wide
    SizeClass.TINY -> R.layout.mw_lyrics_tiny
    SizeClass.SQUARE -> R.layout.mw_lyrics_small
    SizeClass.FULL, SizeClass.LARGE -> R.layout.mw_lyrics
  }

  private fun heroLayout(sizeClass: SizeClass): Int = when (sizeClass) {
    SizeClass.TINY -> R.layout.mw_hero_tiny
    SizeClass.WIDE -> R.layout.mw_hero_wide
    SizeClass.SQUARE -> R.layout.mw_hero_square
    SizeClass.FULL -> R.layout.mw_hero
    SizeClass.LARGE -> R.layout.mw_hero_large
  }

  fun hasProgress(layout: Int): Boolean =
    layout != R.layout.mw_hero_tiny &&
      layout != R.layout.mw_compact_small &&
      layout != R.layout.mw_lyrics_tiny &&
      layout != R.layout.mw_lyrics_small &&
      layout != R.layout.mw_lyrics_wide &&
      layout != R.layout.mw_player &&
      layout != R.layout.mw_player_compact

  fun isLyrics(layout: Int): Boolean =
    layout == R.layout.mw_lyrics ||
      layout == R.layout.mw_lyrics_tiny ||
      layout == R.layout.mw_lyrics_small ||
      layout == R.layout.mw_lyrics_wide

  fun remember(id: Int, layout: Int) {
    byId[id] = layout
  }

  fun recall(id: Int): Int? = byId[id]

  fun forget(ids: IntArray) {
    for (id in ids) byId.remove(id)
  }
}
