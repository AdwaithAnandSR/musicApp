import { createAudioPlaylist, setAudioModeAsync } from "expo-audio";

/**
 * ONE native AudioPlaylist lives for the whole playback session.
 *
 * Android only lets an app promote its media foreground service while the app
 * is visible (or in response to a user action). Destroying the native player and
 * creating a new one on every "play next" / smart-queue / playlist switch meant
 * setActiveForLockScreen() -> startForegroundService() ran again, often while the
 * app was in the background, and Android refused it ("Service.startForeground()
 * not allowed"). So logical player swaps now re-use the same native playlist and
 * only replace its sources in place; the lock screen is activated once.
 *
 * The reference is kept on globalThis so Fast Refresh (which re-evaluates this
 * module) re-attaches to the existing native player instead of orphaning it.
 */
const SHARED_PLAYLIST_KEY = "__musicSharedPlaylist";
const ACTIVATED_PLAYLISTS_KEY = "__musicActivatedPlaylists";

const getSharedPlaylist = () => globalThis[SHARED_PLAYLIST_KEY] ?? null;
const setSharedPlaylist = (playlist) => {
  globalThis[SHARED_PLAYLIST_KEY] = playlist;
};
const activatedPlaylists = (globalThis[ACTIVATED_PLAYLISTS_KEY] ??=
  new WeakSet());

let isAudioModeConfigured = false;
let lastMetadataTrackKey = null;
let activeAudioSessionId = 0;
// The listener bundle of the logical player that currently owns the native one.
let currentInstance = null;

const safeRemove = (subscription) => {
  try {
    subscription?.remove?.();
  } catch (_) {}
};

const detachInstanceListeners = (instance) => {
  if (!instance) return;
  safeRemove(instance.statusListener);
  safeRemove(instance.trackListener);
  instance.statusListener = null;
  instance.trackListener = null;
};

/** True while `instance` is the logical player that owns the native playlist. */
export const isLiveInstance = (instance) =>
  instance != null && instance === currentInstance;

/** Fully stops and releases the native playlist (and its lock screen service). */
const teardownSharedPlaylist = () => {
  const playlist = getSharedPlaylist();
  detachInstanceListeners(currentInstance);
  currentInstance = null;
  setSharedPlaylist(null);
  lastMetadataTrackKey = null;
  if (!playlist) return;
  try {
    playlist.pause?.();
  } catch (_) {}
  try {
    playlist.clearLockScreenControls?.();
  } catch (_) {}
  try {
    playlist.destroy?.();
  } catch (_) {}
  activatedPlaylists.delete(playlist);
};

/**
 * Stop playback for good (sleep timer, clear queue). Only call from an explicit
 * stop: the next play will have to start the lock screen service again.
 */
export const destroyAllPlaylistPlayers = ({ cancelPending = true } = {}) => {
  if (cancelPending) {
    activeAudioSessionId += 1;
  }
  teardownSharedPlaylist();
};

export const LOCK_SCREEN_OPTIONS = {
  showSeekForward: true,
  showSeekBackward: true,
  showNextTrack: true,
  showPreviousTrack: true,
  isLiveStream: false,
};

/**
 * Configures global background audio mode once, or forces re-application
 * before initializing a new AudioPlaylist instance.
 */
export const ensureBackgroundAudioMode = async (force = false) => {
  if (isAudioModeConfigured && !force) return;
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: "doNotMix",
      interruptionModeAndroid: "doNotMix",
    });
    isAudioModeConfigured = true;
  } catch (err) {
    console.log("Error configuring background audio mode:", err);
  }
};

export const formatLockScreenMetadata = (track) => ({
  title: track?.title,
  artist:
    track?.metadata?.artists?.join(", ") ||
    track?.artist?.split?.(",")?.[0] ||
    track?.artist,
  artworkUrl: track?.cover || track?.artwork,
  albumTitle:
    track?.metadata?.album_or_movie || track?.album || track?.albumTitle,
});

export const getTrackMetadataKey = (index, track) =>
  `${index}:${track?._id || track?.id || ""}`;

/**
 * Activates lock screen controls at most once per AudioPlaylist instance lifecycle.
 */
export const activateLockScreenOnce = (
  player,
  index,
  track,
  isAlreadyActive = false,
) => {
  if (!player || !track || isAlreadyActive || activatedPlaylists.has(player)) {
    return false;
  }

  const key = getTrackMetadataKey(index, track);
  player.setActiveForLockScreen(
    true,
    formatLockScreenMetadata(track),
    LOCK_SCREEN_OPTIONS,
  );
  activatedPlaylists.add(player);
  lastMetadataTrackKey = key;
  return true;
};

