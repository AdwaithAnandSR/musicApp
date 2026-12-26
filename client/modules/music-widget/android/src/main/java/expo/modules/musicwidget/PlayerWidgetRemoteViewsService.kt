package expo.modules.musicwidget

import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import org.json.JSONObject

/** Backs the playlist/song ListView inside the Music Player widget. */
class PlayerWidgetRemoteViewsService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsService.RemoteViewsFactory =
    PlayerWidgetViewsFactory(applicationContext)
}

private class PlayerWidgetViewsFactory(
  private val context: Context
) : RemoteViewsService.RemoteViewsFactory {
  private var state: PlayerWidgetState = PlayerWidgetState()
  private var trackId: String = ""
  private var accent: Int = 0xFF38BDF8.toInt()

  override fun onCreate() {
    reload()
  }

  override fun onDataSetChanged() {
    reload()
  }

  override fun onDestroy() {}

  private fun reload() {
    state = PlayerWidgetStore.read(context)
    val widgetState = WidgetStateStore.read(context)
    trackId = widgetState.trackId
    val art = if (widgetState.hasTrack) ArtworkLoader.peek(context, widgetState.artwork) else null
    accent = PlayerArtwork.accent(art) ?: 0xFF38BDF8.toInt()
  }

  private fun countForState(): Int = when (state.view) {
    PlayerWidgetState.VIEW_PLAYLISTS -> state.playlists.size
    PlayerWidgetState.VIEW_SONGS -> state.songs.size
    else -> 0
  }

  override fun getCount(): Int = countForState()

  override fun getViewAt(position: Int): RemoteViews? {
    if (position < 0 || position >= countForState()) return null
    val active = state.view == PlayerWidgetState.VIEW_SONGS &&
      state.songs.getOrNull(position)?.id == trackId
    val layout = if (active) R.layout.mw_player_row_active else R.layout.mw_player_row
    val views = RemoteViews(context.packageName, layout)
    if (active) {
      views.setInt(R.id.mw_player_row_accent, "setBackgroundColor", accent)
      views.setInt(R.id.mw_player_row_playing, "setColorFilter", accent)
    }
    val fillIn = Intent()
    if (state.view == PlayerWidgetState.VIEW_PLAYLISTS) {
      val playlist = state.playlists.getOrNull(position) ?: return null
      views.setTextViewText(R.id.mw_player_row_title, playlist.name)
      fillIn.putExtra(PlaybackActions.EXTRA_WIDGET_ACTION, "select_playlist")
      fillIn.putExtra(
        PlaybackActions.EXTRA_WIDGET_DATA,
        JSONObject().put("playlistId", playlist.id).toString()
      )
    } else {
      val song = state.songs.getOrNull(position) ?: return null
      views.setTextViewText(R.id.mw_player_row_title, song.title)
      fillIn.putExtra(PlaybackActions.EXTRA_WIDGET_ACTION, "play_song")
      fillIn.putExtra(
        PlaybackActions.EXTRA_WIDGET_DATA,
        JSONObject().put("songId", song.id).toString()
      )
    }
    views.setOnClickFillInIntent(R.id.mw_player_row_root, fillIn)
    return views
  }

  override fun getLoadingView(): RemoteViews? = null

  override fun getViewTypeCount(): Int = 2

  override fun getItemId(position: Int): Long = position.toLong()

  override fun hasStableIds(): Boolean = false
}
