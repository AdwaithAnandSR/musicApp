package expo.modules.musicwidget

/** Pure helpers (no Android imports) so they can be unit-tested on a plain JVM. */
object PlaybackMath {
  private const val BOOT_TOLERANCE_MS = 2000L

  /** Approximate wall-clock time of the last boot. */
  fun bootTimeMs(nowWallMs: Long, elapsedRealtimeMs: Long): Long = nowWallMs - elapsedRealtimeMs

  /** A saved "playing" state written before the last boot cannot still be playing. */
  fun isStale(updatedAtMs: Long, bootTimeMs: Long): Boolean =
    updatedAtMs > 0L && updatedAtMs < bootTimeMs - BOOT_TOLERANCE_MS

  fun currentPositionMs(
    isPlaying: Boolean,
    positionMs: Long,
    durationMs: Long,
    updatedAtMs: Long,
    nowWallMs: Long
  ): Long {
    var pos = if (positionMs < 0L) 0L else positionMs
    if (isPlaying && updatedAtMs > 0L) {
      val delta = nowWallMs - updatedAtMs
      if (delta > 0L) pos += delta
    }
    if (durationMs > 0L && pos > durationMs) pos = durationMs
    return pos
  }

  /** Progress in thousandths, 0..1000. */
  fun progressPermille(positionMs: Long, durationMs: Long): Int {
    if (durationMs <= 0L) return 0
    val v = (positionMs * 1000L) / durationMs
    return when {
      v < 0L -> 0
      v > 1000L -> 1000
      else -> v.toInt()
    }
  }
}
