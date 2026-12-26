package expo.modules.musicwidget

data class LyricLine(val startMs: Long, val endMs: Long, val text: String)

enum class LyricsStatus { LOADING, NONE, READY }

/** Lyrics of one track as pushed by JS. [lines] are sorted by start time. */
data class LyricsData(
  val trackId: String,
  val status: LyricsStatus,
  val synced: Boolean,
  val lines: List<LyricLine>,
  val text: List<String>
)

/** Line timing, mirroring the in-app lyrics view. Pure and JVM-testable. */
object LyricsMath {
  /** A line becomes active this long before its timestamp. */
  const val LEAD_MS = 500L
  private const val DEFAULT_LINE_MS = 10_000L
  private const val MIN_DELAY_MS = 150L

  private fun windowEnd(lines: List<LyricLine>, index: Int): Long {
    val line = lines[index]
    return if (index + 1 < lines.size) {
      lines[index + 1].startMs - LEAD_MS
    } else if (line.endMs > 0L) {
      line.endMs
    } else {
      line.startMs - LEAD_MS + DEFAULT_LINE_MS
    }
  }

  /** Index of the line active at [positionMs], or -1 before the first line / after the last. */
  fun activeIndex(lines: List<LyricLine>, positionMs: Long): Int {
    if (lines.isEmpty()) return -1
    var low = 0
    var high = lines.size - 1
    var candidate = -1
    while (low <= high) {
      val mid = (low + high) ushr 1
      if (lines[mid].startMs - LEAD_MS <= positionMs) {
        candidate = mid
        low = mid + 1
      } else {
        high = mid - 1
      }
    }
    if (candidate == -1) return -1
    return if (positionMs < windowEnd(lines, candidate)) candidate else -1
  }

  /**
   * Milliseconds until the visible line next changes, or -1 when nothing will change
   * any more. Never smaller than a short minimum, so it cannot spin.
   */
  fun nextChangeDelayMs(lines: List<LyricLine>, positionMs: Long): Long {
    if (lines.isEmpty()) return -1L
    val active = activeIndex(lines, positionMs)
    val boundary: Long = if (active >= 0) {
      windowEnd(lines, active)
    } else {
      var upcoming = -1L
      for (line in lines) {
        val activation = line.startMs - LEAD_MS
        if (activation > positionMs) {
          upcoming = activation
          break
        }
      }
      if (upcoming < 0L) return -1L
      upcoming
    }
    val delay = boundary - positionMs
    return if (delay < MIN_DELAY_MS) MIN_DELAY_MS else delay
  }
}

enum class LyricsMode { NO_TRACK, LOADING, NONE, SYNCED, INSTRUMENTAL, PLAIN }

data class LyricsPresentation(
  val mode: LyricsMode,
  val prev: String,
  val current: String,
  val next: String
)

/** Decides what the lyrics widget shows. Pure and JVM-testable. */
object LyricsPresenter {
  private const val PLAIN_EXCERPT_LINES = 3

  fun present(
    data: LyricsData?,
    trackId: String,
    hasTrack: Boolean,
    positionMs: Long
  ): LyricsPresentation {
    if (!hasTrack) return LyricsPresentation(LyricsMode.NO_TRACK, "", "", "")
    // Lyrics that belong to another track are never shown.
    if (data == null || data.trackId != trackId) {
      return LyricsPresentation(LyricsMode.NONE, "", "", "")
    }
    when (data.status) {
      LyricsStatus.LOADING -> return LyricsPresentation(LyricsMode.LOADING, "", "", "")
      LyricsStatus.NONE -> return LyricsPresentation(LyricsMode.NONE, "", "", "")
      LyricsStatus.READY -> Unit
    }

    if (!data.synced || data.lines.isEmpty()) {
      val excerpt = data.text.filter { it.isNotBlank() }.take(PLAIN_EXCERPT_LINES)
      if (excerpt.isEmpty()) return LyricsPresentation(LyricsMode.NONE, "", "", "")
      return LyricsPresentation(LyricsMode.PLAIN, "", excerpt.joinToString("\n"), "")
    }

    val index = LyricsMath.activeIndex(data.lines, positionMs)
    if (index < 0) {
      // Before the first line or after the last: show a note, and what is coming first.
      val upcoming = if (positionMs < data.lines[0].startMs) data.lines[0].text else ""
      return LyricsPresentation(LyricsMode.INSTRUMENTAL, "", "", upcoming)
    }
    val text = data.lines[index].text
    if (text.isBlank()) {
      val next = if (index + 1 < data.lines.size) data.lines[index + 1].text else ""
      return LyricsPresentation(LyricsMode.INSTRUMENTAL, "", "", next)
    }
    val prev = if (index > 0) data.lines[index - 1].text else ""
    val next = if (index + 1 < data.lines.size) data.lines[index + 1].text else ""
    return LyricsPresentation(LyricsMode.SYNCED, prev, text, next)
  }
}
