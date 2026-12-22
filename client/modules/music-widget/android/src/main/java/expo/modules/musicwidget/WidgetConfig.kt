package expo.modules.musicwidget

import android.content.Context
import org.json.JSONObject

/** User-tunable look. One global config for now; per-widget configs come later. */
data class WidgetConfig(
  val scrimPercent: Int = 70
) {
  fun toJson(): String {
    val o = JSONObject()
    o.put("scrimPercent", scrimPercent)
    return o.toString()
  }

  companion object {
    fun fromJson(json: String?): WidgetConfig {
      if (json.isNullOrEmpty()) return WidgetConfig()
      return try {
        val o = JSONObject(json)
        WidgetConfig(scrimPercent = o.optInt("scrimPercent", 70).coerceIn(0, 100))
      } catch (e: Exception) {
        WidgetConfig()
      }
    }
  }
}

object WidgetConfigStore {
  private const val PREFS = "music_widget_config"
  private const val KEY = "config"

  @Volatile private var cached: WidgetConfig? = null

  fun read(context: Context): WidgetConfig {
    cached?.let { return it }
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val config = WidgetConfig.fromJson(prefs.getString(KEY, null))
    cached = config
    return config
  }

  fun write(context: Context, config: WidgetConfig) {
    cached = config
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    prefs.edit().putString(KEY, config.toJson()).apply()
  }
}
