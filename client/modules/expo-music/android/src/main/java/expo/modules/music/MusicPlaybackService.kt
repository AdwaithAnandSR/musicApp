package expo.modules.music

import android.app.PendingIntent
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionCommands
import androidx.media3.session.SessionResult
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONArray
import org.json.JSONObject

@OptIn(UnstableApi::class)
class MusicPlaybackService : MediaLibraryService() {
  private lateinit var player: ExoPlayer
  private var mediaSession: MediaLibrarySession? = null

  private val mainHandler = Handler(Looper.getMainLooper())

  private var repeatMode: String = "queue"
  private var queueRepeatAllowed: Boolean = true
  private var smartQueueEnabled: Boolean = false
  private var timerEndMs: Long? = null
  private var meta: JSONObject = JSONObject()
  private var revision: Long = 0L
  private var lastError: String? = null
  private var suppressPlayerCallbacks = false
  private var internalTimelineMutation = false
  private var transitionCleanupPending = false
  private var destroyed = false
  private var pagination: JSONObject? = null
  private var queueHasMore: Boolean = false
  private var boundaryState: String = "idle"
  private var boundaryRequestId: Long = 0L
  private var boundaryAttempt: Int = 0
  private var boundaryError: String? = null
  private var boundaryRetryRunnable: Runnable? = null

  private val customSessionCommands: List<SessionCommand> =
    MusicCommands.allActions.map { SessionCommand(it, Bundle.EMPTY) }

  private val cleanupRunnable = Runnable {
    if (!transitionCleanupPending) return@Runnable
    transitionCleanupPending = false
    if (destroyed || suppressPlayerCallbacks) return@Runnable
    cleanupAfterTransition()
  }

  private val persistRunnable = Runnable {
    persistNow()
  }

  private val positionPersistRunnable = object : Runnable {
    override fun run() {
      if (destroyed) return
      if (player.mediaItemCount > 0) persistPosition()
      mainHandler.postDelayed(this, POSITION_PERSIST_INTERVAL_MS)
    }
  }

  private val timerRunnable = Runnable {
    if (destroyed) return@Runnable
    clearPlaybackState()
    updateSnapshot()
    pauseAllPlayersAndStopSelf()
  }

