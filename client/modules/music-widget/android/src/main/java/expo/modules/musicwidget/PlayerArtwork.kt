package expo.modules.musicwidget

import android.graphics.Bitmap
import android.graphics.Color
import kotlin.math.max
import kotlin.math.min

/** Album-art derived visuals for the Music Player widget, cached per source bitmap. */
object PlayerArtwork {
  private const val WASH_SIZE = 192
  private const val SAMPLE_SIZE = 32
  private const val WASH_BASE_R = 18
  private const val WASH_BASE_G = 18
  private const val WASH_BASE_B = 20
  private const val WASH_BASE_WEIGHT = 0.78
  private const val WASH_ART_WEIGHT = 0.22
  private const val MIN_ACCENT_LUMINANCE = 0.48

  @Volatile private var washSource: Bitmap? = null
  @Volatile private var washResult: Bitmap? = null
  @Volatile private var accentSource: Bitmap? = null
  @Volatile private var accentValue: Int? = null

  /** Soft, darkened artwork wash used behind the player widget card. */
  @Synchronized
  fun wash(source: Bitmap?): Bitmap? {
    if (source == null) return null
    if (source === washSource) washResult?.let { return it }

    val crop = centerSquare(source)
    val small = Bitmap.createScaledBitmap(crop, SAMPLE_SIZE, SAMPLE_SIZE, true)
    val pixels = IntArray(SAMPLE_SIZE * SAMPLE_SIZE)
    small.getPixels(pixels, 0, SAMPLE_SIZE, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)

    val blurred = blur(blur(pixels, SAMPLE_SIZE), SAMPLE_SIZE)
    for (i in blurred.indices) {
      val p = blurred[i]
      val r = (((p shr 16) and 0xFF) * WASH_ART_WEIGHT + WASH_BASE_R * WASH_BASE_WEIGHT).toInt()
      val g = (((p shr 8) and 0xFF) * WASH_ART_WEIGHT + WASH_BASE_G * WASH_BASE_WEIGHT).toInt()
      val b = ((p and 0xFF) * WASH_ART_WEIGHT + WASH_BASE_B * WASH_BASE_WEIGHT).toInt()
      blurred[i] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    }

    val smallDark = Bitmap.createBitmap(SAMPLE_SIZE, SAMPLE_SIZE, Bitmap.Config.ARGB_8888)
    smallDark.setPixels(blurred, 0, SAMPLE_SIZE, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
    val out = Bitmap.createScaledBitmap(smallDark, WASH_SIZE, WASH_SIZE, true)
    washSource = source
    washResult = out
    return out
  }

  /** Saturated, readable accent derived from the cover; null when the art is nearly gray. */
  @Synchronized
  fun accent(source: Bitmap?): Int? {
    if (source == null) return null
    if (source === accentSource) return accentValue

    val cols = 12
    val rows = 12
    var sumR = 0
    var sumG = 0
    var sumB = 0
    var count = 0
    val hsv = FloatArray(3)
    for (row in 0 until rows) {
      val y = (source.height * (row + 0.5) / rows).toInt().coerceIn(0, source.height - 1)
      for (col in 0 until cols) {
        val x = (source.width * (col + 0.5) / cols).toInt().coerceIn(0, source.width - 1)
        val pixel = source.getPixel(x, y)
        val r = (pixel shr 16) and 0xFF
        val g = (pixel shr 8) and 0xFF
        val b = pixel and 0xFF
        Color.RGBToHSV(r, g, b, hsv)
        if (hsv[1] >= 0.28f && hsv[2] >= 0.22f) {
          sumR += r
          sumG += g
          sumB += b
          count++
        }
      }
    }

    val result = if (count < 4) {
      null
    } else {
      Color.RGBToHSV(
        sumR / count,
        sumG / count,
        sumB / count,
        hsv
      )
      val base = Color.HSVToColor(floatArrayOf(hsv[0], max(0.55f, hsv[1]), 0.92f))
      var lifted = base
      var mix = 0f
      while (Contrast.relativeLuminance(lifted) < MIN_ACCENT_LUMINANCE && mix < 0.85f) {
        mix += 0.05f
        lifted = blendWithWhite(base, mix)
      }
      lifted
    }
    accentSource = source
    accentValue = result
    return result
  }

  private fun blendWithWhite(color: Int, amount: Float): Int {
    val r = (color shr 16) and 0xFF
    val g = (color shr 8) and 0xFF
    val b = color and 0xFF
    val nr = (r + (255 - r) * amount).toInt().coerceIn(0, 255)
    val ng = (g + (255 - g) * amount).toInt().coerceIn(0, 255)
    val nb = (b + (255 - b) * amount).toInt().coerceIn(0, 255)
    return (0xFF shl 24) or (nr shl 16) or (ng shl 8) or nb
  }

  private fun centerSquare(source: Bitmap): Bitmap {
    val side = min(source.width, source.height)
    if (side <= 0) return source
    if (source.width == side && source.height == side) return source
    val x = (source.width - side) / 2
    val y = (source.height - side) / 2
    return Bitmap.createBitmap(source, x, y, side, side)
  }

  /** Two cheap 3x3 box-blur passes on a tiny sample produce a soft wash without RenderScript. */
  private fun blur(pixels: IntArray, size: Int): IntArray {
    val out = IntArray(pixels.size)
    for (y in 0 until size) {
      for (x in 0 until size) {
        var a = 0
        var r = 0
        var g = 0
        var b = 0
        for (dy in -1..1) {
          val yy = (y + dy).coerceIn(0, size - 1)
          for (dx in -1..1) {
            val xx = (x + dx).coerceIn(0, size - 1)
            val p = pixels[yy * size + xx]
            a += (p ushr 24) and 0xFF
            r += (p shr 16) and 0xFF
            g += (p shr 8) and 0xFF
            b += p and 0xFF
          }
        }
        out[y * size + x] = ((a / 9) shl 24) or ((r / 9) shl 16) or ((g / 9) shl 8) or (b / 9)
      }
    }
    return out
  }
}
