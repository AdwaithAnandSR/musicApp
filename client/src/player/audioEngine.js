import { createAudioPlaylist, setAudioModeAsync } from "expo-audio";

let isAudioModeConfigured = false;
let lastMetadataTrackKey = null;
let activeAudioSessionId = 0;
const activatedPlaylists = new WeakSet();
const activeNativeInstances = new Set();

const cleanupNativeInstance = (instance) => {
  if (!instance) return;
  activeNativeInstances.delete(instance);
  try {
    instance.statusListener?.remove?.();
  } catch (_) {}
  try {
    instance.trackListener?.remove?.();
  } catch (_) {}
  const nativePlayer = instance.playlist;
  if (nativePlayer) {
    try {
      nativePlayer.pause?.();
    } catch (_) {}
    try {
      nativePlayer.clearLockScreenControls?.();
    } catch (_) {}
    try {
      nativePlayer.destroy?.();
    } catch (_) {}
  }
};

export const getActiveNativePlayerCount = () => activeNativeInstances.size;

export const destroyAllPlaylistPlayers = ({ cancelPending = true } = {}) => {
  if (cancelPending) {
    activeAudioSessionId += 1;
  }
  lastMetadataTrackKey = null;
  for (const instance of Array.from(activeNativeInstances)) {
    cleanupNativeInstance(instance);
  }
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
  artist: track?.metadata?.artists?.join(", ") || track?.artist?.split?.(",")?.[0] || track?.artist,
  artworkUrl: track?.cover || track?.artwork,
  albumTitle: track?.metadata?.album_or_movie || track?.album || track?.albumTitle,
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

/**
 * Creates a native AudioPlaylist with background audio configured and attaches
 * playlistStatusUpdate and trackChanged listeners.
 */
export const createPlaylistPlayer = async ({
  tracks,
  loopMode,
  updateInterval = 500,
  onStatusUpdate,
  onTrackChanged,
  sessionId = null,
}) => {
  const effectiveSessionId =
    sessionId !== null ? sessionId : ++activeAudioSessionId;

  await ensureBackgroundAudioMode(true);
  if (effectiveSessionId !== activeAudioSessionId) {
    return null;
  }

  lastMetadataTrackKey = null;

  const playlist = createAudioPlaylist({
    sources: tracks.map((t) => ({ uri: t.url })),
    loop: loopMode,
    updateInterval,
  });

  const instance = {
    playlist,
    statusListener: null,
    trackListener: null,
  };
  activeNativeInstances.add(instance);

  instance.statusListener = playlist.addListener(
    "playlistStatusUpdate",
    (status) => onStatusUpdate?.(status, instance),
  );
  instance.trackListener = playlist.addListener("trackChanged", (event) =>
    onTrackChanged?.(event, instance),
  );

  if (effectiveSessionId !== activeAudioSessionId) {
    cleanupNativeInstance(instance);
    return null;
  }

  return {
    playlist,
    statusListener: instance.statusListener,
    trackListener: instance.trackListener,
    instance,
  };
};

/**
 * Removes listeners, clears lock screen controls, and destroys the AudioPlaylist
 * along with any tracked native instances so no background players leak.
 */
export const destroyPlaylistPlayer = ({
  player,
  playbackListener,
  trackChangedListener,
} = {}) => {
  lastMetadataTrackKey = null;
  try {
    playbackListener?.remove?.();
  } catch (_) {}
  try {
    trackChangedListener?.remove?.();
  } catch (_) {}
  if (player) {
    try {
      player.pause?.();
    } catch (_) {}
    try {
      player.clearLockScreenControls?.();
    } catch (_) {}
    try {
      player.destroy?.();
    } catch (_) {}
  }
  for (const instance of Array.from(activeNativeInstances)) {
    cleanupNativeInstance(instance);
  }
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
        (t._id || t.id) === (resolvedTracks[idx]._id || resolvedTracks[idx].id) &&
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
 * Starts a native AudioPlaylist instance, attaches listeners, seeks to initialIndex,
 * activates lock screen once, and invokes post-start callbacks.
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
  destroyAllPlaylistPlayers({ cancelPending: false });

  if (shouldAbort?.()) {
    return { started: false, cancelled: true };
  }

  let hasSettledInitialIndex = !Number.isFinite(initialIndex) || initialIndex <= 0;
  let createdInstance = null;

  const guardedStatusUpdate = (status, instance) => {
    if (sessionId !== activeAudioSessionId || shouldAbort?.()) return;
    if (createdInstance && instance !== createdInstance) return;
    if (!activeNativeInstances.has(instance)) return;

    if (!hasSettledInitialIndex && typeof status?.currentIndex === "number") {
      if (status.currentIndex === initialIndex) {
        hasSettledInitialIndex = true;
      } else if (status.currentIndex !== initialIndex + 1) {
        onStatusUpdate?.({
          ...status,
          currentIndex: initialIndex,
          didJustFinish: false,
        });
        return;
      } else {
        hasSettledInitialIndex = true;
      }
    }

    onStatusUpdate?.(status);
  };

  const guardedTrackChanged = (event, instance) => {
    if (sessionId !== activeAudioSessionId || shouldAbort?.()) return;
    if (createdInstance && instance !== createdInstance) return;
    if (!activeNativeInstances.has(instance)) return;

    const eventIdx = event?.currentIndex;
    if (!hasSettledInitialIndex) {
      if (eventIdx === initialIndex) {
        hasSettledInitialIndex = true;
        return;
      }
      if (eventIdx !== initialIndex + 1) {
        return;
      }
      hasSettledInitialIndex = true;
    }

    onTrackChanged?.(event);
  };

  const created = await createPlaylistPlayer({
    tracks,
    loopMode,
    onStatusUpdate: guardedStatusUpdate,
    onTrackChanged: guardedTrackChanged,
    sessionId,
  });

  if (!created || sessionId !== activeAudioSessionId || shouldAbort?.()) {
    if (created?.instance) {
      cleanupNativeInstance(created.instance);
    }
    return { started: false, cancelled: true };
  }

  const { playlist, statusListener, trackListener, instance } = created;
  createdInstance = instance;

  onCreated?.({ playlist, statusListener, trackListener });
  if (initialIndex > 0) {
    skipTo(playlist, initialIndex);
  }
  play(playlist);

  if (sessionId !== activeAudioSessionId || shouldAbort?.()) {
    cleanupNativeInstance(instance);
    return { started: false, cancelled: true };
  }

  if (activateLockScreenOnce(playlist, initialIndex, track, false)) {
    onActivated?.();
  }
  onPostStart?.(track);
  return { started: true, cancelled: false };
};