/**
 * Makes the lock screen show `track` for this native playlist.
 * First call activates the lock screen (starts the media foreground service);
 * every later call, including after an in-place player swap, only updates the
 * metadata so the service is never started again from the background.
 * Returns true when the lock screen is active afterwards.
 */
export const syncLockScreenForTrack = (player, index, track) => {
  if (!player || !track) return false;
  lastMetadataTrackKey = getTrackMetadataKey(index, track);
  if (activatedPlaylists.has(player)) {
    try {
      player.updateLockScreenMetadata(formatLockScreenMetadata(track));
    } catch (_) {}
    return true;
  }
  player.setActiveForLockScreen(
    true,
    formatLockScreenMetadata(track),
    LOCK_SCREEN_OPTIONS,
  );
  activatedPlaylists.add(player);
  return true;
};

/**
 * Updates lock screen metadata only when the index/track key has changed.
 * Activates lock screen once if not yet active for this AudioPlaylist instance.
 */
export const updateLockScreenMetadataIfChanged = (
  player,
  index,
  track,
  isActiveForLockScreen = false,
) => {
  if (!player || !track) {
    return { skipped: true, activated: false };
  }
  const key = getTrackMetadataKey(index, track);
  if (lastMetadataTrackKey === key) {
    return { skipped: true, activated: false };
  }
  lastMetadataTrackKey = key;

  if (isActiveForLockScreen || activatedPlaylists.has(player)) {
    player.updateLockScreenMetadata(formatLockScreenMetadata(track));
    return { skipped: false, activated: false };
  }

  player.setActiveForLockScreen(
    true,
    formatLockScreenMetadata(track),
    LOCK_SCREEN_OPTIONS,
  );
  activatedPlaylists.add(player);
  return { skipped: false, activated: true };
};

export const clearLockScreen = (player) => {
  lastMetadataTrackKey = null;
  if (!player) return;
  try {
    player.clearLockScreenControls();
  } catch (_) {}
};

export const resetLockScreenTracking = () => {
  lastMetadataTrackKey = null;
};

export const isSameMetadataTrackKey = (index, track) =>
  lastMetadataTrackKey === getTrackMetadataKey(index, track);

const readTrackCount = (playlist) =>
  typeof playlist.trackCount === "number"
    ? playlist.trackCount
    : (playlist.sources?.length ?? 0);

/**
 * Replaces the sources of a live native playlist without ever emptying it, so
 * ExoPlayer keeps a READY item and the foreground service is never demoted:
 *   1. insert the new tracks in front of the old ones
 *   2. skip to the wanted new track (its index is already `initialIndex`)
 *   3. remove the old tracks, which now sit after the new ones
 * Native indices seen while this runs are either >= tracks.length or
 * `initialIndex`, never a plausible wrong queue index.
 */
const replacePlaylistSources = (playlist, tracks, initialIndex) => {
  if (!tracks.length) return;
  const oldCount = readTrackCount(playlist);
  tracks.forEach((t, i) => playlist.insert({ uri: t.url }, i));
  if (oldCount > 0 || initialIndex > 0) {
    playlist.skipTo(Math.max(0, initialIndex));
  }
  for (let i = 0; i < oldCount; i++) {
    playlist.remove(tracks.length);
  }
};

const stripStaleListeners = (playlist) => {
  // Listeners left behind by a previous JS module instance (Fast Refresh).
  for (const eventName of ["playlistStatusUpdate", "trackChanged"]) {
    try {
      playlist.removeAllListeners?.(eventName);
    } catch (_) {}
  }
};

/**
 * Returns the session's native AudioPlaylist loaded with `tracks`, with fresh
 * playlistStatusUpdate and trackChanged listeners attached.
 * - First call (or after a full stop): creates the native playlist.
 * - Later calls: re-uses it and swaps the sources in place (`reused: true`,
 *   and `initialIndex` is already applied).
 */
