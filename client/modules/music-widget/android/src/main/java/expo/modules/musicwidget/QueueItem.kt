package expo.modules.musicwidget

/** One entry of the app's play queue, as the widget needs it. */
data class QueueItem(
  val id: String,
  val title: String,
  val artist: String,
  val artwork: String,
  val durationMs: Long
)

/** Maps a native playlist position to the app's queue item. Pure and JVM-testable. */
object QueueMapper {
  /** Returns null unless the queue snapshot lines up with the native playlist. */
  fun itemFor(queue: List<QueueItem>?, index: Int, nativeCount: Int): QueueItem? {
    if (queue == null || queue.isEmpty()) return null
    if (queue.size != nativeCount) return null
    if (index < 0 || index >= nativeCount) return null
    return queue[index]
  }
}
