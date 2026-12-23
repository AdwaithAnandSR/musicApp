package expo.modules.musicwidget

import android.app.PendingIntent
import android.content.Context
import android.content.Intent

/**
 * Sends playback actions directly to the expo-music foreground playback
 * service. No JS runtime is involved.
 */
object PlaybackActions {
  const val SERVICE_CLASS = "expo.modules.music.MusicPlaybackService"

  const val PLAY = "expo.modules.music.PLAY"
  const val PAUSE = "expo.modules.music.PAUSE"
  const val TOGGLE = "expo.modules.music.TOGGLE"
  const val SEEK_FORWARD = "expo.modules.music.action.SEEK_FORWARD"
  const val SEEK_BACKWARD = "expo.modules.music.action.SEEK_BACKWARD"
  const val NEXT_TRACK = "expo.modules.music.NEXT"
  const val PREVIOUS_TRACK = "expo.modules.music.PREVIOUS"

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
