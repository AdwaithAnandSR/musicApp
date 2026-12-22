package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import java.util.concurrent.ConcurrentHashMap

/** Chooses a layout per widget instance from its current size, and remembers it. */
object WidgetLayouts {
  private val byId = ConcurrentHashMap<Int, Int>()

  fun layoutFor(sizeClass: SizeClass): Int = when (sizeClass) {
    SizeClass.TINY -> R.layout.mw_hero_tiny
    SizeClass.WIDE -> R.layout.mw_hero_wide
    SizeClass.SQUARE -> R.layout.mw_hero_square
    SizeClass.FULL -> R.layout.mw_hero
    SizeClass.LARGE -> R.layout.mw_hero_large
  }

  /** Uses the smallest reported size so the content never clips in either orientation. */
  fun sizeClassFor(manager: AppWidgetManager, id: Int): SizeClass {
    val options = manager.getAppWidgetOptions(id)
    val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
    val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)
    return SizeClassifier.classify(width, height)
  }

  fun remember(id: Int, sizeClass: SizeClass) {
    byId[id] = sizeClass.ordinal
  }

  fun recall(id: Int): SizeClass? {
    val ordinal = byId[id] ?: return null
    return SizeClass.values().getOrNull(ordinal)
  }

  fun forget(ids: IntArray) {
    for (id in ids) byId.remove(id)
  }
}
