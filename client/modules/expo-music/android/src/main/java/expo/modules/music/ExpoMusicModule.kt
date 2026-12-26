package expo.modules.music

import android.content.ComponentName
import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaController
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import androidx.annotation.OptIn
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.Executor

@OptIn(UnstableApi::class)
class ExpoMusicModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private val mainExecutor = Executor { command -> mainHandler.post(command) }

  private var controller: MediaController? = null
  private var controllerFuture: ListenableFuture<MediaController>? = null
  private var connecting = false
  @Volatile
  private var destroyed = false
  private var progressStarted = false
  private val pendingConnectCallbacks = mutableListOf<(MediaController?) -> Unit>()

  private val controllerListener = object : MediaController.Listener {
    override fun onDisconnected(controller: MediaController) {
      mainHandler.post {
        if (this@ExpoMusicModule.controller === controller) {
          this@ExpoMusicModule.controller = null
          controllerFuture = null
        }
      }
    }

    override fun onExtrasChanged(controller: MediaController, extras: Bundle) {
      val snapshot = extras.getString(MusicExtras.SNAPSHOT) ?: return
      sendEvent("onPlaybackState", mapOf("snapshot" to snapshot))
    }
  }

  private val progressRunnable = object : Runnable {
    override fun run() {
      if (destroyed) return
      val c = controller
      if (c != null) {
        try {
          val count = c.mediaItemCount
          val index = c.currentMediaItemIndex
          val state = c.playbackState
          val playWhenReady = c.playWhenReady
          if (count > 0 && index in 0 until count && playWhenReady && state != Player.STATE_IDLE && state != Player.STATE_ENDED) {
            val rawDuration = try {
              c.duration
            } catch (_: Exception) {
              C.TIME_UNSET
            }
            val durationMs: Long? = if (rawDuration == C.TIME_UNSET || rawDuration < 0L) null else rawDuration
            val rawBuffered = try {
              c.bufferedPosition
            } catch (_: Exception) {
              C.TIME_UNSET
            }
            val positionMs = c.currentPosition.coerceAtLeast(0L)
            val bufferedPositionMs = if (rawBuffered == C.TIME_UNSET) positionMs else rawBuffered.coerceAtLeast(0L)
            val isBuffering = state == Player.STATE_BUFFERING
            val isPlaying = (state == Player.STATE_READY || isBuffering) &&
              c.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_NONE
            sendEvent(
              "onPlaybackProgress",
              mapOf(
                "positionMs" to positionMs,
                "bufferedPositionMs" to bufferedPositionMs,
                "durationMs" to durationMs,
                "isPlaying" to isPlaying,
                "isBuffering" to isBuffering,
                "playbackState" to state,
                "currentIndex" to index,
                "updatedAtMs" to System.currentTimeMillis()
              )
            )
          }
        } catch (_: Exception) {
        }
      }
      mainHandler.postDelayed(this, PROGRESS_INTERVAL_MS)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("ExpoMusic")

    Events("onPlaybackState", "onPlaybackProgress")

    AsyncFunction("connect") { promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      mainHandler.post {
        ensureConnected(context) { c ->
          if (c != null) promise.resolve(true) else promise.reject("E_MUSIC_CONNECT", "Unable to connect to playback service", null)
        }
      }
    }

    AsyncFunction("sendCommand") { action: String, payload: String, promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      mainHandler.post {
        ensureConnected(context) { c ->
          if (c == null) {
            promise.reject("E_MUSIC_CONNECT", "Unable to connect to playback service", null)
            return@ensureConnected
          }
          try {
            val command = SessionCommand(action, Bundle.EMPTY)
            val args = Bundle().apply { putString(MusicCommands.ARG_PAYLOAD, payload) }
            val future = c.sendCustomCommand(command, args)
            future.addListener({
              mainHandler.post {
                try {
                  val result = future.get()
                  if (result.resultCode != SessionResult.RESULT_SUCCESS) {
                    promise.reject(
                      "E_MUSIC_COMMAND",
                      "Playback command failed ($action): ${result.resultCode}",
                      null
                    )
                    return@post
                  }
                  val snapshot = result.extras?.getString(MusicCommands.RESULT_SNAPSHOT)
                    ?: c.sessionExtras?.getString(MusicExtras.SNAPSHOT)
                    ?: ""
                  promise.resolve(snapshot)
                } catch (e: Exception) {
                  promise.reject("E_MUSIC_COMMAND", e.message ?: "Playback command failed", e)
                }
              }
            }, mainExecutor)
          } catch (e: Exception) {
            promise.reject("E_MUSIC_COMMAND", e.message ?: "Playback command failed", e)
          }
        }
      }
    }

    AsyncFunction("getTimelinePart") { kind: String, offset: Int, limit: Int, promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      mainHandler.post {
        ensureConnected(context) { c ->
          if (c == null) {
            promise.reject("E_MUSIC_CONNECT", "Unable to connect to playback service", null)
            return@ensureConnected
          }
          try {
            val command = SessionCommand(MusicCommands.GET_TIMELINE_PART, Bundle.EMPTY)
            val payload = org.json.JSONObject().apply {
              put("kind", kind)
              put("offset", offset)
              put("limit", limit)
            }.toString()
            val args = Bundle().apply { putString(MusicCommands.ARG_PAYLOAD, payload) }
            val future = c.sendCustomCommand(command, args)
            future.addListener({
              mainHandler.post {
                try {
                  val result = future.get()
                  if (result.resultCode != SessionResult.RESULT_SUCCESS) {
                    promise.reject(
                      "E_MUSIC_COMMAND",
                      "Timeline part request failed: ${result.resultCode}",
                      null
                    )
                    return@post
                  }
                  val part = result.extras?.getString(MusicCommands.RESULT_TIMELINE_PART) ?: "{}"
                  promise.resolve(part)
                } catch (e: Exception) {
                  promise.reject("E_MUSIC_COMMAND", e.message ?: "Timeline part request failed", e)
                }
              }
            }, mainExecutor)
          } catch (e: Exception) {
            promise.reject("E_MUSIC_COMMAND", e.message ?: "Timeline part request failed", e)
          }
        }
      }
    }

    OnDestroy {
      destroyed = true
      mainHandler.post {
        mainHandler.removeCallbacks(progressRunnable)
        val callbacks = pendingConnectCallbacks.toList()
        pendingConnectCallbacks.clear()
        callbacks.forEach { it(null) }
        controller?.release()
        controller = null
        controllerFuture?.let { MediaController.releaseFuture(it) }
        controllerFuture = null
        connecting = false
      }
    }
  }

  private fun ensureConnected(context: Context?, callback: (MediaController?) -> Unit) {
    if (destroyed) {
      callback(null)
      return
    }
    val existing = controller
    if (existing != null) {
      callback(existing)
      return
    }
    pendingConnectCallbacks.add(callback)
    if (connecting) return
    if (context == null) {
      connecting = false
      failPendingConnections()
      return
    }
    connecting = true
    val token = SessionToken(
      context,
      ComponentName(context, MusicPlaybackService::class.java)
    )
    val future = MediaController.Builder(context, token)
      .setApplicationLooper(Looper.getMainLooper())
      .setListener(controllerListener)
      .buildAsync()
    controllerFuture = future
    future.addListener({
      mainHandler.post {
        if (controllerFuture !== future) return@post
        connecting = false
        if (destroyed) {
          controllerFuture = null
          MediaController.releaseFuture(future)
          failPendingConnections()
          return@post
        }
        try {
          val connected = future.get()
          controller = connected
          val callbacks = pendingConnectCallbacks.toList()
          pendingConnectCallbacks.clear()
          callbacks.forEach { it(connected) }
          val extras = connected.sessionExtras
          extras.getString(MusicExtras.SNAPSHOT)?.let { snapshot ->
            sendEvent("onPlaybackState", mapOf("snapshot" to snapshot))
          }
          startProgressLoop()
        } catch (_: Exception) {
          controllerFuture = null
          failPendingConnections()
        }
      }
    }, mainExecutor)
  }

  private fun failPendingConnections() {
    val callbacks = pendingConnectCallbacks.toList()
    pendingConnectCallbacks.clear()
    callbacks.forEach { it(null) }
  }

  private fun startProgressLoop() {
    if (progressStarted) return
    progressStarted = true
    mainHandler.post(progressRunnable)
  }

  companion object {
    private const val PROGRESS_INTERVAL_MS = 250L
  }
}
