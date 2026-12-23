package expo.modules.musicwidget

import android.content.Context
import android.util.Log
import java.io.File
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

/**
 * The app's play queue, kept natively so the widget can name the current track even
 * when no JS is running. Held in memory and mirrored to a file.
 */
object WidgetQueueStore {
  private const val TAG = "MusicWidget"
  private const val FILE_NAME = "music_widget_queue.json"

  private val executor = Executors.newSingleThreadExecutor()
  @Volatile private var cached: List<QueueItem>? = null
  @Volatile private var loaded = false

  fun parse(json: String?): List<QueueItem> {
    if (json.isNullOrEmpty()) return emptyList()
    return try {
      val array = JSONArray(json)
      val out = ArrayList<QueueItem>(array.length())
      for (i in 0 until array.length()) {
        val o = array.optJSONObject(i) ?: continue
        out.add(
          QueueItem(
            id = o.optString("id", ""),
            title = o.optString("title", ""),
            artist = o.optString("artist", ""),
            artwork = o.optString("artwork", ""),
            durationMs = o.optLong("durationMs", 0L)
          )
        )
      }
      out
    } catch (e: Exception) {
      emptyList()
    }
  }

  private fun toJson(items: List<QueueItem>): String {
    val array = JSONArray()
    for (item in items) {
      val o = JSONObject()
      o.put("id", item.id)
      o.put("title", item.title)
      o.put("artist", item.artist)
      o.put("artwork", item.artwork)
      o.put("durationMs", item.durationMs)
      array.put(o)
    }
    return array.toString()
  }

  private fun file(context: Context): File = File(context.applicationContext.filesDir, FILE_NAME)

  @Synchronized
  fun get(context: Context): List<QueueItem>? {
    if (!loaded) {
      cached = try {
        val f = file(context)
        if (f.exists()) parse(f.readText()) else null
      } catch (e: Exception) {
        null
      }
      loaded = true
    }
    return cached
  }

  fun set(context: Context, items: List<QueueItem>) {
    val app = context.applicationContext
    cached = items
    loaded = true
    executor.execute {
      try {
        val f = file(app)
        val tmp = File(f.parentFile, FILE_NAME + ".tmp")
        tmp.writeText(toJson(items))
        if (!tmp.renameTo(f)) {
          f.writeText(toJson(items))
          tmp.delete()
        }
      } catch (e: Exception) {
        Log.w(TAG, "queue save failed", e)
      }
    }
  }
}
