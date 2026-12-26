package expo.modules.musicwidget

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build

/**
 * Sends playback actions directly to the expo-music foreground playback
 * service. No JS runtime is involved.
 */
object PlaybackActions {
  const val SERVICE_CLASS = "expo.modules.music.MusicPlaybackService"
  const val RESUME_SERVICE_CLASS = "expo.modules.music.MusicWidgetResumeService"

  const val PLAY = "expo.modules.music.PLAY"
  const val PAUSE = "expo.modules.music.PAUSE"
  const val TOGGLE = "expo.modules.music.TOGGLE"
  const val SEEK_FORWARD = "expo.modules.music.action.SEEK_FORWARD"
  const val SEEK_BACKWARD = "expo.modules.music.action.SEEK_BACKWARD"
  const val NEXT_TRACK = "expo.modules.music.NEXT"
  const val PREVIOUS_TRACK = "expo.modules.music.PREVIOUS"

  const val EXTRA_WIDGET_ACTION = "widgetAction"
  const val EXTRA_WIDGET_DATA = "widgetData"

  fun serviceIntent(context: Context, action: String): PendingIntent {
    val intent = Intent()
      .setClassName(context.packageName, SERVICE_CLASS)
      .setAction(action)
    return PendingIntent.getService(
      context,
      action.hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  /** Sends a quick action to headless JS, which handles player/data operations. */
  fun widgetActionIntent(
    context: Context,
    action: String,
    dataJson: String? = null
  ): PendingIntent {
    val intent = Intent()
      .setClassName(context.packageName, RESUME_SERVICE_CLASS)
      .setAction("expo.modules.musicwidget.action.WIDGET")
      .putExtra(EXTRA_WIDGET_ACTION, action)
    if (!dataJson.isNullOrBlank()) {
      intent.putExtra(EXTRA_WIDGET_DATA, dataJson)
    }
    val requestCode = ("widget:$action:${dataJson.orEmpty()}").hashCode()
    return PendingIntent.getService(
      context,
      requestCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  /** Template for list rows; each row fills in the action and item payload. */
  fun widgetListTemplateIntent(context: Context): PendingIntent {
    val intent = Intent()
      .setClassName(context.packageName, RESUME_SERVICE_CLASS)
      .setAction("expo.modules.musicwidget.action.LIST")
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    return PendingIntent.getService(
      context,
      "widget:list".hashCode(),
      intent,
      flags
    )
  }

  fun openAppIntent(context: Context): PendingIntent? {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?: return null
    return PendingIntent.getActivity(
      context,
      0,
      launch,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }
}
