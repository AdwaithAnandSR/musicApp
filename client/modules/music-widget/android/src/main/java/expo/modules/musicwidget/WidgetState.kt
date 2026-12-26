package expo.modules.musicwidget

import android.content.Context
import org.json.JSONObject

/** Snapshot of what the widget needs to draw. JS pushes it as JSON. */
data class WidgetState(
  val hasTrack: Boolean = false,
  val trackId: String = "",
  val title: String = "",
  val artist: String = "",
  val artwork: String = "",
  val isPlaying: Boolean = false,
  val durationMs: Long = 0L,
  val positionMs: Long = 0L,
  val updatedAtMs: Long = 0L,
  val queueBoundaryState: String = "idle",
  val queueBoundaryAttempt: Int = 0,
  val queueBoundaryMaxAttempts: Int = 5,
  val timerEndMs: Long = 0L
) {
  fun toJson(): String {
    val o = JSONObject()
    o.put("hasTrack", hasTrack)
    o.put("trackId", trackId)
    o.put("title", title)
    o.put("artist", artist)
    o.put("artwork", artwork)
    o.put("isPlaying", isPlaying)
    o.put("durationMs", durationMs)
    o.put("positionMs", positionMs)
    o.put("updatedAtMs", updatedAtMs)
    o.put("queueBoundaryState", queueBoundaryState)
    o.put("queueBoundaryAttempt", queueBoundaryAttempt)
    o.put("queueBoundaryMaxAttempts", queueBoundaryMaxAttempts)
    o.put("timerEndMs", timerEndMs)
    return o.toString()
  }

  companion object {
    fun fromJson(json: String?): WidgetState {
      if (json.isNullOrEmpty()) return WidgetState()
      return try {
        val o = JSONObject(json)
        WidgetState(
          hasTrack = o.optBoolean("hasTrack", false),
          trackId = o.optString("trackId", ""),
          title = o.optString("title", ""),
          artist = o.optString("artist", ""),
          artwork = o.optString("artwork", ""),
          isPlaying = o.optBoolean("isPlaying", false),
          durationMs = o.optLong("durationMs", 0L),
          positionMs = o.optLong("positionMs", 0L),
          updatedAtMs = o.optLong("updatedAtMs", 0L),
          queueBoundaryState = o.optString("queueBoundaryState", "idle"),
          queueBoundaryAttempt = o.optInt("queueBoundaryAttempt", 0),
          queueBoundaryMaxAttempts = o.optInt("queueBoundaryMaxAttempts", 5),
          timerEndMs = o.optLong("timerEndMs", 0L).coerceAtLeast(0L)
        )
      } catch (e: Exception) {
        WidgetState()
      }
    }
  }
}

object WidgetStateStore {
  private const val PREFS = "music_widget_state"
  private const val KEY = "now_playing"

  @Volatile private var cached: WidgetState? = null

  fun read(context: Context): WidgetState {
    cached?.let { return it }
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val state = WidgetState.fromJson(prefs.getString(KEY, null))
    cached = state
    return state
  }

  fun write(context: Context, state: WidgetState) {
    cached = state
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    prefs.edit().putString(KEY, state.toJson()).apply()
  }
}
