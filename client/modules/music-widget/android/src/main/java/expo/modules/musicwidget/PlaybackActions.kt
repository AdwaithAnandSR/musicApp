package expo.modules.musicwidget

import android.app.PendingIntent
import android.content.Context
import android.content.Intent

/**
 * Sends the same actions expo-audio's own notification buttons use to its
 * AudioControlsService. No JS runtime is involved.
 */
object PlaybackActions {
  const val SERVICE_CLASS = "expo.modules.audio.service.AudioControlsService"

  const val PLAY = "expo.modules.audio.action.PLAY"
  const val PAUSE = "expo.modules.audio.action.PAUSE"
  const val TOGGLE = "expo.modules.audio.action.TOGGLE"
  const val SEEK_FORWARD = "expo.modules.audio.action.SEEK_FORWARD"
  const val SEEK_BACKWARD = "expo.modules.audio.action.SEEK_BACKWARD"
  const val NEXT_TRACK = "expo.modules.audio.action.NEXT_TRACK"
  const val PREVIOUS_TRACK = "expo.modules.audio.action.PREVIOUS_TRACK"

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
