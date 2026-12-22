package expo.modules.musicwidget

import android.content.Context
import org.json.JSONObject

/** Per-widget-instance overrides. Null means "use the global default". */
data class InstanceConfig(val scrimPercent: Int? = null) {
  companion object {
    fun fromJson(json: String?): InstanceConfig {
      if (json.isNullOrEmpty()) return InstanceConfig()
      return try {
        val o = JSONObject(json)
        InstanceConfig(
          scrimPercent = if (o.has("scrimPercent")) o.optInt("scrimPercent", 70).coerceIn(0, 100) else null
        )
      } catch (e: Exception) {
        InstanceConfig()
      }
    }
  }
}

object InstanceConfigStore {
  private const val PREFS = "music_widget_instances"
  private const val KEY = "configs"

  @Volatile private var cached: Map<Int, InstanceConfig>? = null

  private fun load(context: Context): Map<Int, InstanceConfig> {
    cached?.let { return it }
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val map = HashMap<Int, InstanceConfig>()
    val raw = prefs.getString(KEY, null)
    if (!raw.isNullOrEmpty()) {
      try {
        val root = JSONObject(raw)
        val keys = root.keys()
        while (keys.hasNext()) {
          val key = keys.next()
          val id = key.toIntOrNull() ?: continue
          val o = root.optJSONObject(key) ?: continue
          map[id] = InstanceConfig.fromJson(o.toString())
        }
      } catch (e: Exception) {
        // Corrupt data: start clean.
      }
    }
    cached = map
    return map
  }

  private fun save(context: Context, map: Map<Int, InstanceConfig>) {
    cached = map
    val root = JSONObject()
    for ((id, config) in map) {
      val o = JSONObject()
      if (config.scrimPercent != null) o.put("scrimPercent", config.scrimPercent)
      root.put(id.toString(), o)
    }
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    prefs.edit().putString(KEY, root.toString()).apply()
  }

  fun get(context: Context, id: Int): InstanceConfig = load(context)[id] ?: InstanceConfig()

  @Synchronized
  fun set(context: Context, id: Int, config: InstanceConfig) {
    val map = HashMap<Int, InstanceConfig>(load(context))
    map[id] = config
    save(context, map)
  }

  @Synchronized
  fun remove(context: Context, ids: IntArray) {
    val map = HashMap<Int, InstanceConfig>(load(context))
    var changed = false
    for (id in ids) {
      if (map.remove(id) != null) changed = true
    }
    if (changed) save(context, map)
  }

  fun effectiveScrimPercent(context: Context, id: Int): Int =
    get(context, id).scrimPercent ?: WidgetConfigStore.read(context).scrimPercent
}
