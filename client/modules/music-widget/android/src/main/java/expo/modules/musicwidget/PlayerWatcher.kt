package expo.modules.musicwidget

import android.content.ComponentName
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import java.util.concurrent.Executor

/**
 * Listens to the audio service's media session from native code, so the widget keeps
 * updating after the app is swiped away and JS is no longer running. Everything here
 * runs on the main thread.
 */
object PlayerWatcher {
  private const val TAG = "MusicWidget"
  private const val RETRY_MS = 4000L
  private const val RECONNECT_DELAY_MS = 1500L

  private val main = Handler(Looper.getMainLooper())
  private val mainExecutor = Executor { runnable -> main.post(runnable) }

  private var appContext: Context? = null
  private var controller: MediaController? = null
  private var connecting = false
  private var lastAttemptMs = 0L

  private val controllerListener = object : MediaController.Listener {
    override fun onDisconnected(controller: MediaController) {
      Log.d(TAG, "watcher disconnected")
      this@PlayerWatcher.controller = null
      val app = appContext ?: return
      main.postDelayed({ connect(app) }, RECONNECT_DELAY_MS)
    }
  }

  private val playerListener = object : Player.Listener {
    override fun onEvents(player: Player, events: Player.Events) {
      if (events.containsAny(
          Player.EVENT_MEDIA_ITEM_TRANSITION,
          Player.EVENT_IS_PLAYING_CHANGED,
          Player.EVENT_PLAYBACK_STATE_CHANGED,
          Player.EVENT_PLAY_WHEN_READY_CHANGED,
          Player.EVENT_POSITION_DISCONTINUITY,
          Player.EVENT_TIMELINE_CHANGED
        )
      ) {
        val app = appContext ?: return
        sync(app, player, "event")
      }
    }
  }

  /** Safe to call from any thread and as often as you like. */
  fun ensureConnected(context: Context) {
    val app = context.applicationContext
    appContext = app
    main.post { connect(app) }
  }

  private fun connect(app: Context) {
    val existing = controller
    if (existing != null && existing.isConnected) return
    if (connecting) return
    val now = SystemClock.elapsedRealtime()
    if (now - lastAttemptMs < RETRY_MS) return
    lastAttemptMs = now
    connecting = true
    try {
      val token = SessionToken(app, ComponentName(app.packageName, PlaybackActions.SERVICE_CLASS))
      val future = MediaController.Builder(app, token)
        .setListener(controllerListener)
        .buildAsync()
      future.addListener({
        connecting = false
        try {
          val c = future.get()
          controller = c
          c.addListener(playerListener)
          Log.d(TAG, "watcher connected")
          sync(app, c, "connected")
        } catch (e: Exception) {
          controller = null
          Log.d(TAG, "watcher connect failed: ${e.javaClass.simpleName}")
        }
      }, mainExecutor)
    } catch (e: Exception) {
      connecting = false
      Log.d(TAG, "watcher setup failed: ${e.javaClass.simpleName}")
    }
  }

  private fun sync(app: Context, player: Player, reason: String) {
    try {
      val count = player.mediaItemCount
      if (count <= 0) return
      val state = player.playbackState
      val playing = player.isPlaying ||
        (player.playWhenReady && state == Player.STATE_BUFFERING)
      val rawDuration = player.duration
      val snapshot = PlayerSnapshot(
        isPlaying = playing && state != Player.STATE_ENDED,
        positionMs = player.currentPosition,
        durationMs = if (rawDuration == C.TIME_UNSET || rawDuration <= 0L) 0L else rawDuration,
        index = player.currentMediaItemIndex,
        itemCount = count
      )
      val now = System.currentTimeMillis()
      val current = WidgetStateStore.read(app)
      val merged = PlayerSync.merge(current, snapshot, WidgetQueueStore.get(app), now)
      val boot = PlaybackMath.bootTimeMs(now, SystemClock.elapsedRealtime())
      if (!UpdatePolicy.isRedundant(current, merged, now, boot)) {
        WidgetStateStore.write(app, merged)
        Log.d(TAG, "watcher sync reason=$reason index=${snapshot.index}/$count playing=${snapshot.isPlaying}")
        WidgetUpdater.updateAll(app, "player")
      }
    } catch (e: Exception) {
      Log.w(TAG, "watcher sync failed", e)
    }
  }
}
