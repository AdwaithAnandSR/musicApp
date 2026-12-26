package expo.modules.music

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong

data class PersistedTimelineEntry(
  val kind: String,
  val item: MusicItem
)

data class RestoredSession(
  val timeline: List<PersistedTimelineEntry>,
  val currentIndex: Int,
  val positionMs: Long,
  val repeatMode: String,
  val queueRepeatAllowed: Boolean,
  val smartQueueEnabled: Boolean,
  val timerEndMs: Long?,
  val meta: JSONObject,
  val queueHasMore: Boolean,
  val queuePagination: JSONObject?
)

object MusicSessionStore {
  private const val FILE_NAME = "expo_music_session_v1.json"
  private const val PREFS_NAME = "expo_music_session_position"
  private const val KEY_POSITION_MS = "position_ms"
  private const val KEY_POSITION_INDEX = "position_index"
  private const val KEY_POSITION_ITEM_ID = "position_item_id"
  private const val KEY_POSITION_SAVED_AT = "position_saved_at_ms"

  private val executor = Executors.newSingleThreadExecutor()
  private val generation = AtomicLong(0L)

  private fun sessionFile(context: Context): File = File(context.applicationContext.filesDir, FILE_NAME)
  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  fun scheduleSave(context: Context, json: String) {
    val app = context.applicationContext
    val gen = generation.incrementAndGet()
    val file = sessionFile(app)
    executor.execute {
      if (generation.get() != gen) return@execute
      try {
        val tmp = File(file.parentFile, "$FILE_NAME.tmp")
        tmp.writeText(json)
        if (!tmp.renameTo(file)) {
          file.writeText(json)
          tmp.delete()
        }
      } catch (_: Exception) {
      }
    }
  }

  fun savePosition(context: Context, timelineIndex: Int, itemId: String, positionMs: Long) {
    try {
      prefs(context).edit()
        .putLong(KEY_POSITION_MS, positionMs.coerceAtLeast(0L))
        .putInt(KEY_POSITION_INDEX, timelineIndex)
        .putString(KEY_POSITION_ITEM_ID, itemId)
        .putLong(KEY_POSITION_SAVED_AT, System.currentTimeMillis())
        .apply()
    } catch (_: Exception) {
    }
  }

  fun load(context: Context): RestoredSession? {
    val app = context.applicationContext
    val file = sessionFile(app)
    if (!file.exists()) return null
    return try {
      val root = JSONObject(file.readText())
      val entriesArray = root.optJSONArray("timeline") ?: return null
      val timeline = ArrayList<PersistedTimelineEntry>(entriesArray.length())
      for (i in 0 until entriesArray.length()) {
        val entry = entriesArray.optJSONObject(i) ?: continue
        val item = MusicItem.fromJson(entry.optJSONObject("item")) ?: continue
        val kind = entry.optString("kind", MusicKinds.MAIN).let {
          if (it == MusicKinds.PLAY_NEXT || it == MusicKinds.SMART) it else MusicKinds.MAIN
        }
        timeline.add(PersistedTimelineEntry(kind, item))
      }
      if (timeline.isEmpty()) return null

      val currentIndex = root.optInt("currentIndex", 0).coerceIn(0, timeline.size - 1)
      var positionMs = root.optLong("positionMs", 0L).coerceAtLeast(0L)
      val p = prefs(app)
      val savedIndex = p.getInt(KEY_POSITION_INDEX, -1)
      val savedId = p.getString(KEY_POSITION_ITEM_ID, "")
      val savedPosition = p.getLong(KEY_POSITION_MS, 0L)
      if (savedIndex == currentIndex && savedId == timeline[currentIndex].item.id) {
        positionMs = savedPosition.coerceAtLeast(0L)
      }

      val timerValue = if (root.isNull("timerEndMs")) null else root.optLong("timerEndMs", 0L).takeIf { it > 0L }
      val meta = root.optJSONObject("meta") ?: JSONObject()
      RestoredSession(
        timeline = timeline,
        currentIndex = currentIndex,
        positionMs = positionMs,
        repeatMode = root.optString("repeatMode", "queue"),
        queueRepeatAllowed = root.optBoolean("queueRepeatAllowed", true),
        smartQueueEnabled = root.optBoolean("smartQueueEnabled", false),
        timerEndMs = timerValue,
        meta = meta,
        queueHasMore = root.optBoolean("queueHasMore", false),
        queuePagination = root.optJSONObject("queuePagination")
      )
    } catch (_: Exception) {
      null
    }
  }

  fun clear(context: Context) {
    val app = context.applicationContext
    generation.incrementAndGet()
    try {
      val file = sessionFile(app)
      if (file.exists()) file.delete()
      File(file.parentFile, "$FILE_NAME.tmp").delete()
      prefs(app).edit().clear().apply()
    } catch (_: Exception) {
    }
  }
}
