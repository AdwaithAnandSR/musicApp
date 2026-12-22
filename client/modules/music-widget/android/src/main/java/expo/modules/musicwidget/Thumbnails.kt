package expo.modules.musicwidget

import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader

/** Small rounded square thumbnails (a few hundred KB at most), cached by source bitmap. */
object Thumbnails {
  @Volatile private var lastSource: Bitmap? = null
  @Volatile private var lastThumb: Bitmap? = null

  fun rounded(source: Bitmap, sizePx: Int, radiusPx: Float): Bitmap {
    if (source === lastSource) {
      lastThumb?.let { return it }
    }
    val out = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    val shader = BitmapShader(source, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
    val scale = maxOf(sizePx.toFloat() / source.width, sizePx.toFloat() / source.height)
    val dx = (sizePx - source.width * scale) / 2f
    val dy = (sizePx - source.height * scale) / 2f
    val matrix = Matrix()
    matrix.setScale(scale, scale)
    matrix.postTranslate(dx, dy)
    shader.setLocalMatrix(matrix)
    paint.shader = shader
    canvas.drawRoundRect(RectF(0f, 0f, sizePx.toFloat(), sizePx.toFloat()), radiusPx, radiusPx, paint)
    lastSource = source
    lastThumb = out
    return out
  }
}
