package expo.modules.musicwidget

import android.content.Context
import android.graphics.Bitmap
import android.widget.RemoteViews

object WidgetRenderer {
  fun buildHero(context: Context, state: WidgetState, art: Bitmap?): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.mw_hero)

    if (state.hasTrack) {
      views.setTextViewText(R.id.mw_title, state.title.ifEmpty { context.getString(R.string.mw_unknown_title) })
      views.setTextViewText(R.id.mw_artist, state.artist.ifEmpty { context.getString(R.string.mw_unknown_artist) })
    } else {
      views.setTextViewText(R.id.mw_title, context.getString(R.string.mw_default_title))
      views.setTextViewText(R.id.mw_artist, context.getString(R.string.mw_default_artist))
    }

    if (art != null) {
      views.setImageViewBitmap(R.id.mw_art, art)
    } else {
      views.setImageViewResource(R.id.mw_art, R.drawable.mw_art_placeholder)
    }

    if (state.isPlaying) {
      views.setImageViewResource(R.id.mw_play, R.drawable.mw_ic_pause)
      views.setContentDescription(R.id.mw_play, context.getString(R.string.mw_cd_pause))
    } else {
      views.setImageViewResource(R.id.mw_play, R.drawable.mw_ic_play)
      views.setContentDescription(R.id.mw_play, context.getString(R.string.mw_cd_play))
    }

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
    }

    return views
  }
}