export const createPlaylistPlayer = async ({
  tracks,
  initialIndex = 0,
  loopMode,
  updateInterval = 500,
  onStatusUpdate,
  onTrackChanged,
  sessionId = null,
}) => {
  const effectiveSessionId =
    sessionId !== null ? sessionId : ++activeAudioSessionId;

  await ensureBackgroundAudioMode(!getSharedPlaylist());
  if (effectiveSessionId !== activeAudioSessionId) {
    return null;
  }

  lastMetadataTrackKey = null;

  let playlist = getSharedPlaylist();
  let reused = false;
  if (playlist) {
    try {
      detachInstanceListeners(currentInstance);
      currentInstance = null;
      stripStaleListeners(playlist);
      replacePlaylistSources(playlist, tracks, initialIndex);
      playlist.loop = loopMode;
      reused = true;
    } catch (err) {
      console.log("Re-using native playlist failed, recreating:", err);
      teardownSharedPlaylist();
      playlist = null;
    }
  }

  if (!playlist) {
    playlist = createAudioPlaylist({
      sources: tracks.map((t) => ({ uri: t.url })),
      loop: loopMode,
      updateInterval,
    });
    setSharedPlaylist(playlist);
  }

  const instance = {
    playlist,
    statusListener: null,
    trackListener: null,
  };
  currentInstance = instance;

  instance.statusListener = playlist.addListener(
    "playlistStatusUpdate",
    (status) => onStatusUpdate?.(status, instance),
  );
  instance.trackListener = playlist.addListener("trackChanged", (event) =>
    onTrackChanged?.(event, instance),
  );

  return {
    playlist,
    statusListener: instance.statusListener,
    trackListener: instance.trackListener,
    instance,
    reused,
  };
};

/**
 * Detaches the JS listeners of the current logical player but KEEPS the native
 * playlist (and the lock screen service) alive. Use this before starting
 * another track list: play-next, smart queue, switching playlist.
 */
export const detachPlaylistPlayer = ({
  playbackListener,
  trackChangedListener,
} = {}) => {
  lastMetadataTrackKey = null;
  safeRemove(playbackListener);
  safeRemove(trackChangedListener);
  detachInstanceListeners(currentInstance);
  currentInstance = null;
};

/**
 * Full stop: removes listeners, clears lock screen controls and destroys the
 * native playlist. Only for an explicit stop, never for track changes.
 */
export const destroyPlaylistPlayer = ({
  playbackListener,
  trackChangedListener,
} = {}) => {
  safeRemove(playbackListener);
  safeRemove(trackChangedListener);
  teardownSharedPlaylist();
};

export const play = (player) => player?.play();
export const pause = (player) => player?.pause();
export const skipTo = (player, index) => player?.skipTo(index);
export const next = (player) => player?.next();
export const previous = (player) => player?.previous();
export const seekTo = (player, seconds) => player?.seekTo(seconds);

export const setLoopMode = (player, loopMode) => {
  if (player) {
    player.loop = loopMode;
  }
};

export const setPlaybackRate = (player, rate = 1.0) => {
  if (!player) return;
  try {
    if (typeof player.setPlaybackRate === "function") {
      player.setPlaybackRate(rate);
    } else if (typeof player.setRate === "function") {
      player.setRate(rate);
    } else {
      player.playbackRate = rate;
    }
  } catch (err) {
    console.log("Error setting rate:", err);
  }
};

export const appendSources = (player, tracks) => {
  if (!player || !tracks?.length) return;
  for (const t of tracks) {
    player.add({ uri: t.url });
  }
};

export const insertSource = (player, uri, index) => {
  player?.insert({ uri }, index);
};

export const removeSourcesAtIndices = (player, indices) => {
  if (!player || !indices?.length) return;
  const descending = [...indices].sort((a, b) => b - a);
  for (const index of descending) {
    player.remove(index);
  }
};

export const swapSourceAt = (player, index, uri) => {
  if (!player) return;
  player.insert({ uri }, index);
  player.remove(index + 1);
};

/**
 * Reconciles native sources strictly after currentIdx so ExoPlayer's
 * currentMediaItemIndex never shifts during active playback.
 */
export const reconcileNativeTail = ({
  player,
  queue,
  resolvedTracks,
  currentIdx,
  exactOrderMatch,
}) => {
  if (!player) return;
  if (exactOrderMatch) {
    for (let i = currentIdx + 1; i < resolvedTracks.length; i++) {
      if (resolvedTracks[i].url !== queue[i]?.url) {
        swapSourceAt(player, i, resolvedTracks[i].url);
      }
    }
    return;
  }

  const isPureAppend =
    resolvedTracks.length > queue.length &&
    queue.every(
      (t, idx) =>
        (t._id || t.id) ===
          (resolvedTracks[idx]._id || resolvedTracks[idx].id) &&
        t.url === resolvedTracks[idx]?.url,
    );

  if (isPureAppend) {
    appendSources(player, resolvedTracks.slice(queue.length));
    return;
  }

  for (let i = queue.length - 1; i > currentIdx; i--) {
    player.remove(i);
  }
  appendSources(player, resolvedTracks.slice(currentIdx + 1));
};

/**
 * Computes minimal store and progress deltas from a native playlistStatusUpdate event.
 */
