package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle

/** Shared lifecycle for every widget kind. Subclasses only name their kind. */
abstract class BaseWidgetProvider(private val kind: WidgetKind) : AppWidgetProvider() {
  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    val app = context.applicationContext
    // The system asked for fresh content: paint now from caches (forced), then let the
    // background update add artwork if needed. Identical renders are skipped.
    WidgetUpdater.renderNow(app, kind, appWidgetIds, "onUpdate", true)
    WidgetUpdater.updateAll(app, "onUpdate")
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle
  ) {
    super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
    val app = context.applicationContext
    // Resized: re-render only if the chosen layout changed.
    WidgetUpdater.renderNow(app, kind, intArrayOf(appWidgetId), "resize", false)
    WidgetUpdater.updateAll(app, "resize")
  }

  override fun onDeleted(context: Context, appWidgetIds: IntArray) {
    WidgetUpdater.forget(appWidgetIds)
    InstanceConfigStore.remove(context.applicationContext, appWidgetIds)
  }

  override fun onDisabled(context: Context) {
    // The last widget of this kind went away; stops the ticker if nothing is left.
    WidgetUpdater.updateAll(context.applicationContext, "disabled")
  }
}
