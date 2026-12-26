package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context

/** Knows every provider and finds all placed widget instances. */
object WidgetRegistry {
  fun providerClass(kind: WidgetKind): Class<*> = when (kind) {
    WidgetKind.HERO -> HeroWidgetProvider::class.java
    WidgetKind.COMPACT -> CompactWidgetProvider::class.java
    WidgetKind.LYRICS -> LyricsWidgetProvider::class.java
    WidgetKind.PLAYER -> PlayerWidgetProvider::class.java
  }

  fun targets(context: Context, manager: AppWidgetManager): List<WidgetTarget> {
    val out = ArrayList<WidgetTarget>()
    for (kind in WidgetKind.values()) {
      val ids = manager.getAppWidgetIds(ComponentName(context, providerClass(kind)))
      for (id in ids) out.add(WidgetTarget(id, kind))
    }
    return out
  }
}