export const computeStatusDeltas = (status, current, currentProg) => {
  const track = current.currentTrack;
  const duration = status.duration || track?.duration || 0;
  const position = status.currentTime || 0;

  const updates = {};
  const playingChanged = current.isPlaying !== status.playing;
  if (playingChanged) updates.isPlaying = status.playing;
  if (current.isBuffering !== status.isBuffering)
    updates.isBuffering = status.isBuffering;
  if (current.isLoaded !== status.isLoaded) updates.isLoaded = status.isLoaded;

  const ended = status.didJustFinish || false;
  if (current.hasEnded !== ended) updates.hasEnded = ended;

  const progUpdates = {};
  if (currentProg.position !== position) progUpdates.position = position;
  if (currentProg.duration !== duration) progUpdates.duration = duration;
  const newProgress = duration ? position / duration : 0;
  if (currentProg.progress !== newProgress) progUpdates.progress = newProgress;

  return { track, updates, progUpdates, playingChanged, ended };
};

/**
 * Loads `tracks` into the session's native AudioPlaylist (creating it on first
 * use, swapping sources in place afterwards), attaches listeners, seeks to
 * initialIndex, syncs the lock screen and invokes post-start callbacks.
 */
export const startPlaylistPlayback = async ({
  tracks,
  initialIndex = 0,
  track,
  loopMode,
  onStatusUpdate,
  onTrackChanged,
  onCreated,
  onActivated,
  onPostStart,
  shouldAbort,
}) => {
  const sessionId = ++activeAudioSessionId;

  if (shouldAbort?.()) {
    return { started: false, cancelled: true };
  }

  // While the native playlist is being swapped in place it briefly reports
  // indices that belong to the old/new mix. `strictSettle` ignores everything
  // except the exact initialIndex until native has settled.
  let strictSettle = false;
  let hasSettledInitialIndex = false;
  let createdInstance = null;

  const guardedStatusUpdate = (status, instance) => {
    if (sessionId !== activeAudioSessionId || shouldAbort?.()) return;
    if (createdInstance && instance !== createdInstance) return;
    if (!isLiveInstance(instance)) return;

    if (!hasSettledInitialIndex && typeof status?.currentIndex === "number") {
      if (status.currentIndex === initialIndex) {
        hasSettledInitialIndex = true;
      } else if (!strictSettle && status.currentIndex === initialIndex + 1) {
        hasSettledInitialIndex = true;
      } else {
        onStatusUpdate?.({
          ...status,
          currentIndex: initialIndex,
          didJustFinish: false,
        });
        return;
      }
    }

    onStatusUpdate?.(status);
  };

  const guardedTrackChanged = (event, instance) => {
    if (sessionId !== activeAudioSessionId || shouldAbort?.()) return;
    if (createdInstance && instance !== createdInstance) return;
    if (!isLiveInstance(instance)) return;

    const eventIdx = event?.currentIndex;
    if (!hasSettledInitialIndex) {
      if (eventIdx === initialIndex) {
        hasSettledInitialIndex = true;
        return;
      }
      if (strictSettle || eventIdx !== initialIndex + 1) {
        return;
      }
      hasSettledInitialIndex = true;
    }

    onTrackChanged?.(event);
  };

  const created = await createPlaylistPlayer({
    tracks,
    initialIndex,
    loopMode,
    onStatusUpdate: guardedStatusUpdate,
    onTrackChanged: guardedTrackChanged,
    sessionId,
  });

  if (!created || sessionId !== activeAudioSessionId || shouldAbort?.()) {
    if (created?.instance) {
      abortStartup(created.instance, sessionId);
    }
    return { started: false, cancelled: true };
  }

  const { playlist, statusListener, trackListener, instance, reused } = created;
  createdInstance = instance;
  strictSettle = reused;
  hasSettledInitialIndex =
    !strictSettle && (!Number.isFinite(initialIndex) || initialIndex <= 0);

  onCreated?.({ playlist, statusListener, trackListener });
  if (!reused && initialIndex > 0) {
    skipTo(playlist, initialIndex);
  }
  play(playlist);

  if (sessionId !== activeAudioSessionId || shouldAbort?.()) {
    abortStartup(instance, sessionId);
    return { started: false, cancelled: true };
  }

  if (syncLockScreenForTrack(playlist, initialIndex, track)) {
    onActivated?.();
  }
  onPostStart?.(track);
  return { started: true, cancelled: false };
};

/**
 * A startup was cancelled after the native playlist was touched. Drop this
 * startup's listeners. If no newer startup owns the native playlist, stop it
 * so nothing keeps playing untracked.
 */
const abortStartup = (instance, sessionId) => {
  detachInstanceListeners(instance);
  if (currentInstance === instance) currentInstance = null;
  if (sessionId === activeAudioSessionId) {
    teardownSharedPlaylist();
  }
};
