package expo.modules.musicwidget

/** WCAG-style contrast helpers for white text over artwork plus a black scrim. */
object Contrast {
  /** Luminance at which white text has exactly 4.5:1 contrast. */
  const val MAX_LUMINANCE_FOR_WHITE_TEXT = 1.05 / 4.5 - 0.05

  private fun channel(c: Int): Double {
    val s = c / 255.0
    return if (s <= 0.03928) s / 12.92 else Math.pow((s + 0.055) / 1.055, 2.4)
  }

  fun relativeLuminance(argb: Int): Double {
    val r = (argb shr 16) and 0xFF
    val g = (argb shr 8) and 0xFF
    val b = argb and 0xFF
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
  }

  fun averageLuminance(pixels: IntArray): Double {
    if (pixels.isEmpty()) return 0.0
    var sum = 0.0
    for (p in pixels) sum += relativeLuminance(p)
    return sum / pixels.size
  }

  fun contrastWithWhite(luminance: Double): Double = 1.05 / (luminance + 0.05)

  /**
   * Scrim strength (0..1) needed so white text over a background of this luminance
   * reaches 4.5:1. [zoneFactor] is how much of the full scrim strength actually
   * lands on the text area (the scrim is a gradient). Black overlay scales sRGB
   * channels, which scales luminance by roughly (1 - a)^2.4.
   */
  fun minScrimForWhiteText(luminance: Double, zoneFactor: Double = 0.6): Float {
    if (luminance <= MAX_LUMINANCE_FOR_WHITE_TEXT) return 0f
    val keep = Math.pow(MAX_LUMINANCE_FOR_WHITE_TEXT / luminance, 1.0 / 2.4)
    val neededOverlay = 1.0 - keep
    val strength = neededOverlay / zoneFactor
    return when {
      strength < 0.0 -> 0f
      strength > 1.0 -> 1f
      else -> strength.toFloat()
    }
  }
}
