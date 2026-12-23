package expo.modules.musicwidget

/** What the native player reports right now. */
data class PlayerSnapshot(
  val isPlaying: Boolean,
  val positionMs: Long,
  val durationMs: Long,
  val index: Int,
  val itemCount: Int
)

/** Merges the native player's state into the widget state. Pure and JVM-testable. */
object PlayerSync {
  fun merge(
    current: WidgetState,
    snapshot: PlayerSnapshot,
    queue: List<QueueItem>?,
    nowMs: Long
  ): WidgetState {
    if (snapshot.itemCount <= 0) return current
    val item = QueueMapper.itemFor(queue, snapshot.index, snapshot.itemCount)
    // Without a matching queue snapshot the track identity is unknown, so only the
    // playback fields of the track already shown can be updated.
    if (item == null && !current.hasTrack) return current

    val base = if (item != null) {
      current.copy(
        hasTrack = true,
        trackId = item.id,
        title = item.title,
        artist = item.artist,
        artwork = item.artwork
      )
    } else {
      current
    }
    val duration = when {
      snapshot.durationMs > 0L -> snapshot.durationMs
      item != null && item.durationMs > 0L -> item.durationMs
      else -> base.durationMs
    }
    return base.copy(
      isPlaying = snapshot.isPlaying,
      positionMs = if (snapshot.positionMs < 0L) 0L else snapshot.positionMs,
      durationMs = duration,
      updatedAtMs = nowMs
    )
  }
}
