package expo.modules.musicwidget

/** Decides whether an incoming state would change anything the user can see. */
object UpdatePolicy {
  private const val POSITION_TOLERANCE_MS = 1500L
  private const val DURATION_TOLERANCE_MS = 1500L

  private fun absDiff(a: Long, b: Long): Long {
    val d = a - b
    return if (d < 0) -d else d
  }

  fun isRedundant(old: WidgetState, incoming: WidgetState, nowMs: Long, bootTimeMs: Long): Boolean {
    if (old.hasTrack != incoming.hasTrack) return false
    if (old.trackId != incoming.trackId) return false
    if (old.title != incoming.title) return false
    if (old.artist != incoming.artist) return false
    if (old.artwork != incoming.artwork) return false
    if (old.isPlaying != incoming.isPlaying) return false
    if (old.queueBoundaryState != incoming.queueBoundaryState) return false
    if (old.queueBoundaryAttempt != incoming.queueBoundaryAttempt) return false
    if (old.queueBoundaryMaxAttempts != incoming.queueBoundaryMaxAttempts) return false
    if (old.timerEndMs != incoming.timerEndMs) return false
    // JS and the native player round durations differently, so allow a small gap.
    if (absDiff(old.durationMs, incoming.durationMs) > DURATION_TOLERANCE_MS) return false
    if (PlaybackMath.isStale(old.updatedAtMs, bootTimeMs)) return false
    val expected = PlaybackMath.currentPositionMs(
      old.isPlaying, old.positionMs, old.durationMs, old.updatedAtMs, nowMs
    )
    return absDiff(expected, incoming.positionMs) <= POSITION_TOLERANCE_MS
  }
}
