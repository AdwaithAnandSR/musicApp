package expo.modules.musicwidget

/** Decides whether an incoming state from JS would change anything the user can see. */
object UpdatePolicy {
  private const val POSITION_TOLERANCE_MS = 1500L

  fun isRedundant(old: WidgetState, incoming: WidgetState, nowMs: Long, bootTimeMs: Long): Boolean {
    if (old.hasTrack != incoming.hasTrack) return false
    if (old.trackId != incoming.trackId) return false
    if (old.title != incoming.title) return false
    if (old.artist != incoming.artist) return false
    if (old.artwork != incoming.artwork) return false
    if (old.isPlaying != incoming.isPlaying) return false
    if (old.durationMs != incoming.durationMs) return false
    if (PlaybackMath.isStale(old.updatedAtMs, bootTimeMs)) return false
    val expected = PlaybackMath.currentPositionMs(
      old.isPlaying, old.positionMs, old.durationMs, old.updatedAtMs, nowMs
    )
    val diff = expected - incoming.positionMs
    return (if (diff < 0) -diff else diff) <= POSITION_TOLERANCE_MS
  }
}
