import * as ExpoMusic from "../../modules/expo-music";



const cleanString = (value) => {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  return "";
};

const trackArtist = (track) => {
  if (typeof track?.artist === "string" && track.artist.trim()) {
    return track.artist.trim();
  }
  if (Array.isArray(track?.artist)) {
    return track.artist.map(cleanString).filter(Boolean).join(", ");
  }
  if (Array.isArray(track?.artists)) {
    return track.artists.map(cleanString).filter(Boolean).join(", ");
  }
  const metaArtists = track?.metadata?.artists;
  if (Array.isArray(metaArtists)) {
    return metaArtists.map(cleanString).filter(Boolean).join(", ");
  }
  if (typeof metaArtists === "string" && metaArtists.trim()) {
    return metaArtists.trim();
  }
  return "";
};

const trackAlbum = (track) =>
  cleanString(track?.album) ||
  cleanString(track?.album_or_movie) ||
  cleanString(track?.albumTitle) ||
  cleanString(track?.metadata?.album_or_movie) ||
  cleanString(track?.metadata?.album) ||
  "";

const trackArtwork = (track) =>
  cleanString(track?.artwork) ||
  cleanString(track?.cover) ||
  cleanString(track?.metadata?.artwork) ||
  "";

const trackDurationMs = (track) => {
  const seconds = Number(track?.duration);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.round(seconds * 1000);
  }
  const durationMs = Number(track?.durationMs);
  if (Number.isFinite(durationMs) && durationMs > 0) {
    return Math.round(durationMs);
  }
  return 0;
};

export const toNativeMusicItem = (track) => {
  if (!track || typeof track !== "object") return null;
  const id = cleanString(track._id || track.id);
  const uri =
    cleanString(track.url) ||
    cleanString(track.localUrl) ||
    cleanString(track.cloudUrl);
  if (!id || !uri) return null;
  const isLocal = Boolean(track.isLocal) || uri.startsWith("file://");
  return {
    id,
    uri,
    title: cleanString(track.title) || cleanString(track.metadata?.title),
    artist: trackArtist(track),
    album: trackAlbum(track),
    artwork: trackArtwork(track),
    durationMs: trackDurationMs(track),
    isLocal,
    mimeType: cleanString(track.mimeType) || null,
  };
};

export const toNativeMusicItems = (tracks) => {
  if (!Array.isArray(tracks)) return [];
  const items = [];
  for (const track of tracks) {
    const item = toNativeMusicItem(track);
    if (item) items.push(item);
  }
  return items;
};

export const nativeMusicItemToTrack = (item) => {
  if (!item || typeof item !== "object") return null;
  const id = cleanString(item.id) || cleanString(item.uri);
  const uri = cleanString(item.uri);
  if (!id || !uri) return null;
  const artwork = cleanString(item.artwork) || undefined;
  const title = cleanString(item.title);
  const artist = cleanString(item.artist);
  const album = cleanString(item.album);
  const artists = artist
    ? artist
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean)
    : [];
  const durationMs = Number(item.durationMs);
  return {
    _id: id,
    id,
    url: uri,
    cloudUrl: item.isLocal ? undefined : uri,
    title,
    artist,
    album: album || undefined,
    cover: artwork,
    artwork,
    duration:
      Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 1000 : 0,
    isLocal: Boolean(item.isLocal),
    metadata: {
      title,
      artists,
      ...(album ? { album_or_movie: album } : {}),
    },
  };
};

export const musicCommands = ExpoMusic.musicCommands;

export const isNativeMusicAvailable = () => Boolean(ExpoMusic.isAvailable);

export const connectNativeMusic = () => ExpoMusic.connectNativeMusic();

export const sendNativeMusicCommand = (action, payload = {}) =>
  ExpoMusic.sendNativeMusicCommand(action, payload);

export const getNativeTimelinePart = (kind, offset = 0, limit = 100) =>
  ExpoMusic.getNativeTimelinePart(kind, offset, limit);

export const subscribeNativePlaybackState = (listener) =>
  ExpoMusic.onNativePlaybackState(listener);

export const subscribeNativePlaybackProgress = (listener) =>
  ExpoMusic.onNativePlaybackProgress(listener);

// ExoPlayer handles audio focus and becoming-noisy internally in the native service.
export const ensureBackgroundAudioMode = async () => true;
