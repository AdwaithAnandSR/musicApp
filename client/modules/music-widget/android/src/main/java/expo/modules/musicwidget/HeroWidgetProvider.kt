package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context

class HeroWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    val app = context.applicationContext
    val state = WidgetStateStore.read(app)
    // Quick first paint from caches only (no network on the receiver thread).
    val art = if (state.hasTrack) ArtworkLoader.peek(app, state.artwork) else null
    for (id in appWidgetIds) {
      appWidgetManager.updateAppWidget(id, WidgetRenderer.buildHero(app, state, art))
    }
    // Then fetch anything missing in the background.
    WidgetUpdater.updateAll(app)
  }
}
