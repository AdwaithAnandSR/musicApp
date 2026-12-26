package expo.modules.musicwidget

enum class SizeClass { TINY, WIDE, SQUARE, FULL, LARGE }

/** Maps a widget's size in dp to the layout family that fits it. Pure, JVM-testable. */
object SizeClassifier {
  /** Below this height the full two-row layouts would clip. */
  const val COMPACT_HEIGHT_DP = 105
  const val LARGE_HEIGHT_DP = 180
  const val WIDE_MIN_WIDTH_DP = 180
  const val SQUARE_MIN_WIDTH_DP = 130
  const val FULL_MIN_WIDTH_DP = 200

  fun classify(widthDp: Int, heightDp: Int): SizeClass {
    if (widthDp <= 0 || heightDp <= 0) return SizeClass.FULL
    if (heightDp < COMPACT_HEIGHT_DP) {
      return if (widthDp >= WIDE_MIN_WIDTH_DP) SizeClass.WIDE else SizeClass.TINY
    }
    if (widthDp < SQUARE_MIN_WIDTH_DP) return SizeClass.TINY
    if (widthDp < FULL_MIN_WIDTH_DP) return SizeClass.SQUARE
    return if (heightDp >= LARGE_HEIGHT_DP) SizeClass.LARGE else SizeClass.FULL
  }

  fun hasProgressBar(sizeClass: SizeClass): Boolean = sizeClass != SizeClass.TINY

  /** The Compact widget shows its one-row layout from this width up. */
  fun compactUsesRow(widthDp: Int): Boolean = widthDp <= 0 || widthDp >= WIDE_MIN_WIDTH_DP

  /** The Music Player widget matches the legacy breakpoint for its compact layout. */
  fun playerUsesCompact(widthDp: Int, heightDp: Int): Boolean {
    if (widthDp > 0 && widthDp < 280) return true
    if (heightDp > 0 && heightDp < 120) return true
    return false
  }
}
