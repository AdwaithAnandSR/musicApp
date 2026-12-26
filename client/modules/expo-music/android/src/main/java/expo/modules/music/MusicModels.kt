package expo.modules.music

import android.net.Uri
import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import org.json.JSONArray
import org.json.JSONObject

data class MusicItem(
  val id: String,
  val uri: String,
  val title: String,
  val artist: String,
  val album: String,
  val artwork: String,
  val durationMs: Long,
  val isLocal: Boolean,
  val mimeType: String?
) {
  fun toJson(): JSONObject {
    val o = JSONObject()
    o.put("id", id)
    o.put("uri", uri)
    o.put("title", title)
    o.put("artist", artist)
    o.put("album", album)
    o.put("artwork", artwork)
    o.put("durationMs", durationMs)
    o.put("isLocal", isLocal)
    if (mimeType.isNullOrBlank()) o.put("mimeType", JSONObject.NULL) else o.put("mimeType", mimeType)
    return o
  }

  companion object {
    private fun JSONObject.str(key: String): String =
      if (isNull(key)) "" else optString(key, "")

    fun fromJson(o: JSONObject?): MusicItem? {
      if (o == null) return null
      val uri = o.str("uri")
      if (uri.isBlank()) return null
      val id = o.str("id").ifBlank { uri }
      return MusicItem(
        id = id,
        uri = uri,
        title = o.str("title"),
        artist = o.str("artist"),
        album = o.str("album"),
        artwork = o.str("artwork"),
        durationMs = o.optLong("durationMs", 0L).coerceAtLeast(0L),
        isLocal = o.optBoolean("isLocal", false),
        mimeType = if (o.isNull("mimeType")) null else o.optString("mimeType", "").ifBlank { null }
      )
    }

    fun fromJsonString(json: String?): MusicItem? {
      if (json.isNullOrBlank()) return null
      return try {
        fromJson(JSONObject(json))
      } catch (_: Exception) {
        null
      }
    }

    fun listFromJson(o: JSONObject?, key: String): List<MusicItem> {
      val array = o?.optJSONArray(key) ?: return emptyList()
      val items = ArrayList<MusicItem>(array.length())
      for (i in 0 until array.length()) {
        val item = fromJson(array.optJSONObject(i))
        if (item != null) items.add(item)
      }
      return items
    }

    fun toJsonArray(items: List<MusicItem>): JSONArray {
      val array = JSONArray()
      for (item in items) array.put(item.toJson())
      return array
    }
  }
}

object MusicKinds {
  const val MAIN = "main"
  const val PLAY_NEXT = "playNext"
  const val SMART = "smart"
}

object MusicExtras {
  const val KIND = "expo.music.kind"
  const val ITEM = "expo.music.item"
  const val SNAPSHOT = "expo.music.snapshot"
}

fun MusicItem.toMediaItem(kind: String): MediaItem {
  val extras = Bundle()
  extras.putString(MusicExtras.KIND, kind)
  extras.putString(MusicExtras.ITEM, toJson().toString())

  val metadataBuilder = MediaMetadata.Builder()
    .setTitle(title)
    .setArtist(artist)
    .setAlbumTitle(album)
    .setExtras(extras)
  if (artwork.isNotBlank()) {
    metadataBuilder.setArtworkUri(Uri.parse(artwork))
  }

  val builder = MediaItem.Builder()
    .setMediaId(id)
    .setUri(uri)
    .setMediaMetadata(metadataBuilder.build())
  if (!mimeType.isNullOrBlank()) builder.setMimeType(mimeType)
  return builder.build()
}

fun MediaItem.musicKind(): String =
  mediaMetadata.extras?.getString(MusicExtras.KIND) ?: MusicKinds.MAIN

