package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle

class HeroWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    val app = context.applicationContext
    // The system asked for fresh content: paint now from caches (forced), then let the
    // background update add artwork if needed. Identical renders are skipped.
    WidgetUpdater.renderNow(app, appWidgetIds, "onUpdate", true)
    WidgetUpdater.updateAll(app, "onUpdate")
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle
  ) {
    super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
    // Resized: re-render only if the size class (layout) changed.
    WidgetUpdater.renderNow(context.applicationContext, intArrayOf(appWidgetId), "resize", false)
    WidgetUpdater.updateAll(context.applicationContext, "resize")
  }

  override fun onDeleted(context: Context, appWidgetIds: IntArray) {
    WidgetUpdater.forget(appWidgetIds)
  }

  override fun onDisabled(context: Context) {
    ProgressTicker.stop()
  }
}
