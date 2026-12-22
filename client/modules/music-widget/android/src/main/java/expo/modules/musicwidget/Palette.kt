package expo.modules.musicwidget

/** Picks a card background from artwork that always keeps white text readable. */
object Palette {
  val DEFAULT_BACKGROUND: Int = 0xFF1B1B1F.toInt()

  /** Luminance cap for backgrounds: white text then has at least 7:1 contrast. */
  const val MAX_BACKGROUND_LUMINANCE = 0.10

  fun averageColor(pixels: IntArray): Int {
    if (pixels.isEmpty()) return DEFAULT_BACKGROUND
    var r = 0L
    var g = 0L
    var b = 0L
    for (p in pixels) {
      r += (p shr 16) and 0xFF
      g += (p shr 8) and 0xFF
      b += p and 0xFF
    }
    val n = pixels.size
    return (0xFF shl 24) or ((r / n).toInt() shl 16) or ((g / n).toInt() shl 8) or (b / n).toInt()
  }

  fun darkenForWhiteText(argb: Int, maxLuminance: Double = MAX_BACKGROUND_LUMINANCE): Int {
    var r = (argb shr 16) and 0xFF
    var g = (argb shr 8) and 0xFF
    var b = argb and 0xFF
    var color = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    var guard = 0
    while (Contrast.relativeLuminance(color) > maxLuminance && guard < 60) {
      r = (r * 0.9).toInt()
      g = (g * 0.9).toInt()
      b = (b * 0.9).toInt()
      color = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
      guard++
    }
    return color
  }

  fun backgroundFor(pixels: IntArray): Int = darkenForWhiteText(averageColor(pixels))
}
