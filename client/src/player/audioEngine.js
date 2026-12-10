import { createAudioPlaylist, setAudioModeAsync } from "expo-audio";

let isAudioModeConfigured = false;
let lastMetadataTrackKey = null;
const activatedPlaylists = new WeakSet();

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
}) => {
  await ensureBackgroundAudioMode(true);
  lastMetadataTrackKey = null;

  const playlist = createAudioPlaylist({
    sources: tracks.map((t) => ({ uri: t.url })),
    loop: loopMode,
    updateInterval,
  });

  const statusListener = playlist.addListener(
    "playlistStatusUpdate",
    onStatusUpdate,
  );
  const trackListener = playlist.addListener("trackChanged", onTrackChanged);

  return { playlist, statusListener, trackListener };
};

/**
 * Removes listeners, clears lock screen controls, and destroys the AudioPlaylist.
 */
export const destroyPlaylistPlayer = ({
  player,
  playbackListener,
  trackChangedListener,
}) => {
  lastMetadataTrackKey = null;
  playbackListener?.remove();
  trackChangedListener?.remove();
  if (player) {
    player.pause();
    player.clearLockScreenControls();
    player.destroy();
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
  initialIndex,
  track,
  loopMode,
  onStatusUpdate,
  onTrackChanged,
  onCreated,
  onActivated,
  onPostStart,
}) => {
  const { playlist, statusListener, trackListener } =
    await createPlaylistPlayer({
      tracks,
      loopMode,
      onStatusUpdate,
      onTrackChanged,
    });

  onCreated({ playlist, statusListener, trackListener });
  skipTo(playlist, initialIndex);
  play(playlist);

  if (activateLockScreenOnce(playlist, initialIndex, track, false)) {
    onActivated();
  }
  onPostStart(track);
};