  private val playerListener = object : Player.Listener {
    override fun onEvents(player: Player, events: Player.Events) {
      if (suppressPlayerCallbacks || internalTimelineMutation || destroyed) return
      val relevant = events.containsAny(
        Player.EVENT_TIMELINE_CHANGED,
        Player.EVENT_MEDIA_ITEM_TRANSITION,
        Player.EVENT_PLAYBACK_STATE_CHANGED,
        Player.EVENT_PLAY_WHEN_READY_CHANGED,
        Player.EVENT_IS_PLAYING_CHANGED,
        Player.EVENT_REPEAT_MODE_CHANGED,
        Player.EVENT_PLAYER_ERROR,
        Player.EVENT_POSITION_DISCONTINUITY,
        Player.EVENT_PLAYBACK_PARAMETERS_CHANGED,
        Player.EVENT_PLAYBACK_SUPPRESSION_REASON_CHANGED
      )
      if (!relevant) return
      if (events.contains(Player.EVENT_PLAYER_ERROR)) {
        lastError = player.playerError?.message
      }
      if (
        events.contains(Player.EVENT_PLAYBACK_STATE_CHANGED) &&
        player.playbackState == Player.STATE_ENDED &&
        player.playWhenReady &&
        queueHasMore &&
        boundaryState == "idle"
      ) {
        beginBoundaryContinuation(true)
      }
      updateSnapshot()
      schedulePersist()
    }

    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
      if (suppressPlayerCallbacks || internalTimelineMutation || destroyed) return
      if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED) return
      transitionCleanupPending = true
      mainHandler.removeCallbacks(cleanupRunnable)
      mainHandler.post(cleanupRunnable)
    }
  }

  private val sessionCallback = object : MediaLibrarySession.Callback {
    override fun onConnect(
      session: MediaSession,
      controller: MediaSession.ControllerInfo
    ): MediaSession.ConnectionResult {
      val availableCommands = SessionCommands.Builder()
        .addSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS.commands)
        .addSessionCommands(customSessionCommands)
        .build()
      return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
        .setAvailableSessionCommands(availableCommands)
        .build()
    }

    override fun onCustomCommand(
      session: MediaSession,
      controller: MediaSession.ControllerInfo,
      customCommand: SessionCommand,
      args: Bundle
    ): ListenableFuture<SessionResult> {
      val action = customCommand.customAction
      if (!MusicCommands.allActions.contains(action)) {
        return Futures.immediateFuture(SessionResult(SessionResult.RESULT_ERROR_NOT_SUPPORTED))
      }
      val payload = parsePayload(args)
      if (action == MusicCommands.GET_TIMELINE_PART) {
        val part = buildTimelinePart(payload)
        return Futures.immediateFuture(
          SessionResult(
            SessionResult.RESULT_SUCCESS,
            Bundle().apply { putString(MusicCommands.RESULT_TIMELINE_PART, part.toString()) }
          )
        )
      }
      val handled = dispatchCommand(action, payload)
      val snapshot = updateSnapshot()
      if (handled && action != MusicCommands.GET_STATE) schedulePersist()
      if (handled && action == MusicCommands.CLEAR_PLAYBACK) {
        pauseAllPlayersAndStopSelf()
      }
      val resultExtras = Bundle().apply {
        putString(MusicCommands.RESULT_SNAPSHOT, snapshot)
      }
      val code = if (handled) SessionResult.RESULT_SUCCESS else SessionResult.RESULT_ERROR_INVALID_STATE
      return Futures.immediateFuture(SessionResult(code, resultExtras))
    }

    override fun onPlaybackResumption(
      session: MediaSession,
      controller: MediaSession.ControllerInfo,
      isForPlayback: Boolean
    ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
      return try {
        val restored = if (player.mediaItemCount > 0) null else MusicSessionStore.load(this@MusicPlaybackService)
        val mediaItems: List<MediaItem>
        val startIndex: Int
        val startPositionMs: Long
        if (restored != null && restored.timeline.isNotEmpty()) {
          mediaItems = restored.timeline.map { it.item.toMediaItem(normalizeTimelineKind(it.kind)) }
          startIndex = restored.currentIndex.coerceIn(0, mediaItems.size - 1)
          startPositionMs = restored.positionMs.coerceAtLeast(0L)
        } else if (player.mediaItemCount > 0) {
          val entries = snapshotTimelineEntries()
          mediaItems = entries.map { it.item.toMediaItem(it.kind) }
          startIndex = player.currentMediaItemIndex.coerceIn(0, mediaItems.size - 1)
          startPositionMs = player.currentPosition.coerceAtLeast(0L)
        } else {
          mediaItems = emptyList()
          startIndex = C.INDEX_UNSET
          startPositionMs = C.TIME_UNSET
        }
        Futures.immediateFuture(
          MediaSession.MediaItemsWithStartPosition(mediaItems, startIndex, startPositionMs)
        )
      } catch (error: Exception) {
        Futures.immediateFailedFuture(error)
      }
    }

    @Suppress("DEPRECATION")
    override fun onPlayerCommandRequest(
      session: MediaSession,
      controller: MediaSession.ControllerInfo,
      playerCommand: Int
    ): Int {
      return when (playerCommand) {
        Player.COMMAND_SEEK_TO_NEXT,
        Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> {
          performNext()
          updateSnapshot()
          schedulePersist()
          SessionResult.RESULT_INFO_SKIPPED
        }
        Player.COMMAND_SEEK_TO_PREVIOUS,
        Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> {
          performPrevious()
          updateSnapshot()
          schedulePersist()
          SessionResult.RESULT_INFO_SKIPPED
        }
        else -> SessionResult.RESULT_SUCCESS
      }
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val action = intent?.action
    if (isWidgetAction(action)) {
      val hasTimeline = player.mediaItemCount > 0 && player.currentMediaItem != null
      if (!hasTimeline) {
        if (action != MusicCommands.PAUSE) {
          MusicWidgetResumeService.launch(applicationContext, action!!)
        }
        updateSnapshot()
        stopSelf()
        return START_NOT_STICKY
      }
      dispatchCommand(action!!, JSONObject())
      updateSnapshot()
      schedulePersist()
      if (action != MusicCommands.PAUSE && boundaryState == "fetching") {
        MusicWidgetResumeService.launch(
          applicationContext,
          MusicWidgetResumeService.WAKE_ACTION
        )
      }
      return START_STICKY
    }
    return super.onStartCommand(intent, flags, startId)
  }

  private fun isWidgetAction(action: String?): Boolean = when (action) {
    MusicCommands.PLAY,
    MusicCommands.PAUSE,
    MusicCommands.TOGGLE,
    MusicCommands.NEXT,
    MusicCommands.PREVIOUS -> true
    else -> false
  }

  override fun onCreate() {
    super.onCreate()
    val audioAttributes = AudioAttributes.Builder()
      .setUsage(C.USAGE_MEDIA)
      .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
      .build()

    player = ExoPlayer.Builder(applicationContext)
      .setAudioAttributes(audioAttributes, true)
      .setHandleAudioBecomingNoisy(true)
      .setWakeMode(C.WAKE_MODE_LOCAL)
      .build()

    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val sessionActivity = launchIntent?.let {
      PendingIntent.getActivity(
        this,
        0,
        it,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    }
    val sessionBuilder = MediaLibrarySession.Builder(this, player, sessionCallback)
      .setId("expo-music")
    if (sessionActivity != null) sessionBuilder.setSessionActivity(sessionActivity)
    mediaSession = sessionBuilder.build()

    val notificationProvider = DefaultMediaNotificationProvider.Builder(this)
      .setChannelId("expo_music_playback")
      .setChannelName(R.string.expo_music_notification_channel)
      .setNotificationId(2001)
      .build()
    notificationProvider.setSmallIcon(android.R.drawable.ic_media_play)
    setMediaNotificationProvider(notificationProvider)

    player.addListener(playerListener)
    restoreSession()
    updateSnapshot()
    mainHandler.postDelayed(positionPersistRunnable, POSITION_PERSIST_INTERVAL_MS)
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = mediaSession

  override fun onTaskRemoved(rootIntent: Intent?) {
    val keepForBoundary = boundaryState != "idle"
    if (
      keepForBoundary ||
      (player.playWhenReady && player.playbackState != Player.STATE_IDLE && player.playbackState != Player.STATE_ENDED)
    ) {
      persistNow()
      persistPosition()
      return
    }
    clearPlaybackState()
    updateSnapshot()
    pauseAllPlayersAndStopSelf()
  }

  override fun onDestroy() {
    destroyed = true
    cancelBoundaryRetry()
    mainHandler.removeCallbacks(cleanupRunnable)
    mainHandler.removeCallbacks(persistRunnable)
    mainHandler.removeCallbacks(positionPersistRunnable)
    mainHandler.removeCallbacks(timerRunnable)
    try {
      if (player.mediaItemCount > 0) {
        persistNow()
        persistPosition()
      }
    } catch (_: Exception) {
    }
    broadcastWidgetClear()
    player.removeListener(playerListener)
    mediaSession?.release()
    mediaSession = null
    player.release()
    super.onDestroy()
  }

  private fun parsePayload(args: Bundle): JSONObject {
    val raw = args.getString(MusicCommands.ARG_PAYLOAD)
    if (raw.isNullOrBlank()) return JSONObject()
    return try {
      JSONObject(raw)
    } catch (_: Exception) {
      JSONObject()
    }
  }

  private fun dispatchCommand(action: String, payload: JSONObject): Boolean {
    return when (action) {
      MusicCommands.GET_STATE -> true
      MusicCommands.SET_QUEUE -> handleSetQueue(payload)
      MusicCommands.SET_QUEUE_PAGINATION -> handleSetQueuePagination(payload)
      MusicCommands.REPORT_QUEUE_CONTINUATION -> handleReportQueueContinuation(payload)
      MusicCommands.APPEND_QUEUE -> handleAppendQueue(payload)
      MusicCommands.REMOVE_QUEUE -> handleRemoveQueue(payload)
      MusicCommands.REPLACE_ITEM -> handleReplaceItem(payload)
      MusicCommands.PLAY_INDEX -> handlePlayIndex(payload)
      MusicCommands.ADD_PLAY_NEXT -> handleAddPlayNext(payload)
      MusicCommands.REMOVE_PLAY_NEXT -> handleRemovePlayNext(payload)
      MusicCommands.CLEAR_PLAY_NEXT -> handleClearPlayNext()
      MusicCommands.SET_SMART_NEXT -> handleSetSmartNext(payload)
      MusicCommands.SET_SMART_QUEUE_ENABLED -> handleSetSmartQueueEnabled(payload)
      MusicCommands.SET_REPEAT_MODE -> handleSetRepeatMode(payload)
      MusicCommands.SET_QUEUE_LOOP_ALLOWED -> handleSetQueueLoopAllowed(payload)
      MusicCommands.PLAY -> {
        performPlay()
        true
      }
      MusicCommands.PAUSE -> {
        player.pause()
        true
      }
      MusicCommands.TOGGLE -> {
        if (player.playWhenReady && player.playbackState != Player.STATE_ENDED) player.pause() else performPlay()
        true
      }
      MusicCommands.NEXT -> {
        performNext()
        true
      }
      MusicCommands.PREVIOUS -> {
        performPrevious()
        true
      }
      MusicCommands.SEEK_TO -> handleSeekTo(payload)
      MusicCommands.SET_PLAYBACK_RATE -> handleSetPlaybackRate(payload)
      MusicCommands.SET_SLEEP_TIMER -> handleSetSleepTimer(payload)
      MusicCommands.CLEAR_PLAYBACK -> {
        clearPlaybackState()
        true
      }
      else -> false
    }
  }

  private fun restoreSession() {
    val restored = MusicSessionStore.load(this) ?: return
    val now = System.currentTimeMillis()
    if (restored.timerEndMs != null && restored.timerEndMs <= now) {
      MusicSessionStore.clear(this)
      timerEndMs = null
      return
    }

    suppressPlayerCallbacks = true
    try {
      repeatMode = normalizeRepeatMode(restored.repeatMode)
      queueRepeatAllowed = restored.queueRepeatAllowed
      smartQueueEnabled = restored.smartQueueEnabled
      timerEndMs = restored.timerEndMs
      meta = restored.meta
      queueHasMore = restored.queueHasMore
      pagination = restored.queuePagination
      boundaryState = "idle"
      boundaryAttempt = 0
      boundaryError = null
      val mediaItems = restored.timeline.map { entry ->
        entry.item.toMediaItem(normalizeTimelineKind(entry.kind))
      }
      if (mediaItems.isNotEmpty()) {
        val startIndex = restored.currentIndex.coerceIn(0, mediaItems.size - 1)
        val startPosition = restored.positionMs.coerceAtLeast(0L)
        player.playWhenReady = false
        player.setMediaItems(mediaItems, startIndex, startPosition)
        player.seekTo(startIndex, startPosition)
        applyRepeatMode()
        scheduleTimerIfNeeded()
      }
    } finally {
      suppressPlayerCallbacks = false
    }
  }

  private fun handleSetQueue(payload: JSONObject): Boolean {
    val items = MusicItem.listFromJson(payload, "items")
    if (items.isEmpty()) {
      clearPlaybackState()
      return true
    }

    if (payload.has("repeatMode")) repeatMode = normalizeRepeatMode(payload.optString("repeatMode", repeatMode))
    if (payload.has("queueRepeatAllowed")) queueRepeatAllowed = payload.optBoolean("queueRepeatAllowed", queueRepeatAllowed)
    if (payload.has("smartQueueEnabled")) smartQueueEnabled = payload.optBoolean("smartQueueEnabled", smartQueueEnabled)
    cancelBoundaryContinuation()
    queueHasMore = payload.optBoolean("queueHasMore", false)
    pagination = if (payload.has("queuePagination") && !payload.isNull("queuePagination")) {
      payload.optJSONObject("queuePagination")
    } else {
      null
    }
    meta = payload.optJSONObject("meta") ?: JSONObject()
    lastError = null

    val mediaItems = items.map { it.toMediaItem(MusicKinds.MAIN) }
    val startIndex = payload.optInt("startIndex", 0).coerceIn(0, mediaItems.size - 1)
    val playWhenReady = payload.optBoolean("playWhenReady", true)
    cancelTransitionCleanup()

    suppressPlayerCallbacks = true
    internalTimelineMutation = true
    try {
      player.playWhenReady = false
      player.stop()
      player.clearMediaItems()
      player.setMediaItems(mediaItems, startIndex, 0L)
      player.seekTo(startIndex, 0L)
      applyRepeatMode()
      if (playWhenReady) {
        player.prepare()
        player.play()
      } else {
        player.pause()
      }
    } finally {
      internalTimelineMutation = false
      suppressPlayerCallbacks = false
    }
    return true
  }

  private fun handleSetQueuePagination(payload: JSONObject): Boolean {
    val requestedPlaylistId =
      if (payload.has("playlistId") && !payload.isNull("playlistId")) {
        payload.optString("playlistId", "").trim()
      } else {
        ""
      }
    val currentPlaylistId =
      if (meta.has("playlistId") && !meta.isNull("playlistId")) meta.optString("playlistId", "").trim() else ""
    if (requestedPlaylistId.isNotBlank() && requestedPlaylistId != currentPlaylistId) return false
    queueHasMore = payload.optBoolean("hasMore", false)
    pagination = if (payload.has("pagination") && !payload.isNull("pagination")) {
      payload.optJSONObject("pagination")
    } else {
      null
    }
    if (!queueHasMore) {
      cancelBoundaryContinuation()
    } else if (
      (boundaryState == "idle" || boundaryState == "failed") &&
      player.playWhenReady &&
      player.playbackState == Player.STATE_ENDED
    ) {
      beginBoundaryContinuation(true)
    }
    applyRepeatMode()
    return true
  }

  private fun handleReportQueueContinuation(payload: JSONObject): Boolean {
    val requestId = payload.optLong("requestId", -1L)
    if (requestId <= 0L || requestId != boundaryRequestId || boundaryState != "fetching") {
      return false
    }
    if (payload.optBoolean("success", false)) {
      cancelBoundaryRetry()
      if (payload.has("queueHasMore")) {
        queueHasMore = payload.optBoolean("queueHasMore", queueHasMore)
      }
      if (payload.has("queuePagination")) {
        pagination = if (payload.isNull("queuePagination")) {
          null
        } else {
          payload.optJSONObject("queuePagination")
        }
      }
      boundaryState = "idle"
      boundaryAttempt = 0
      boundaryError = null
      applyRepeatMode()
      resumeAfterBoundaryAppend()
      return true
    }

    val error = payload.optString("error", "").takeIf { it.isNotBlank() }
    boundaryError = error
    if (boundaryAttempt < MAX_BOUNDARY_ATTEMPTS) {
      cancelBoundaryRetry()
      boundaryState = "retrying"
      val delay = BOUNDARY_RETRY_DELAYS_MS.getOrNull(boundaryAttempt - 1)
        ?: BOUNDARY_RETRY_DELAYS_MS.last()
      val runnable = Runnable {
        boundaryRetryRunnable = null
        if (destroyed || boundaryState != "retrying") return@Runnable
        beginBoundaryContinuation(false)
        updateSnapshot()
        schedulePersist()
      }
      boundaryRetryRunnable = runnable
      mainHandler.postDelayed(runnable, delay)
    } else {
      cancelBoundaryRetry()
      boundaryState = "failed"
    }
    return true
  }

  private fun handleAppendQueue(payload: JSONObject): Boolean {
    val items = MusicItem.listFromJson(payload, "items")
    if (items.isEmpty() || player.mediaItemCount == 0) return false
    internalTimelineMutation = true
    try {
      player.addMediaItems(items.map { it.toMediaItem(MusicKinds.MAIN) })
    } finally {
      internalTimelineMutation = false
    }
    return true
  }

  private fun handleRemoveQueue(payload: JSONObject): Boolean {
    val idsArray = payload.optJSONArray("ids") ?: return false
    val ids = HashSet<String>()
    for (i in 0 until idsArray.length()) {
      val id = idsArray.optString(i, "")
      if (id.isNotBlank()) ids.add(id)
    }
    if (ids.isEmpty() || player.mediaItemCount == 0) return false

    val timelineItems = snapshotTimelineEntries()
    if (timelineItems.none { ids.contains(it.item.id) }) return false

    val currentIdx = player.currentMediaItemIndex
    val hasCurrent = currentIdx in timelineItems.indices
    val currentRemoved = hasCurrent && ids.contains(timelineItems[currentIdx].item.id)
    val mainBefore = timelineItems.take(if (currentIdx >= 0) currentIdx else 0).count { it.kind == MusicKinds.MAIN }
    val currentKind = if (hasCurrent) timelineItems[currentIdx].kind else MusicKinds.MAIN
    val currentMainIndex = when {
      !hasCurrent -> -1
      currentKind == MusicKinds.MAIN -> mainBefore
      else -> mainBefore - 1
    }
    val wasPlaying = player.playWhenReady && player.playbackState != Player.STATE_ENDED
    if (currentRemoved) cancelBoundaryContinuation()

    val removedIndices = ArrayList<Int>()
    for (i in timelineItems.indices) {
      if (ids.contains(timelineItems[i].item.id)) removedIndices.add(i)
    }
    val removedSet = removedIndices.toHashSet()

    var targetOrdinal = -1
    if (currentRemoved && currentKind == MusicKinds.MAIN) {
      val remainingMain = timelineItems.filterIndexed { index, entry ->
        entry.kind == MusicKinds.MAIN && !removedSet.contains(index)
      }
      if (remainingMain.isNotEmpty()) {
        targetOrdinal = currentMainIndex.coerceIn(0, remainingMain.size - 1)
      }
    }

    internalTimelineMutation = true
    try {
      removeIndicesDescending(removedIndices)
      if (currentRemoved && targetOrdinal >= 0) {
        val targetTimelineIndex = findMainTimelineIndex(targetOrdinal)
        if (targetTimelineIndex >= 0) {
          if (player.playbackState == Player.STATE_IDLE) player.prepare()
          player.seekTo(targetTimelineIndex, 0L)
          if (wasPlaying) player.play() else player.pause()
        }
      }
      if (player.mediaItemCount == 0) {
        clearPlaybackState()
      }
    } finally {
      internalTimelineMutation = false
    }
    if (currentRemoved && player.mediaItemCount > 0) {
      transitionCleanupPending = true
      mainHandler.post(cleanupRunnable)
    }
    return true
  }

  private fun handleReplaceItem(payload: JSONObject): Boolean {
    val item = MusicItem.fromJson(payload.optJSONObject("item")) ?: return false
    val id = payload.optString("id", item.id).ifBlank { item.id }
    val entries = snapshotTimelineEntries()
    val indices = entries.indices.filter { entries[it].item.id == id }
    if (indices.isEmpty()) return false
    internalTimelineMutation = true
    try {
      for (index in indices) {
        val kind = entries[index].kind
        player.replaceMediaItem(index, item.toMediaItem(kind))
      }
    } finally {
      internalTimelineMutation = false
    }
    return true
  }

  private fun handlePlayIndex(payload: JSONObject): Boolean {
    val mainIndex = payload.optInt("index", -1)
    val items = snapshotTimelineEntries()
    val mainCount = items.count { it.kind == MusicKinds.MAIN }
    if (mainIndex < 0 || mainIndex >= mainCount) return false

    val currentIdx = player.currentMediaItemIndex
    val pendingPlayNext = ArrayList<MediaItem>()
    for (i in items.indices) {
      val entry = items[i]
      if (i > currentIdx && entry.kind == MusicKinds.PLAY_NEXT) {
        pendingPlayNext.add(player.getMediaItemAt(i))
      }
    }

    val removalIndices = items.indices.filter { items[it].kind != MusicKinds.MAIN }
    cancelBoundaryContinuation()
    cancelTransitionCleanup()
    suppressPlayerCallbacks = true
    internalTimelineMutation = true
    var played = false
    try {
      player.playWhenReady = false
      player.stop()
      removeIndicesDescending(removalIndices)
      val targetTimelineIndex = findMainTimelineIndex(mainIndex)
      if (targetTimelineIndex >= 0) {
        player.seekTo(targetTimelineIndex, 0L)
        if (pendingPlayNext.isNotEmpty()) {
          player.addMediaItems(targetTimelineIndex + 1, pendingPlayNext)
        }
        lastError = null
        applyRepeatMode()
        player.prepare()
        player.seekTo(targetTimelineIndex, 0L)
        player.play()
        played = true
      }
    } finally {
      internalTimelineMutation = false
      suppressPlayerCallbacks = false
    }
    return played
  }

  private fun handleAddPlayNext(payload: JSONObject): Boolean {
    val item = MusicItem.fromJson(payload.optJSONObject("track")) ?: return false
    val currentIdx = player.currentMediaItemIndex
    val timelineItems = snapshotTimelineEntries()

    for (i in timelineItems.indices) {
      if (i > currentIdx && timelineItems[i].kind == MusicKinds.PLAY_NEXT && timelineItems[i].item.id == item.id) {
        return false
      }
    }

    val hasSession = player.mediaItemCount > 0 && player.playbackState != Player.STATE_ENDED
    if (!hasSession) {
      cancelBoundaryContinuation()
      internalTimelineMutation = true
      try {
        if (player.mediaItemCount == 0) {
          player.playWhenReady = false
          player.stop()
          player.clearMediaItems()
          player.setMediaItems(listOf(item.toMediaItem(MusicKinds.PLAY_NEXT)), 0, 0L)
          player.seekTo(0, 0L)
          applyRepeatMode()
          player.prepare()
          player.play()
        } else {
          val insertAt = if (currentIdx >= 0) currentIdx + 1 else player.mediaItemCount
          addMediaItemAt(insertAt, item.toMediaItem(MusicKinds.PLAY_NEXT))
          player.seekTo(insertAt, 0L)
          player.prepare()
          player.play()
          transitionCleanupPending = true
          mainHandler.removeCallbacks(cleanupRunnable)
          mainHandler.post(cleanupRunnable)
        }
      } finally {
        internalTimelineMutation = false
      }
      return true
    }

    val insertAt = insertionIndexForPlayNext(currentIdx, timelineItems)
    addMediaItemAt(insertAt, item.toMediaItem(MusicKinds.PLAY_NEXT))
    return true
  }

  private fun handleRemovePlayNext(payload: JSONObject): Boolean {
    val id = payload.optString("id", "")
    if (id.isBlank()) return false
    val currentIdx = player.currentMediaItemIndex
    val items = snapshotTimelineEntries()
    val remove = items.indices.filter {
      it > currentIdx && items[it].kind == MusicKinds.PLAY_NEXT && items[it].item.id == id
    }
    if (remove.isEmpty()) return false
    removeIndicesDescending(remove)
    return true
  }

  private fun handleClearPlayNext(): Boolean {
    val currentIdx = player.currentMediaItemIndex
    val items = snapshotTimelineEntries()
    val remove = items.indices.filter {
      it > currentIdx && items[it].kind == MusicKinds.PLAY_NEXT
    }
    if (remove.isEmpty()) return false
    removeIndicesDescending(remove)
    return true
  }

  private fun handleSetSmartNext(payload: JSONObject): Boolean {
    if (!smartQueueEnabled) return false
    val currentIdx = player.currentMediaItemIndex
    if (currentIdx < 0 || currentIdx >= player.mediaItemCount) return false
    val timelineItems = snapshotTimelineEntries()
    val currentItem = timelineItems.getOrNull(currentIdx)?.item
    val forTrackId = payload.optString("forTrackId", "")
    if (forTrackId.isNotBlank() && currentItem?.id != forTrackId) return false
    cancelTransitionCleanup()
    val futureSmart = timelineItems.indices.filter {
      it > currentIdx && timelineItems[it].kind == MusicKinds.SMART
    }
    if (futureSmart.isNotEmpty()) removeIndicesDescending(futureSmart)

    val item = MusicItem.fromJson(payload.optJSONObject("track"))
    if (item == null) return true
    if (currentItem != null && currentItem.id == item.id) return true

    val freshItems = snapshotTimelineEntries()
    val freshCurrentIdx = player.currentMediaItemIndex
    if (freshCurrentIdx < 0 || freshCurrentIdx >= player.mediaItemCount) return false
    var insertAt = freshCurrentIdx + 1
    while (insertAt < freshItems.size && freshItems[insertAt].kind == MusicKinds.PLAY_NEXT) {
      insertAt++
    }
    addMediaItemAt(insertAt, item.toMediaItem(MusicKinds.SMART))
    return true
  }

  private fun handleSetSmartQueueEnabled(payload: JSONObject): Boolean {
    val enabled = payload.optBoolean("enabled", false)
    smartQueueEnabled = enabled
    if (!enabled) {
      val currentIdx = player.currentMediaItemIndex
      val items = snapshotTimelineEntries()
      val remove = items.indices.filter {
        items[it].kind == MusicKinds.SMART && it != currentIdx
      }
      if (remove.isNotEmpty()) {
        internalTimelineMutation = true
        try {
          removeIndicesDescending(remove)
        } finally {
          internalTimelineMutation = false
        }
      }
    }
    applyRepeatMode()
    return true
  }

  private fun handleSetRepeatMode(payload: JSONObject): Boolean {
    repeatMode = normalizeRepeatMode(payload.optString("mode", repeatMode))
    applyRepeatMode()
    return true
  }

  private fun handleSetQueueLoopAllowed(payload: JSONObject): Boolean {
    queueRepeatAllowed = payload.optBoolean("allowed", true)
    applyRepeatMode()
    return true
  }

  private fun handleSeekTo(payload: JSONObject): Boolean {
    if (player.mediaItemCount == 0 || player.currentMediaItem == null) return false
    var target = payload.optLong("positionMs", 0L).coerceAtLeast(0L)
    val duration = player.duration
    if (duration != C.TIME_UNSET && duration > 0L && target > duration) target = duration
    player.seekTo(target)
    return true
  }

  private fun handleSetPlaybackRate(payload: JSONObject): Boolean {
    val rate = payload.optDouble("rate", 1.0)
    if (!rate.isFinite() || rate <= 0.0) return false
    val clamped = rate.coerceIn(0.25, 4.0).toFloat()
    player.setPlaybackSpeed(clamped)
    return true
  }

  private fun handleSetSleepTimer(payload: JSONObject): Boolean {
    mainHandler.removeCallbacks(timerRunnable)
    val end = if (payload.isNull("endMs")) null else payload.optLong("endMs", 0L).takeIf { it > 0L }
    val now = System.currentTimeMillis()
    if (end == null || end <= now) {
      timerEndMs = null
      return true
    }
    timerEndMs = end
    mainHandler.postDelayed(timerRunnable, end - now)
    return true
  }

  private fun scheduleTimerIfNeeded() {
    mainHandler.removeCallbacks(timerRunnable)
    val end = timerEndMs ?: return
    val delay = end - System.currentTimeMillis()
    if (delay <= 0L) {
      timerEndMs = null
      meta = JSONObject()
      cancelBoundaryContinuation()
      pagination = null
      queueHasMore = false
      MusicSessionStore.clear(this)
      suppressPlayerCallbacks = true
      try {
        player.stop()
        player.clearMediaItems()
      } finally {
        suppressPlayerCallbacks = false
      }
      return
    }
    mainHandler.postDelayed(timerRunnable, delay)
  }

  private fun applyRepeatMode() {
    val target = when {
      repeatMode == "one" -> Player.REPEAT_MODE_ONE
      repeatMode == "queue" && queueRepeatAllowed && !smartQueueEnabled && !queueHasMore -> Player.REPEAT_MODE_ALL
      else -> Player.REPEAT_MODE_OFF
    }
    if (player.repeatMode != target) player.repeatMode = target
  }

  private fun cancelBoundaryRetry() {
    boundaryRetryRunnable?.let { mainHandler.removeCallbacks(it) }
    boundaryRetryRunnable = null
  }

  private fun beginBoundaryContinuation(fresh: Boolean) {
    if (destroyed) return
    if (!queueHasMore) {
      cancelBoundaryContinuation()
      return
    }
    cancelBoundaryRetry()
    boundaryAttempt = if (fresh) 1 else boundaryAttempt + 1
    boundaryRequestId += 1L
    boundaryState = "fetching"
    boundaryError = null
  }

  private fun cancelBoundaryContinuation() {
    cancelBoundaryRetry()
    if (boundaryState != "idle" || boundaryAttempt != 0 || boundaryError != null) {
      boundaryRequestId += 1L
    }
    boundaryState = "idle"
    boundaryAttempt = 0
    boundaryError = null
  }

  private fun ensureBoundaryContinuation() {
    if (destroyed || !queueHasMore) return
    if (player.mediaItemCount == 0 || player.currentMediaItem == null) return
    if (boundaryState == "fetching" || boundaryState == "retrying") return
    val currentIdx = player.currentMediaItemIndex
    if (currentIdx < 0 || currentIdx + 1 < player.mediaItemCount) return
    beginBoundaryContinuation(true)
  }

  private fun resumeAfterBoundaryAppend() {
    if (player.mediaItemCount == 0 || player.currentMediaItem == null) return
    val currentIdx = player.currentMediaItemIndex
    if (currentIdx < 0 || currentIdx + 1 >= player.mediaItemCount) return
    if (player.playbackState == Player.STATE_IDLE) player.prepare()
    player.seekTo(currentIdx + 1, 0L)
    if (player.playWhenReady) player.play() else player.pause()
  }

  private fun performPlay() {
    if (player.mediaItemCount == 0 || player.currentMediaItem == null) return
    val currentIdx = player.currentMediaItemIndex
    if (
      player.playbackState == Player.STATE_ENDED &&
      queueHasMore &&
      currentIdx >= player.mediaItemCount - 1
    ) {
      if (boundaryState == "idle" || boundaryState == "failed") {
        beginBoundaryContinuation(true)
      }
      player.playWhenReady = true
      return
    }
    if (player.playbackState == Player.STATE_ENDED) {
      player.seekTo(currentIdx, 0L)
    }
    if (player.playbackState == Player.STATE_IDLE) player.prepare()
    player.play()
  }

  private fun performNext() {
    if (player.mediaItemCount == 0 || player.currentMediaItem == null) return
    val currentIdx = player.currentMediaItemIndex
    if (repeatMode == "one") {
      cancelBoundaryContinuation()
      if (player.playbackState == Player.STATE_IDLE) player.prepare()
      player.seekTo(currentIdx, 0L)
      if (player.playWhenReady) player.play()
      return
    }
    val nextIndex = currentIdx + 1
    if (nextIndex in 0 until player.mediaItemCount) {
      cancelBoundaryContinuation()
      if (player.playbackState == Player.STATE_IDLE) player.prepare()
      player.seekTo(nextIndex, 0L)
      if (player.playWhenReady) player.play()
      return
    }
    if (queueHasMore) {
      ensureBoundaryContinuation()
      return
    }
    cancelBoundaryContinuation()
    if (player.repeatMode == Player.REPEAT_MODE_ALL && player.mediaItemCount > 0) {
      if (player.playbackState == Player.STATE_IDLE) player.prepare()
      player.seekTo(0, 0L)
      if (player.playWhenReady) player.play()
    }
  }

  private fun performPrevious() {
    if (player.mediaItemCount == 0 || player.currentMediaItem == null) return
    val currentIdx = player.currentMediaItemIndex
    if (repeatMode == "one") {
      cancelBoundaryContinuation()
      if (player.playbackState == Player.STATE_IDLE) player.prepare()
      player.seekTo(currentIdx, 0L)
      if (player.playWhenReady) player.play()
      return
    }
    if (currentIdx > 0) {
      cancelBoundaryContinuation()
      if (player.playbackState == Player.STATE_IDLE) player.prepare()
      player.seekTo(currentIdx - 1, 0L)
      if (player.playWhenReady) player.play()
      return
    }
    if (player.repeatMode == Player.REPEAT_MODE_ALL && player.mediaItemCount > 0) {
      cancelBoundaryContinuation()
      if (player.playbackState == Player.STATE_IDLE) player.prepare()
      player.seekTo(player.mediaItemCount - 1, 0L)
      if (player.playWhenReady) player.play()
      return
    }
    cancelBoundaryContinuation()
    if (player.playbackState == Player.STATE_IDLE) player.prepare()
    player.seekTo(currentIdx, 0L)
    if (player.playWhenReady) player.play()
  }

  private fun cleanupAfterTransition() {
    if (player.mediaItemCount == 0) return
    val currentIdx = player.currentMediaItemIndex
    if (currentIdx !in 0 until player.mediaItemCount) return
    val items = snapshotTimelineEntries()
    val currentKind = items.getOrNull(currentIdx)?.kind ?: MusicKinds.MAIN
    val remove = ArrayList<Int>()
    val smartBefore = ArrayList<Int>()

    for (i in 0 until currentIdx) {
      val kind = items[i].kind
      if (kind == MusicKinds.MAIN) continue
      if (currentKind == MusicKinds.MAIN) {
        remove.add(i)
      } else if (kind == MusicKinds.PLAY_NEXT) {
        remove.add(i)
      } else if (kind == MusicKinds.SMART) {
        smartBefore.add(i)
      }
    }
    if (currentKind != MusicKinds.MAIN) {
      val excess = smartBefore.size - MAX_SMART_HISTORY
      for (i in 0 until excess) remove.add(smartBefore[i])
    }
    for (i in currentIdx + 1 until items.size) {
      if (items[i].kind == MusicKinds.SMART) remove.add(i)
    }
    if (remove.isEmpty()) return

    internalTimelineMutation = true
    try {
      removeIndicesDescending(remove)
    } finally {
      internalTimelineMutation = false
    }
    updateSnapshot()
    schedulePersist()
  }

  private fun cancelTransitionCleanup() {
    transitionCleanupPending = false
    mainHandler.removeCallbacks(cleanupRunnable)
  }

  private fun clearPlaybackState() {
    cancelTransitionCleanup()
    cancelBoundaryContinuation()
    mainHandler.removeCallbacks(timerRunnable)
    timerEndMs = null
    pagination = null
    queueHasMore = false
    suppressPlayerCallbacks = true
    internalTimelineMutation = true
    try {
      player.playWhenReady = false
      player.stop()
      player.clearMediaItems()
      player.setPlaybackSpeed(1.0f)
    } finally {
      internalTimelineMutation = false
      suppressPlayerCallbacks = false
    }
    lastError = null
    meta = JSONObject()
    MusicSessionStore.clear(this)
  }

  private fun snapshotTimelineEntries(): List<PersistedTimelineEntry> {
    val count = player.mediaItemCount
    val out = ArrayList<PersistedTimelineEntry>(count)
    for (i in 0 until count) {
      val mediaItem = player.getMediaItemAt(i)
      out.add(PersistedTimelineEntry(normalizeTimelineKind(mediaItem.musicKind()), timelineItemOrFallback(mediaItem)))
    }
    return out
  }

  private fun timelineItemOrFallback(mediaItem: MediaItem): MusicItem {
    mediaItem.musicItem()?.let { return it }
    return MusicItem(
      id = mediaItem.mediaId,
      uri = "",
      title = mediaItem.mediaMetadata.title?.toString() ?: "",
      artist = mediaItem.mediaMetadata.artist?.toString() ?: "",
      album = mediaItem.mediaMetadata.albumTitle?.toString() ?: "",
      artwork = mediaItem.mediaMetadata.artworkUri?.toString() ?: "",
      durationMs = 0L,
      isLocal = false,
      mimeType = null
    )
  }

  private fun findMainTimelineIndex(mainIndex: Int): Int {
    if (mainIndex < 0) return -1
    var seen = 0
    for (i in 0 until player.mediaItemCount) {
      val mediaItem = player.getMediaItemAt(i)
      if (mediaItem.musicKind() == MusicKinds.MAIN) {
        if (seen == mainIndex) return i
        seen++
      }
    }
    return -1
  }

  private fun insertionIndexForPlayNext(currentIdx: Int, items: List<PersistedTimelineEntry>): Int {
    var insertAt = if (currentIdx >= 0) currentIdx + 1 else items.size
    while (insertAt < items.size && items[insertAt].kind == MusicKinds.PLAY_NEXT) insertAt++
    return insertAt
  }

  private fun addMediaItemAt(index: Int, mediaItem: MediaItem) {
    player.addMediaItems(index, listOf(mediaItem))
  }

  private fun removeIndicesDescending(indices: Collection<Int>) {
    if (indices.isEmpty()) return
    val sorted = indices.distinct().sortedDescending()
    for (index in sorted) {
      if (index in 0 until player.mediaItemCount) {
        player.removeMediaItems(index, index + 1)
      }
    }
  }

  private fun normalizeRepeatMode(mode: String?): String = when (mode) {
    "one", "single" -> "one"
    "off", "none" -> "off"
    else -> "queue"
  }

  private fun normalizeTimelineKind(kind: String?): String = when (kind) {
    MusicKinds.PLAY_NEXT -> MusicKinds.PLAY_NEXT
    MusicKinds.SMART -> MusicKinds.SMART
    else -> MusicKinds.MAIN
  }

  private fun schedulePersist() {
    if (destroyed) return
    mainHandler.removeCallbacks(persistRunnable)
    mainHandler.postDelayed(persistRunnable, PERSIST_DEBOUNCE_MS)
  }

  private fun persistPosition() {
    try {
      val count = player.mediaItemCount
      val index = player.currentMediaItemIndex
      if (count <= 0 || index !in 0 until count) return
      val item = timelineItemOrFallback(player.getMediaItemAt(index))
      MusicSessionStore.savePosition(this, index, item.id, player.currentPosition.coerceAtLeast(0L))
    } catch (_: Exception) {
    }
  }

  private fun persistNow() {
    if (player.mediaItemCount == 0) return
    try {
      val timeline = JSONArray()
      var count = 0
      for (i in 0 until player.mediaItemCount) {
        val mediaItem = player.getMediaItemAt(i)
        val item = timelineItemOrFallback(mediaItem)
        val entry = JSONObject()
        entry.put("kind", normalizeTimelineKind(mediaItem.musicKind()))
        entry.put("item", item.toJson())
        timeline.put(entry)
        count++
      }
      if (count == 0) return
      val currentIndex = player.currentMediaItemIndex.coerceIn(0, count - 1)
      val root = JSONObject()
      root.put("version", 1)
      root.put("savedAtMs", System.currentTimeMillis())
      root.put("timeline", timeline)
      root.put("currentIndex", currentIndex)
      root.put("positionMs", player.currentPosition.coerceAtLeast(0L))
      root.put("repeatMode", repeatMode)
      root.put("queueRepeatAllowed", queueRepeatAllowed)
      root.put("smartQueueEnabled", smartQueueEnabled)
      root.put("timerEndMs", timerEndMs?.let { it } ?: JSONObject.NULL)
      root.put("meta", meta)
      root.put("queueHasMore", queueHasMore)
      root.put("queuePagination", pagination ?: JSONObject.NULL)
      MusicSessionStore.scheduleSave(this, root.toString())
    } catch (_: Exception) {
    }
  }

  private data class SnapshotCollections(
    val queue: List<MusicItem>,
    val playNextQueue: List<MusicItem>,
    val smartHistory: List<MusicItem>,
    val smartNextTrack: MusicItem?,
    val currentTrack: MusicItem?,
    val currentKind: String?,
    val currentTrackIndex: Int,
    val timelineFingerprint: String
  )

  private fun collectSnapshotCollections(): SnapshotCollections {
    val count = player.mediaItemCount
    val currentIdx = player.currentMediaItemIndex
    val mainQueue = ArrayList<MusicItem>()
    val futurePlayNext = ArrayList<MusicItem>()
    val smartHistory = ArrayList<MusicItem>()
    var smartNext: MusicItem? = null
    var currentTrack: MusicItem? = null
    var currentKind: String? = null
    var currentTrackIndex = -1
    var mainCount = 0
    var hash = 1469598103934665603L

    fun mix(value: String) {
      for (ch in value) {
        hash = hash xor ch.code.toLong()
        hash *= 1099511628211L
      }
      hash = hash xor 0x1FL
      hash *= 1099511628211L
    }

    for (i in 0 until count) {
      val mediaItem = player.getMediaItemAt(i)
      val item = timelineItemOrFallback(mediaItem)
      val kind = normalizeTimelineKind(mediaItem.musicKind())
      mix(kind)
      mix(item.id)
      mix(item.uri)
      if (kind == MusicKinds.MAIN) {
        if (i == currentIdx) {
          currentTrack = item
          currentKind = kind
          currentTrackIndex = mainCount
        }
        if (i < currentIdx) smartHistory.clear()
        mainQueue.add(item)
        mainCount++
      } else {
        if (i == currentIdx) {
          currentTrack = item
          currentKind = kind
          currentTrackIndex = mainCount - 1
        }
        if (i > currentIdx) {
          if (kind == MusicKinds.PLAY_NEXT) {
            futurePlayNext.add(item)
          } else if (kind == MusicKinds.SMART && smartNext == null) {
            smartNext = item
          }
        } else if (i < currentIdx && kind == MusicKinds.SMART) {
          smartHistory.add(item)
        }
      }
    }
    return SnapshotCollections(
      queue = mainQueue,
      playNextQueue = futurePlayNext,
      smartHistory = smartHistory,
      smartNextTrack = smartNext,
      currentTrack = currentTrack,
      currentKind = currentKind,
      currentTrackIndex = currentTrackIndex,
      timelineFingerprint = java.lang.Long.toHexString(hash)
    )
  }

  private fun buildTimelinePart(payload: JSONObject): JSONObject {
    val requestedKind = payload.optString("kind", "queue")
    val kind = when (requestedKind) {
      "playNextQueue", "playNext" -> "playNextQueue"
      "smartHistory", "smart" -> "smartHistory"
      else -> "queue"
    }
    val targetKind = when (kind) {
      "playNextQueue" -> MusicKinds.PLAY_NEXT
      "smartHistory" -> MusicKinds.SMART
      else -> MusicKinds.MAIN
    }
    val offset =
      if (payload.has("offset") && !payload.isNull("offset")) {
        payload.optLong("offset", 0L).coerceAtLeast(0L)
      } else {
        0L
      }
    val limit =
      if (payload.has("limit") && !payload.isNull("limit")) {
        payload.optInt("limit", 100).coerceIn(1, 200)
      } else {
        100
      }
    val items = ArrayList<MusicItem>(minOf(limit, player.mediaItemCount))
    var total = 0
    for (i in 0 until player.mediaItemCount) {
      val mediaItem = player.getMediaItemAt(i)
      if (normalizeTimelineKind(mediaItem.musicKind()) != targetKind) continue
      if (total.toLong() >= offset && items.size < limit) {
        items.add(timelineItemOrFallback(mediaItem))
      }
      total += 1
    }
    return JSONObject().apply {
      put("kind", kind)
      put("offset", offset)
      put("total", total)
      put("items", MusicItem.toJsonArray(items))
    }
  }

  private fun updateSnapshot(): String {
    revision += 1
    val collections = collectSnapshotCollections()
    val snapshot = buildSnapshotJson(collections)
    val json = snapshot.toString()
    mediaSession?.sessionExtras = Bundle().apply {
      putString(MusicExtras.SNAPSHOT, json)
    }
    broadcastWidgetUpdate(snapshot)
    return json
  }

  private fun broadcastWidgetUpdate(snapshot: JSONObject) {
    try {
      sendWidgetBroadcast(
        WIDGET_STATE_ACTION,
        WIDGET_STATE_EXTRA,
        buildWidgetStateJson(snapshot)
      )
    } catch (_: Exception) {
    }
  }

  private fun broadcastWidgetClear() {
    try {
      val empty = JSONObject().apply {
        put("hasTrack", false)
        put("trackId", "")
        put("title", "")
        put("artist", "")
        put("artwork", "")
        put("isPlaying", false)
        put("durationMs", 0L)
        put("positionMs", 0L)
        put("updatedAtMs", 0L)
        put("queueBoundaryState", "idle")
        put("queueBoundaryAttempt", 0)
        put("queueBoundaryMaxAttempts", MAX_BOUNDARY_ATTEMPTS)
        put("timerEndMs", 0L)
      }
      sendWidgetBroadcast(WIDGET_STATE_ACTION, WIDGET_STATE_EXTRA, empty.toString())
    } catch (_: Exception) {
    }
  }

  private fun sendWidgetBroadcast(action: String, extraKey: String, payload: String) {
    val intent = Intent(action).apply {
      setClassName(packageName, WIDGET_RECEIVER_CLASS)
      putExtra(extraKey, payload)
    }
    sendBroadcast(intent)
  }

  private fun buildWidgetStateJson(snapshot: JSONObject): String {
    val out = JSONObject()
    val item = snapshot.optJSONObject("currentTrack")
    if (item != null) {
      out.put("hasTrack", true)
      out.put("trackId", item.optString("id", ""))
      out.put("title", item.optString("title", ""))
      out.put("artist", firstWidgetArtist(item.optString("artist", "")))
      out.put("artwork", item.optString("artwork", ""))
      out.put("isPlaying", snapshot.optBoolean("isPlaying", false))
      out.put("durationMs", snapshot.optLong("durationMs", 0L))
      out.put("positionMs", snapshot.optLong("positionMs", 0L).coerceAtLeast(0L))
      out.put("updatedAtMs", snapshot.optLong("updatedAtMs", System.currentTimeMillis()))
    } else {
      out.put("hasTrack", false)
      out.put("trackId", "")
      out.put("title", "")
      out.put("artist", "")
      out.put("artwork", "")
      out.put("isPlaying", false)
      out.put("durationMs", 0L)
      out.put("positionMs", 0L)
      out.put("updatedAtMs", 0L)
    }
    out.put("timerEndMs", snapshot.optLong("timerEndMs", 0L))
    out.put("queueBoundaryState", snapshot.optString("queueBoundaryState", "idle"))
    out.put("queueBoundaryAttempt", snapshot.optInt("queueBoundaryAttempt", 0))
    out.put("queueBoundaryMaxAttempts", snapshot.optInt("queueBoundaryMaxAttempts", MAX_BOUNDARY_ATTEMPTS))
    return out.toString()
  }

  private fun firstWidgetArtist(value: String): String {
    val raw = value.trim()
    if (raw.isEmpty()) return ""
    val first = raw.substringBefore(",").trim()
    return first.ifEmpty { raw }
  }

  private fun buildSnapshotJson(collections: SnapshotCollections): JSONObject {
    val now = System.currentTimeMillis()
    val count = player.mediaItemCount
    val currentIdx = player.currentMediaItemIndex
    val currentTrack = collections.currentTrack
    val currentKind = collections.currentKind
    val currentTrackIndex = collections.currentTrackIndex

    val hasCurrent = currentTrack != null && currentIdx in 0 until count
    val playbackState = player.playbackState
    val isEnded = playbackState == Player.STATE_ENDED
    val isBuffering = playbackState == Player.STATE_BUFFERING
    val isSuppressed = player.playbackSuppressionReason != Player.PLAYBACK_SUPPRESSION_REASON_NONE
    val isPlaying = hasCurrent && player.playWhenReady &&
      (playbackState == Player.STATE_READY || playbackState == Player.STATE_BUFFERING) &&
      !isSuppressed
    val positionMs = if (hasCurrent) player.currentPosition.coerceAtLeast(0L) else 0L
    val rawDuration = try {
      player.duration
    } catch (_: Exception) {
      C.TIME_UNSET
    }
    val durationMs = when {
      rawDuration != C.TIME_UNSET && rawDuration > 0L -> rawDuration
      else -> currentTrack?.durationMs ?: 0L
    }
    val bufferedRaw = try {
      player.bufferedPosition
    } catch (_: Exception) {
      positionMs
    }
    val bufferedPositionMs = if (bufferedRaw == C.TIME_UNSET) positionMs else bufferedRaw.coerceAtLeast(0L)

    val root = JSONObject()
    root.put("revision", revision)
    root.put("updatedAtMs", now)
    root.put("connected", true)
    root.put("queueCount", collections.queue.size)
    root.put("playNextCount", collections.playNextQueue.size)
    root.put("smartHistoryCount", collections.smartHistory.size)
    root.put("timelineFingerprint", collections.timelineFingerprint)
    root.put("smartNextTrack", collections.smartNextTrack?.toJson() ?: JSONObject.NULL)
    root.put("currentTrack", currentTrack?.toJson() ?: JSONObject.NULL)
    root.put("currentTrackId", currentTrack?.id ?: JSONObject.NULL)
    root.put("currentTrackIndex", currentTrackIndex)
    root.put("currentOverrideKind", currentKind?.takeIf { it != MusicKinds.MAIN } ?: JSONObject.NULL)
    root.put("isPlayingFromPlayNext", currentKind != null && currentKind != MusicKinds.MAIN)
    root.put("isPlaying", isPlaying)
    root.put("playWhenReady", player.playWhenReady)
    root.put("isBuffering", isBuffering)
    root.put("isLoaded", count > 0 && playbackState != Player.STATE_IDLE)
    root.put("isStopped", count == 0 || !hasCurrent)
    root.put("hasEnded", isEnded)
    root.put("playbackState", when (playbackState) {
      Player.STATE_IDLE -> "idle"
      Player.STATE_BUFFERING -> "buffering"
      Player.STATE_READY -> "ready"
      Player.STATE_ENDED -> "ended"
      else -> "unknown"
    })
    root.put("timelineIndex", currentIdx)
    root.put("timelineCount", count)
    root.put("positionMs", positionMs)
    root.put("durationMs", durationMs)
    root.put("bufferedPositionMs", bufferedPositionMs)
    root.put("playbackRate", player.playbackParameters.speed.toDouble())
    root.put("repeatMode", repeatMode)
    root.put("queueRepeatAllowed", queueRepeatAllowed)
    root.put("loopMode", when (player.repeatMode) {
      Player.REPEAT_MODE_ONE -> "single"
      Player.REPEAT_MODE_ALL -> "all"
      else -> "none"
    })
    root.put("smartQueueEnabled", smartQueueEnabled)
    root.put("timerEndMs", timerEndMs?.let { it } ?: JSONObject.NULL)
    root.put("error", player.playerError?.message ?: lastError ?: JSONObject.NULL)
    val playlistId = if (meta.has("playlistId") && !meta.isNull("playlistId")) meta.get("playlistId") else JSONObject.NULL
    val randomSeed = if (meta.has("randomSeed") && !meta.isNull("randomSeed")) meta.get("randomSeed") else JSONObject.NULL
    root.put("currentPlaylistId", playlistId)
    root.put("isRandomPlaylist", meta.optBoolean("isRandomPlaylist", meta.optBoolean("isRandom", false)))
    root.put("randomSeed", randomSeed)
    root.put("isLocalPlaylist", meta.optBoolean("isLocalPlaylist", meta.optBoolean("isLocal", false)))
    root.put("queueHasMore", queueHasMore)
    root.put("queuePagination", pagination ?: JSONObject.NULL)
    root.put("queueBoundaryState", boundaryState)
    root.put("queueBoundaryRequestId", boundaryRequestId)
    root.put("queueBoundaryAttempt", boundaryAttempt)
    root.put("queueBoundaryMaxAttempts", MAX_BOUNDARY_ATTEMPTS)
    root.put("queueBoundaryError", boundaryError ?: JSONObject.NULL)
    return root
  }

  companion object {
    private const val MAX_SMART_HISTORY = 50
    private const val PERSIST_DEBOUNCE_MS = 200L
    private const val POSITION_PERSIST_INTERVAL_MS = 5000L
    private const val WIDGET_RECEIVER_CLASS = "expo.modules.musicwidget.WidgetSyncReceiver"
    private const val WIDGET_STATE_ACTION = "expo.modules.music.action.WIDGET_STATE"
    private const val WIDGET_STATE_EXTRA = "state"
    private const val MAX_BOUNDARY_ATTEMPTS = 5
    private val BOUNDARY_RETRY_DELAYS_MS = longArrayOf(2000L, 5000L, 15000L, 30000L)
  }
}