fun MediaItem.musicItem(): MusicItem? {
  val fromExtras = mediaMetadata.extras?.getString(MusicExtras.ITEM)
  val parsed = MusicItem.fromJsonString(fromExtras)
  if (parsed != null) return parsed

  val uri = localConfiguration?.uri?.toString() ?: return null
  if (uri.isBlank()) return null
  val extras = mediaMetadata.extras ?: Bundle()
  return MusicItem(
    id = mediaId.ifBlank { uri },
    uri = uri,
    title = mediaMetadata.title?.toString() ?: "",
    artist = mediaMetadata.artist?.toString() ?: "",
    album = mediaMetadata.albumTitle?.toString() ?: "",
    artwork = mediaMetadata.artworkUri?.toString() ?: "",
    durationMs = extras.getLong("durationMs", 0L),
    isLocal = extras.getBoolean("isLocal", false),
    mimeType = null
  )
}

object MusicCommands {
  private const val PREFIX = "expo.modules.music."

  const val GET_STATE = "${PREFIX}GET_STATE"
  const val GET_TIMELINE_PART = "${PREFIX}GET_TIMELINE_PART"
  const val SET_QUEUE = "${PREFIX}SET_QUEUE"
  const val SET_QUEUE_PAGINATION = "${PREFIX}SET_QUEUE_PAGINATION"
  const val REPORT_QUEUE_CONTINUATION = "${PREFIX}REPORT_QUEUE_CONTINUATION"
  const val APPEND_QUEUE = "${PREFIX}APPEND_QUEUE"
  const val REMOVE_QUEUE = "${PREFIX}REMOVE_QUEUE"
  const val REPLACE_ITEM = "${PREFIX}REPLACE_ITEM"
  const val PLAY_INDEX = "${PREFIX}PLAY_INDEX"
  const val ADD_PLAY_NEXT = "${PREFIX}ADD_PLAY_NEXT"
  const val REMOVE_PLAY_NEXT = "${PREFIX}REMOVE_PLAY_NEXT"
  const val CLEAR_PLAY_NEXT = "${PREFIX}CLEAR_PLAY_NEXT"
  const val SET_SMART_NEXT = "${PREFIX}SET_SMART_NEXT"
  const val SET_SMART_QUEUE_ENABLED = "${PREFIX}SET_SMART_QUEUE_ENABLED"
  const val SET_REPEAT_MODE = "${PREFIX}SET_REPEAT_MODE"
  const val SET_QUEUE_LOOP_ALLOWED = "${PREFIX}SET_QUEUE_LOOP_ALLOWED"
  const val PLAY = "${PREFIX}PLAY"
  const val PAUSE = "${PREFIX}PAUSE"
  const val TOGGLE = "${PREFIX}TOGGLE"
  const val NEXT = "${PREFIX}NEXT"
  const val PREVIOUS = "${PREFIX}PREVIOUS"
  const val SEEK_TO = "${PREFIX}SEEK_TO"
  const val SET_PLAYBACK_RATE = "${PREFIX}SET_PLAYBACK_RATE"
  const val SET_SLEEP_TIMER = "${PREFIX}SET_SLEEP_TIMER"
  const val CLEAR_PLAYBACK = "${PREFIX}CLEAR_PLAYBACK"

  const val ARG_PAYLOAD = "payload"
  const val RESULT_SNAPSHOT = "snapshot"
  const val RESULT_TIMELINE_PART = "timelinePart"

  val allActions: List<String> = listOf(
    GET_STATE,
    GET_TIMELINE_PART,
    SET_QUEUE,
    SET_QUEUE_PAGINATION,
    REPORT_QUEUE_CONTINUATION,
    APPEND_QUEUE,
    REMOVE_QUEUE,
    REPLACE_ITEM,
    PLAY_INDEX,
    ADD_PLAY_NEXT,
    REMOVE_PLAY_NEXT,
    CLEAR_PLAY_NEXT,
    SET_SMART_NEXT,
    SET_SMART_QUEUE_ENABLED,
    SET_REPEAT_MODE,
    SET_QUEUE_LOOP_ALLOWED,
    PLAY,
    PAUSE,
    TOGGLE,
    NEXT,
    PREVIOUS,
    SEEK_TO,
    SET_PLAYBACK_RATE,
    SET_SLEEP_TIMER,
    CLEAR_PLAYBACK
  )
}
