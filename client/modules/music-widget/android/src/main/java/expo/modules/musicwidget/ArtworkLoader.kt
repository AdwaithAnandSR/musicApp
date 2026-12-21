package expo.modules.musicwidget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import android.util.Log
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Loads widget artwork from http(s), file:// or data:image sources, downsamples it
 * once, and caches the downsampled JPEG on disk. Widget bitmaps count against the
 * system's per-widget memory budget, so the decoded size is capped.
 */
object ArtworkLoader {
  private const val TAG = "MusicWidget"
  private const val MAX_EDGE_PX = 640
  private const val MAX_DOWNLOAD_BYTES = 8 * 1024 * 1024
  private const val MAX_CACHE_FILES = 12

  @Volatile private var memSource: String? = null
  @Volatile private var memBitmap: Bitmap? = null

  private fun cacheDir(context: Context): File {
    val dir = File(context.applicationContext.cacheDir, "music_widget_art")
    if (!dir.exists()) dir.mkdirs()
    return dir
  }

  private fun keyFor(source: String): String {
    val digest = MessageDigest.getInstance("SHA-1").digest(source.toByteArray())
    return digest.joinToString("") { "%02x".format(it) }
  }

  /** Fast path: memory or disk cache only. Never touches the network. */
  fun peek(context: Context, source: String): Bitmap? {
    if (source.isEmpty()) return null
    if (source == memSource) return memBitmap
    val file = File(cacheDir(context), keyFor(source) + ".jpg")
    if (!file.exists()) return null
    val bitmap = BitmapFactory.decodeFile(file.absolutePath) ?: return null
    memSource = source
    memBitmap = bitmap
    return bitmap
  }

  /** Full path: may download or read the original. Call off the main thread. */
  fun load(context: Context, source: String): Bitmap? {
    if (source.isEmpty()) return null
    peek(context, source)?.let { return it }
    return try {
      val raw = readBytes(source) ?: return null
      val bitmap = decodeDownsampled(raw) ?: return null
      val file = File(cacheDir(context), keyFor(source) + ".jpg")
      FileOutputStream(file).use { out ->
        bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)
      }
      trimCache(context)
      memSource = source
      memBitmap = bitmap
      bitmap
    } catch (t: Throwable) {
      Log.w(TAG, "artwork load failed", t)
      null
    }
  }

  private fun readBytes(source: String): ByteArray? {
    return when {
      source.startsWith("http://") || source.startsWith("https://") -> download(source)
      source.startsWith("file://") -> {
        val path = Uri.parse(source).path ?: return null
        val file = File(path)
        if (file.exists()) file.readBytes() else null
      }
      source.startsWith("data:image") -> {
        val comma = source.indexOf(',')
        if (comma < 0) null else Base64.decode(source.substring(comma + 1), Base64.DEFAULT)
      }
      else -> null
    }
  }

  private fun download(url: String): ByteArray? {
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.connectTimeout = 8000
    conn.readTimeout = 10000
    conn.instanceFollowRedirects = true
    try {
      if (conn.responseCode !in 200..299) return null
      val out = ByteArrayOutputStream()
      val buffer = ByteArray(16 * 1024)
      conn.inputStream.use { input ->
        while (true) {
          val read = input.read(buffer)
          if (read < 0) break
          out.write(buffer, 0, read)
          if (out.size() > MAX_DOWNLOAD_BYTES) return null
        }
      }
      return out.toByteArray()
    } finally {
      conn.disconnect()
    }
  }

  private fun decodeDownsampled(data: ByteArray): Bitmap? {
    val bounds = BitmapFactory.Options()
    bounds.inJustDecodeBounds = true
    BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sample = 1
    while (bounds.outWidth / (sample * 2) >= MAX_EDGE_PX && bounds.outHeight / (sample * 2) >= MAX_EDGE_PX) {
      sample *= 2
    }
    val opts = BitmapFactory.Options()
    opts.inSampleSize = sample
    val decoded = BitmapFactory.decodeByteArray(data, 0, data.size, opts) ?: return null
    val longest = maxOf(decoded.width, decoded.height)
    if (longest <= MAX_EDGE_PX) return decoded
    val scale = MAX_EDGE_PX.toFloat() / longest
    val w = maxOf(1, (decoded.width * scale).toInt())
    val h = maxOf(1, (decoded.height * scale).toInt())
    return Bitmap.createScaledBitmap(decoded, w, h, true)
  }

  private fun trimCache(context: Context) {
    val files = cacheDir(context).listFiles() ?: return
    if (files.size <= MAX_CACHE_FILES) return
    files.sortedBy { it.lastModified() }
      .take(files.size - MAX_CACHE_FILES)
      .forEach { it.delete() }
  }
}
