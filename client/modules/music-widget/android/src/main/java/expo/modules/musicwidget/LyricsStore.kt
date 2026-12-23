package expo.modules.musicwidget

import org.json.JSONObject

/** The current track's lyrics, pushed by JS. Memory only: it is cheap to push again. */
object LyricsStore {
  @Volatile private var data: LyricsData? = null
  @Volatile private var version = 0

  fun get(): LyricsData? = data

  /** Changes whenever new lyrics arrive, so renders can tell they are out of date. */
  fun version(): Int = version

  @Synchronized
  fun set(newData: LyricsData?) {
    data = newData
    version++
  }

  fun parse(json: String?): LyricsData? {
    if (json.isNullOrEmpty()) return null
    return try {
      val o = JSONObject(json)
      val status = when (o.optString("status", "none")) {
        "loading" -> LyricsStatus.LOADING
        "ready" -> LyricsStatus.READY
        else -> LyricsStatus.NONE
      }
      val lines = ArrayList<LyricLine>()
      val linesJson = o.optJSONArray("lines")
      if (linesJson != null) {
        for (i in 0 until linesJson.length()) {
          val item = linesJson.optJSONObject(i) ?: continue
          lines.add(
            LyricLine(
              startMs = item.optLong("s", 0L),
              endMs = item.optLong("e", 0L),
              text = item.optString("t", "")
            )
          )
        }
      }
      lines.sortBy { it.startMs }
      val text = ArrayList<String>()
      val textJson = o.optJSONArray("text")
      if (textJson != null) {
        for (i in 0 until textJson.length()) {
          text.add(textJson.optString(i, ""))
        }
      }
      LyricsData(
        trackId = o.optString("trackId", ""),
        status = status,
        synced = o.optBoolean("synced", false),
        lines = lines,
        text = text
      )
    } catch (e: Exception) {
      null
    }
  }
}
