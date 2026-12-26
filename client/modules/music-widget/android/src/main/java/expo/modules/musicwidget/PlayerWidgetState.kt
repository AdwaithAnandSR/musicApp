package expo.modules.musicwidget

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class PlayerWidgetSong(
  val id: String = "",
  val title: String = "Untitled Track"
)

data class PlayerWidgetPlaylist(
  val id: String = "",
  val name: String = "Untitled Playlist"
)

/** Native UI state for the Music Player widget (quick actions and browsing views). */
data class PlayerWidgetState(
  val view: String = VIEW_CONTROLS,
  val isRandomOn: Boolean = false,
  val isTimerOn: Boolean = false,
  val timerLabel: String = "",
  val timerEndMs: Long = 0L,
  val playlists: List<PlayerWidgetPlaylist> = emptyList(),
  val selectedPlaylistName: String = "Songs",
  val songs: List<PlayerWidgetSong> = emptyList(),
  val hasMoreSongs: Boolean = false,
  val isLoadingMore: Boolean = false,
  val isLoadingInitial: Boolean = false
) {
  fun toJson(): String {
    val o = JSONObject()
    o.put("view", view)
    o.put("isRandomOn", isRandomOn)
    o.put("isTimerOn", isTimerOn)
    o.put("timerLabel", timerLabel)
    o.put("timerEndMs", timerEndMs)
    o.put("selectedPlaylistName", selectedPlaylistName)
    o.put("hasMoreSongs", hasMoreSongs)
    o.put("isLoadingMore", isLoadingMore)
    o.put("isLoadingInitial", isLoadingInitial)
    val playlistsJson = JSONArray()
    for (playlist in playlists) {
      playlistsJson.put(
        JSONObject()
          .put("id", playlist.id)
          .put("name", playlist.name)
      )
    }
    o.put("playlists", playlistsJson)
    val songsJson = JSONArray()
    for (song in songs) {
      songsJson.put(
        JSONObject()
          .put("id", song.id)
          .put("title", song.title)
      )
    }
    o.put("songs", songsJson)
    return o.toString()
  }

  companion object {
    const val VIEW_CONTROLS = "controls"
    const val VIEW_PLAYLISTS = "playlists"
    const val VIEW_SONGS = "songs"

    fun fromJson(json: String?): PlayerWidgetState {
      if (json.isNullOrEmpty()) return PlayerWidgetState()
      return try {
        val o = JSONObject(json)
        val rawView = o.optString("view", VIEW_CONTROLS)
        val view = when (rawView) {
          VIEW_PLAYLISTS, VIEW_SONGS -> rawView
          else -> VIEW_CONTROLS
        }
        val playlists = ArrayList<PlayerWidgetPlaylist>()
        val playlistsJson = o.optJSONArray("playlists")
        if (playlistsJson != null) {
          for (i in 0 until playlistsJson.length()) {
            val item = playlistsJson.optJSONObject(i) ?: continue
            val id = item.optString("id", "").trim()
            if (id.isEmpty()) continue
            val name = item.optString("name", "").trim().ifEmpty { "Untitled Playlist" }
            playlists.add(PlayerWidgetPlaylist(id = id, name = name))
          }
        }
        val songs = ArrayList<PlayerWidgetSong>()
        val songsJson = o.optJSONArray("songs")
        if (songsJson != null) {
          for (i in 0 until songsJson.length()) {
            val item = songsJson.optJSONObject(i) ?: continue
            val id = item.optString("id", "").trim()
            if (id.isEmpty()) continue
            val title = item.optString("title", "").trim().ifEmpty { "Untitled Track" }
            songs.add(PlayerWidgetSong(id = id, title = title))
          }
        }
        PlayerWidgetState(
          view = view,
          isRandomOn = o.optBoolean("isRandomOn", false),
          isTimerOn = o.optBoolean("isTimerOn", false),
          timerLabel = o.optString("timerLabel", ""),
          timerEndMs = o.optLong("timerEndMs", 0L).coerceAtLeast(0L),
          playlists = playlists,
          selectedPlaylistName = o.optString("selectedPlaylistName", "Songs").ifBlank { "Songs" },
          songs = songs,
          hasMoreSongs = o.optBoolean("hasMoreSongs", false),
          isLoadingMore = o.optBoolean("isLoadingMore", false),
          isLoadingInitial = o.optBoolean("isLoadingInitial", false)
        )
      } catch (e: Exception) {
        PlayerWidgetState()
      }
    }
  }
}

object PlayerWidgetStore {
  private const val PREFS = "music_widget_player"
  private const val KEY = "state"

  @Volatile private var cached: PlayerWidgetState? = null
  @Volatile private var version = 0

  /** Changes whenever the Music Player UI state changes, so renders stay in sync. */
  fun version(): Int = version

  fun read(context: Context): PlayerWidgetState {
    cached?.let { return it }
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val state = PlayerWidgetState.fromJson(prefs.getString(KEY, null))
    cached = state
    return state
  }

  @Synchronized
  fun set(context: Context, state: PlayerWidgetState) {
    val current = cached ?: read(context)
    if (current == state) return
    cached = state
    version++
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    prefs.edit().putString(KEY, state.toJson()).apply()
  }
}
