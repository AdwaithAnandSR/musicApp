"use no memo";
import React from "react";
import { Platform } from "react-native";
import { File } from "expo-file-system";
import { requestWidgetUpdate } from "react-native-android-widget";
import { MusicWidget } from "@/widgets/MusicWidget";
import { usePlayer } from "@store/player";
import { isDarkColor, makeLightColor } from "./colors";
import { storage } from "./storage";

const WIDGET_UI_STATE_KEY = "widget_ui_state";
const MAX_PERSISTED_ITEMS = 50;
const MAX_ARTWORK_BYTES = 200 * 1024;
const MAX_BASE64_LENGTH = 280000;

let lastUpdatedArtworkSource = null;
let cachedArtworkUri = "";
let widgetViewMode = "controls"; // "controls" | "playlists" | "songs"
let selectedPlaylist = null;
let allLoadedSongs = [];
let displayedSongsCount = 20;
let isLoadingMoreSongs = false;
let isInitialLoadingSongs = false;
let favNextCursor = null;
let favRandomSeed = null;
let currentDownloadedPlaylists = [];
let lastKnownTrack = null;
let lastKnownIsPlaying = false;
let isWidgetRandomOn = storage.getBoolean("widget_random_on") ?? false;
let isUiStateHydrated = false;

function hydrateWidgetUiState() {
  if (isUiStateHydrated) return;
  isUiStateHydrated = true;
  try {
    const raw = storage.getString(WIDGET_UI_STATE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (
      saved.widgetViewMode === "controls" ||
      saved.widgetViewMode === "playlists" ||
      saved.widgetViewMode === "songs"
    ) {
      widgetViewMode = saved.widgetViewMode;
    }
    selectedPlaylist = saved.selectedPlaylist || null;
    favRandomSeed =
      typeof saved.favRandomSeed === "number" ? saved.favRandomSeed : null;
    favNextCursor = saved.favNextCursor ?? null;
    displayedSongsCount =
      typeof saved.displayedSongsCount === "number" &&
      saved.displayedSongsCount > 0
        ? saved.displayedSongsCount
        : 20;
    allLoadedSongs = Array.isArray(saved.allLoadedSongs)
      ? saved.allLoadedSongs
      : [];
    currentDownloadedPlaylists = Array.isArray(saved.currentDownloadedPlaylists)
      ? saved.currentDownloadedPlaylists
      : [];
  } catch (_) {}
}

function persistWidgetUiState() {
  try {
    const songSnapshots = allLoadedSongs
      .slice(0, MAX_PERSISTED_ITEMS)
      .map((s) => {
        const id = String(s.id || s._id);
        return {
          id,
          _id: id,
          title: s.title || "Untitled Track",
        };
      });
    const playlistSnapshots = currentDownloadedPlaylists
      .slice(0, MAX_PERSISTED_ITEMS)
      .map((p) => ({
        id: String(p.id || p._id),
        name: p.name || "Untitled Playlist",
      }));

    storage.set(
      WIDGET_UI_STATE_KEY,
      JSON.stringify({
        widgetViewMode,
        selectedPlaylist,
        favRandomSeed,
        favNextCursor,
        displayedSongsCount,
        allLoadedSongs: songSnapshots,
        currentDownloadedPlaylists: playlistSnapshots,
      }),
    );
  } catch (_) {}
}

function getSongsSnapshotData(currentPlayingId) {
  if (widgetViewMode !== "songs" || !selectedPlaylist) {
    return {
      selectedPlaylistName: "Songs",
      downloadedSongs: [],
      hasMoreSongs: false,
      isLoadingMore: false,
      isLoadingInitial: false,
    };
  }

  const sliced = allLoadedSongs.slice(0, displayedSongsCount);
  const downloadedSongs = sliced.map((s) => {
    const id = String(s.id || s._id);
    const isCurrent = currentPlayingId
      ? id === String(currentPlayingId)
      : false;
    return {
      id,
      title: s.title || "Untitled Track",
      isPlaying: isCurrent,
    };
  });

  const hasMore =
    selectedPlaylist.id === "FAVOURITES_PLAYLIST_ID"
      ? Boolean(favNextCursor) || displayedSongsCount < allLoadedSongs.length
      : displayedSongsCount < allLoadedSongs.length;

  return {
    selectedPlaylistName: selectedPlaylist.name || "Songs",
    downloadedSongs,
    hasMoreSongs: hasMore,
    isLoadingMore: isLoadingMoreSongs,
    isLoadingInitial: isInitialLoadingSongs,
  };
}

export const TIMER_OPTIONS = [
  { label: "1 min", ms: 1 * 60 * 1000 },
  { label: "5 min", ms: 5 * 60 * 1000 },
  { label: "10 min", ms: 10 * 60 * 1000 },
  { label: "30 min", ms: 30 * 60 * 1000 },
  { label: "1 hr", ms: 60 * 60 * 1000 },
  { label: "2 hr", ms: 2 * 60 * 60 * 1000 },
  { label: "5 hr", ms: 5 * 60 * 60 * 1000 },
  { label: "Off", ms: 0 },
];

function getTimerSnapshotData() {
  const player = usePlayer.getState();
  const timer = player?.timer;
  if (timer != null && timer > Date.now()) {
    const storedLabel = storage.getString("widget_timer_label");
    if (storedLabel) {
      return {
        isTimerOn: true,
        timerLabel: storedLabel,
      };
    }
    const remainingMs = timer - Date.now();
    const minutes = Math.ceil(remainingMs / (60 * 1000));
    let label = `${minutes} min`;
    if (minutes >= 60) {
      const hours = Math.round(minutes / 60);
      label = `${hours} hr`;
    }
    return {
      isTimerOn: true,
      timerLabel: label,
    };
  }
  return {
    isTimerOn: false,
    timerLabel: "",
  };
}

/**
 * Resolves track artwork into a valid ImageWidgetSource (http/https/data:image)
 * without returning unsupported file:// URIs.
 */
async function resolveWidgetArtwork(rawArtwork) {
  if (!rawArtwork || Platform.OS === "web") {
    return "";
  }

  if (rawArtwork === lastUpdatedArtworkSource && cachedArtworkUri !== null) {
    return cachedArtworkUri;
  }

  if (rawArtwork.startsWith("http://") || rawArtwork.startsWith("https://")) {
    lastUpdatedArtworkSource = rawArtwork;
    cachedArtworkUri = rawArtwork;
    return rawArtwork;
  }

  if (rawArtwork.startsWith("data:image")) {
    const valid = rawArtwork.length <= MAX_BASE64_LENGTH ? rawArtwork : "";
    lastUpdatedArtworkSource = rawArtwork;
    cachedArtworkUri = valid;
    return valid;
  }

  if (rawArtwork.startsWith("file://")) {
    try {
      const file = new File(rawArtwork);
      if (!file.exists) {
        return "";
      }
      if (file.size && file.size > MAX_ARTWORK_BYTES) {
        lastUpdatedArtworkSource = rawArtwork;
        cachedArtworkUri = "";
        return "";
      }
      const base64 = await file.base64();
      if (!base64 || base64.length > MAX_BASE64_LENGTH) {
        lastUpdatedArtworkSource = rawArtwork;
        cachedArtworkUri = "";
        return "";
      }
      const ext = (file.extension || "").toLowerCase();
      const mime =
        ext === ".png"
          ? "image/png"
          : ext === ".webp"
            ? "image/webp"
            : "image/jpeg";
      const dataUri = `data:${mime};base64,${base64}`;
      lastUpdatedArtworkSource = rawArtwork;
      cachedArtworkUri = dataUri;
      return dataUri;
    } catch (error) {
      console.warn("Failed to encode local widget artwork:", error);
      return "";
    }
  }

  return "";
}

/**
 * Picks an accent color extracted from album art that contrasts sharply
 * with cardBg and is guaranteed never to melt into the background.
 */
function getContrastingActiveColor(track, cardBg, isDark = true) {
  const colors = track?.colors;
  if (colors) {
    const bgIsDark = cardBg ? isDarkColor(cardBg) : isDark;
    if (bgIsDark) {
      if (colors.lightVibrant && !isDarkColor(colors.lightVibrant)) {
        return colors.lightVibrant;
      }
      if (colors.vibrant) {
        return isDarkColor(colors.vibrant)
          ? makeLightColor(colors.vibrant, 0.6)
          : colors.vibrant;
      }
      if (colors.dominant && !isDarkColor(colors.dominant)) {
        return colors.dominant;
      }
    } else {
      if (colors.darkVibrant && isDarkColor(colors.darkVibrant)) {
        return colors.darkVibrant;
      }
      if (colors.vibrant && isDarkColor(colors.vibrant)) {
        return colors.vibrant;
      }
    }
  }
  return isDark ? "#38BDF8" : "#0284C7";
}

/**
 * Builds the complete props object needed to render the MusicWidget.
 */
export async function getCurrentWidgetProps() {
  hydrateWidgetUiState();

  if (!lastKnownTrack) {
    try {
      const saved = storage.getString("widget_last_track");
      if (saved) {
        lastKnownTrack = JSON.parse(saved);
      }
      lastKnownIsPlaying = storage.getBoolean("widget_last_playing") ?? false;
    } catch (_) {}
  }

  const track = lastKnownTrack;
  const isPlaying = lastKnownIsPlaying;

  if (!track) {
    const songsData = getSongsSnapshotData(null);
    const timerData = getTimerSnapshotData();
    return {
      title: "No track playing",
      artist: "Tap to open Music",
      isPlaying: false,
      artworkUri: "",
      widgetView: widgetViewMode,
      downloadedPlaylists: currentDownloadedPlaylists,
      isRandomOn: isWidgetRandomOn,
      randomActiveColor: "#38BDF8",
      ...songsData,
      ...timerData,
    };
  }

  const title = track.title || "Unknown title";
  const artist =
    track.artist?.split?.(",")?.[0] || track.artist || "Unknown artist";
  const rawArtwork = track.cover || track.artwork || null;
  const artworkUri = await resolveWidgetArtwork(rawArtwork);
  const trackBg =
    track.colors?.darkVibrant ||
    track.colors?.dominant ||
    track.colors?.average;
  const randomActiveColor = getContrastingActiveColor(track, trackBg, true);
  const currentPlayingId = track?._id || track?.id || null;
  const songsData = getSongsSnapshotData(currentPlayingId);
  const timerData = getTimerSnapshotData();

  return {
    title,
    artist,
    isPlaying: Boolean(isPlaying),
    artworkUri,
    trackBg,
    widgetView: widgetViewMode,
    downloadedPlaylists: currentDownloadedPlaylists,
    isRandomOn: isWidgetRandomOn,
    randomActiveColor,
    ...songsData,
    ...timerData,
  };
}

/**
 * Re-renders the widget from persisted MMKV track state on cold launch
 * without wiping the saved track.
 */
export async function refreshWidgetFromStorage() {
  if (Platform.OS === "web") return;
  try {
    hydrateWidgetUiState();
    try {
      const saved = storage.getString("widget_last_track");
      lastKnownTrack = saved ? JSON.parse(saved) : null;
      lastKnownIsPlaying = false;
      storage.set("widget_last_playing", false);
    } catch (_) {}

    const widgetProps = await getCurrentWidgetProps();
    await requestWidgetUpdate({
      widgetName: "Music",
      renderWidget: ({ width, height }) => (
        <MusicWidget
          {...widgetProps}
          widgetWidth={width}
          widgetHeight={height}
        />
      ),
    });
  } catch (err) {
    console.error("Error refreshing widget from storage:", err);
  }
}

/**
 * Updates the home screen widget snapshot with current playback information.
 */
export async function updateMusicWidgetSnapshot(
  track,
  isPlaying = false,
  options = {},
) {
  if (Platform.OS === "web") return;

  const { clearPersisted = false } = options;

  try {
    hydrateWidgetUiState();

    if (track !== undefined) {
      if (track) {
        lastKnownTrack = track;
        try {
          storage.set("widget_last_track", JSON.stringify(track));
        } catch (_) {}
      } else {
        lastKnownTrack = null;
        if (clearPersisted) {
          try {
            storage.delete("widget_last_track");
          } catch (_) {}
        }
      }
    }

    if (isPlaying !== undefined) {
      lastKnownIsPlaying = Boolean(isPlaying);
      try {
        storage.set("widget_last_playing", lastKnownIsPlaying);
      } catch (_) {}
    }

    const widgetProps = await getCurrentWidgetProps();

    await requestWidgetUpdate({
      widgetName: "Music",
      renderWidget: ({ width, height }) => (
        <MusicWidget
          {...widgetProps}
          widgetWidth={width}
          widgetHeight={height}
        />
      ),
    });
  } catch (err) {
    console.error("Error updating music widget snapshot:", err);
  }
}

function registerHeadlessPlaylistController({
  playlistId,
  initialCursor,
  isRandom,
  randomSeed,
  limit = 20,
}) {
  if (!playlistId || !initialCursor) return;

  let nextCursor = initialCursor;
  let isFetching = false;
  const isArtist = String(playlistId).startsWith("artist_");
  const actualPlaylistId = isArtist ? undefined : playlistId;
  const artistName = isArtist
    ? String(playlistId).replace(/^artist_/, "")
    : undefined;

  const controller = {
    getHasNextPage: () => Boolean(nextCursor),
    getIsFetchingNextPage: () => isFetching,
    fetchNextPage: async () => {
      if (isFetching || !nextCursor) return;
      isFetching = true;
      try {
        const { getPlaylistSongs } = require("@controllers/playlists/fetch");
        const res = await getPlaylistSongs({
          playlistId: actualPlaylistId,
          artistName,
          limit,
          pageParam: nextCursor,
          random: Boolean(isRandom),
          seed: isRandom ? randomSeed : null,
        });
        nextCursor = res?.nextCursor || null;
      } catch (err) {
        console.warn("Headless widget pagination fetch failed:", err);
      } finally {
        isFetching = false;
        const fresh = usePlayer.getState();
        if (fresh.currentPlaylistId === playlistId) {
          fresh.setPlaylistController(playlistId, controller);
        }
      }
    },
  };

  usePlayer.getState().setPlaylistController(playlistId, controller);
}

async function resumeLastPlaybackSession(mode = "play") {
  try {
    const { getLastPlaybackSession } = require("./storage.js");
    const session = getLastPlaybackSession();
    const player = usePlayer.getState();

    if (session && session.playlistId) {
      const { playlistId, songId, nextSongId, isRandom, isLocal, pageNum } =
        session;

      const pickTargetTrack = (list) => {
        if (!list || list.length === 0) return null;
        const idx = list.findIndex(
          (s) => String(s.id || s._id) === String(songId),
        );
        if (idx === -1) return list[0];

        if (mode === "next") {
          return idx + 1 < list.length ? list[idx + 1] : list[0];
        }
        if (mode === "prev") {
          return idx - 1 >= 0 ? list[idx - 1] : list[list.length - 1];
        }
        return list[idx];
      };

      const isArtist = String(playlistId).startsWith("artist_");
      const queryPlaylistId = isArtist ? undefined : playlistId;
      const artistName = isArtist
        ? String(playlistId).replace(/^artist_/, "")
        : undefined;

      // ── CASE 1: Random playlist ────────────────────────────────
      if (isRandom) {
        const newSeed = Math.random();
        if (isLocal || String(playlistId).startsWith("local-")) {
          try {
            const actualId = String(playlistId).replace(/^local-/, "");
            const {
              getDownloadedSongs,
            } = require("./downloads/downloadService.js");
            const songs = await getDownloadedSongs(actualId);
            if (songs && songs.length > 0) {
              const target =
                mode === "play"
                  ? songs.find((s) => String(s.id || s._id) === String(songId))
                  : null;
              const started = await player.changePlaylistAndPlay({
                playlistId: `local-${actualId}`,
                trackId: target ? target.id || target._id : null,
                tracksOverride: songs,
                isLocal: true,
                isRandomPlaylist: true,
                randomSeed: newSeed,
              });
              if (started) return;
            }
          } catch (e) {
            console.warn("Failed to resume local random playlist:", e);
          }
        } else {
          try {
            const { getPlaylistSongs } = require("@controllers/playlists/fetch");
            const res = await getPlaylistSongs({
              playlistId: queryPlaylistId,
              artistName,
              limit: 20,
              random: true,
              seed: newSeed,
            });
            const musics = res?.musics || [];
            if (musics.length > 0) {
              const target =
                mode === "play"
                  ? musics.find(
                      (s) => String(s._id || s.id) === String(songId),
                    ) || musics[0]
                  : musics[0];
              if (res?.nextCursor) {
                registerHeadlessPlaylistController({
                  playlistId,
                  initialCursor: res.nextCursor,
                  isRandom: true,
                  randomSeed: newSeed,
                  limit: 20,
                });
              }
              const started = await player.changePlaylistAndPlay({
                playlistId,
                trackId: target._id || target.id,
                tracksOverride: musics,
                isLocal: false,
                isRandomPlaylist: true,
                randomSeed: newSeed,
              });
              if (started) return;
            }
          } catch (e) {
            console.warn("Failed to resume remote random playlist:", e);
          }
        }
      }

      // ── CASE 2: Sequential (non-random) playlist ───────────────
      if (isLocal || String(playlistId).startsWith("local-")) {
        try {
          const actualId = String(playlistId).replace(/^local-/, "");
          const {
            getDownloadedSongs,
          } = require("./downloads/downloadService.js");
          const songs = await getDownloadedSongs(actualId);
          if (songs && songs.length > 0) {
            const targetTrack = pickTargetTrack(songs);
            const started = await player.changePlaylistAndPlay({
              playlistId: `local-${actualId}`,
              trackId: targetTrack.id || targetTrack._id,
              tracksOverride: songs,
              isLocal: true,
              isRandomPlaylist: false,
            });
            if (started) return;
          }
        } catch (e) {
          console.warn("Failed to resume local sequential playlist:", e);
        }
      } else {
        try {
          const { getPlaylistSongs } = require("@controllers/playlists/fetch");
          const targetPage = pageNum || 1;
          const res = await getPlaylistSongs({
            playlistId: queryPlaylistId,
            artistName,
            limit: 20,
            pageParam: targetPage > 1 ? (targetPage - 1) * 20 : null,
            random: false,
          });
          let musics = res?.musics || [];
          let trailingCursor = res?.nextCursor || null;

          if (musics.length > 0) {
            let targetSong = null;
            const foundIdx = musics.findIndex(
              (s) => String(s._id || s.id) === String(songId),
            );

            if (mode === "play" && foundIdx !== -1) {
              targetSong = musics[foundIdx];
            } else if (mode === "prev" && foundIdx !== -1) {
              targetSong = foundIdx - 1 >= 0 ? musics[foundIdx - 1] : musics[0];
            } else if (foundIdx !== -1 && foundIdx + 1 < musics.length) {
              targetSong = musics[foundIdx + 1];
            } else if (
              foundIdx !== -1 &&
              foundIdx + 1 >= musics.length &&
              res.nextCursor
            ) {
              try {
                const nextRes = await getPlaylistSongs({
                  playlistId: queryPlaylistId,
                  artistName,
                  limit: 20,
                  pageParam: res.nextCursor,
                  random: false,
                });
                const nextMusics = nextRes?.musics || [];
                if (nextMusics.length > 0) {
                  musics = [...musics, ...nextMusics];
                  trailingCursor = nextRes?.nextCursor || null;
                  targetSong = nextMusics[0];
                } else {
                  targetSong = musics[0];
                }
              } catch (_) {
                targetSong = musics[0];
              }
            } else if (mode === "next" && nextSongId) {
              targetSong =
                musics.find(
                  (s) => String(s._id || s.id) === String(nextSongId),
                ) || musics[0];
            } else {
              targetSong = musics[0];
            }

            if (trailingCursor) {
              registerHeadlessPlaylistController({
                playlistId,
                initialCursor: trailingCursor,
                isRandom: false,
                randomSeed: null,
                limit: 20,
              });
            }

            const started = await player.changePlaylistAndPlay({
              playlistId,
              trackId: targetSong._id || targetSong.id,
              tracksOverride: musics,
              isLocal: false,
              isRandomPlaylist: false,
            });
            if (started) return;
          }
        } catch (e) {
          console.warn("Failed to resume remote sequential playlist:", e);
        }
      }
    }

    // ── FALLBACK: If offline or session missing, play persisted lastKnownTrack directly ──
    if (!lastKnownTrack) {
      try {
        const saved = storage.getString("widget_last_track");
        if (saved) lastKnownTrack = JSON.parse(saved);
      } catch (_) {}
    }

    if (
      lastKnownTrack &&
      (lastKnownTrack.url || lastKnownTrack.cloudUrl || lastKnownTrack.localUrl)
    ) {
      const trackId = lastKnownTrack._id || lastKnownTrack.id;
      await player.changePlaylistAndPlay({
        playlistId: session?.playlistId || "widget-fallback",
        trackId,
        tracksOverride: [lastKnownTrack],
        isLocal: Boolean(lastKnownTrack.isLocal),
        isRandomPlaylist: false,
      });
      return;
    }
  } catch (err) {
    console.warn("Failed to resume last playback session:", err);
  }
}

function reorderTracksByIds(fullTracks, orderedSnapshots) {
  if (!orderedSnapshots?.length) return fullTracks;
  const byId = new Map(fullTracks.map((t) => [String(t.id || t._id), t]));
  const ordered = [];
  const used = new Set();
  for (const snap of orderedSnapshots) {
    const id = String(snap.id || snap._id);
    const match = byId.get(id);
    if (match && !used.has(id)) {
      ordered.push(match);
      used.add(id);
    }
  }
  for (const t of fullTracks) {
    const id = String(t.id || t._id);
    if (!used.has(id)) ordered.push(t);
  }
  return ordered;
}

async function selectPlaylistById(playlistId, { skipWidgetUpdate = false } = {}) {
  try {
    const { getDownloadedSongs } = require("./downloads/downloadService.js");
    const rawSongs = await getDownloadedSongs(playlistId);
    const found = currentDownloadedPlaylists.find((p) => p.id === playlistId);
    selectedPlaylist = found || { id: playlistId, name: "Playlist" };

    const songsToUse = rawSongs ? [...rawSongs] : [];
    if (isWidgetRandomOn && songsToUse.length > 1) {
      for (let i = songsToUse.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [songsToUse[i], songsToUse[j]] = [songsToUse[j], songsToUse[i]];
      }
    }

    allLoadedSongs = songsToUse;
    displayedSongsCount = 20;
    favRandomSeed = null;
    favNextCursor = null;
    widgetViewMode = "songs";
    persistWidgetUiState();

    if (!skipWidgetUpdate) {
      await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
    }
  } catch (e) {
    console.warn("Failed to load playlist songs for widget:", e);
  }
}

async function fetchFavouritesTracks({
  limit = 20,
  cursor = null,
  random = false,
  seed = null,
}) {
  try {
    const { getPlaylistSongs } = require("@controllers/playlists/fetch");
    const res = await getPlaylistSongs({
      playlistId: "FAVOURITES_PLAYLIST_ID",
      limit,
      pageParam: cursor,
      random,
      seed,
    });
    return {
      songs: res?.musics || [],
      nextCursor: res?.nextCursor || null,
    };
  } catch (netErr) {
    console.warn("Widget Favourites remote fetch failed, checking local:", netErr);
    try {
      const { getMeta } = require("./downloads/downloadService.js");
      const meta = await getMeta();
      const allLocalSongs = Object.values(meta?.songs || {}).flat();
      const favIds = new Set();
      const songs = allLocalSongs.filter((s) => {
        const id = s.id || s._id;
        if (s.isFav && !favIds.has(id)) {
          favIds.add(id);
          return true;
        }
        return false;
      });
      if (random && songs.length > 1) {
        for (let i = songs.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [songs[i], songs[j]] = [songs[j], songs[i]];
        }
      }
      return { songs, nextCursor: null };
    } catch (_) {
      return { songs: [], nextCursor: null };
    }
  }
}

async function playSongById(songId) {
  if (!selectedPlaylist || allLoadedSongs.length === 0) return;

  try {
    const isLocal = selectedPlaylist.id !== "FAVOURITES_PLAYLIST_ID";
    const player = usePlayer.getState();

    let tracksToPlay = allLoadedSongs;
    const hasPlayableUrl = tracksToPlay.some(
      (s) => s.url || s.localUrl || s.cloudUrl,
    );

    if (!hasPlayableUrl) {
      if (isLocal) {
        const { getDownloadedSongs } = require("./downloads/downloadService.js");
        const fullSongs = await getDownloadedSongs(selectedPlaylist.id);
        tracksToPlay = reorderTracksByIds(fullSongs || [], allLoadedSongs);
        allLoadedSongs = tracksToPlay;
      } else {
        const { songs, nextCursor } = await fetchFavouritesTracks({
          limit: Math.max(20, allLoadedSongs.length),
          random: isWidgetRandomOn,
          seed: isWidgetRandomOn ? favRandomSeed : null,
        });
        tracksToPlay = songs;
        allLoadedSongs = songs;
        if (nextCursor && !favNextCursor) {
          favNextCursor = nextCursor;
        }
      }
    }

    if (!tracksToPlay.length) return;

    const playlistId = isLocal
      ? `local-${selectedPlaylist.id}`
      : selectedPlaylist.id;

    if (!isLocal && favNextCursor) {
      registerHeadlessPlaylistController({
        playlistId,
        initialCursor: favNextCursor,
        isRandom: isWidgetRandomOn,
        randomSeed: isWidgetRandomOn ? favRandomSeed : null,
        limit: 20,
      });
    }

    // selectPlaylistById already shuffled local tracks in allLoadedSongs
    await player.changePlaylistAndPlay({
      playlistId,
      trackId: songId,
      tracksOverride: tracksToPlay,
      isLocal,
      isRandomPlaylist: isLocal ? false : isWidgetRandomOn,
      randomSeed: isLocal ? null : isWidgetRandomOn ? favRandomSeed : null,
    });
  } catch (e) {
    console.warn("Failed to play song from widget:", e);
  }
}

/**
 * Handles actions emitted from widget clicks.
 */
export async function handleWidgetAction(target, data, options = {}) {
  if (!target) return;
  hydrateWidgetUiState();

  const { skipWidgetUpdate = false } = options;
  const normalizedTarget = String(target).toLowerCase();
  const player = usePlayer.getState();

  switch (normalizedTarget) {
    case "play_pause":
      if (!player.player && player.queue?.length > 0) {
        await player.playByIndex(0);
      } else if (player.player) {
        player.playPause();
      } else {
        await resumeLastPlaybackSession("play");
      }
      break;
    case "next":
      if (player.player) {
        await player.next();
      } else {
        await resumeLastPlaybackSession("next");
      }
      break;
    case "prev":
      if (player.player) {
        player.prev();
      } else {
        await resumeLastPlaybackSession("prev");
      }
      break;
    case "open_app":
      // clickAction="OPEN_APP" is handled natively by react-native-android-widget
      break;
    case "fav":
      try {
        selectedPlaylist = {
          id: "FAVOURITES_PLAYLIST_ID",
          name: "Favourites",
        };
        widgetViewMode = "songs";
        allLoadedSongs = [];
        displayedSongsCount = 20;
        favNextCursor = null;
        favRandomSeed = isWidgetRandomOn ? Math.random() : null;
        isInitialLoadingSongs = true;

        await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);

        const { songs, nextCursor } = await fetchFavouritesTracks({
          limit: 20,
          random: isWidgetRandomOn,
          seed: favRandomSeed,
        });
        allLoadedSongs = songs;
        favNextCursor = nextCursor;
      } catch (e) {
        console.warn("Failed to load favourites for widget:", e);
      } finally {
        isInitialLoadingSongs = false;
        persistWidgetUiState();
        if (!skipWidgetUpdate) {
          await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
        }
      }
      break;
    case "download":
      try {
        const {
          getDownloadedPlaylists,
        } = require("./downloads/downloadService.js");
        const rawPlaylists = await getDownloadedPlaylists();
        currentDownloadedPlaylists = (rawPlaylists || []).map((p) => ({
          id: String(p.id || p._id),
          name: p.name || "Untitled Playlist",
        }));
        widgetViewMode = "playlists";
        persistWidgetUiState();
        if (!skipWidgetUpdate) {
          await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
        }
      } catch (e) {
        console.warn("Failed to load downloaded playlists for widget:", e);
      }
      break;
    case "exit_to_controls":
      widgetViewMode = "controls";
      selectedPlaylist = null;
      allLoadedSongs = [];
      displayedSongsCount = 20;
      favNextCursor = null;
      favRandomSeed = null;
      isInitialLoadingSongs = false;
      isLoadingMoreSongs = false;
      persistWidgetUiState();
      if (!skipWidgetUpdate) {
        await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
      }
      break;
    case "back_to_playlists":
      widgetViewMode =
        selectedPlaylist?.id === "FAVOURITES_PLAYLIST_ID"
          ? "controls"
          : "playlists";
      selectedPlaylist = null;
      allLoadedSongs = [];
      displayedSongsCount = 20;
      favNextCursor = null;
      favRandomSeed = null;
      isInitialLoadingSongs = false;
      isLoadingMoreSongs = false;
      persistWidgetUiState();
      if (!skipWidgetUpdate) {
        await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
      }
      break;
    case "load_more_songs":
      if (selectedPlaylist?.id === "FAVOURITES_PLAYLIST_ID" && favNextCursor) {
        isLoadingMoreSongs = true;
        await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
        try {
          const { getPlaylistSongs } = require("@controllers/playlists/fetch");
          const res = await getPlaylistSongs({
            playlistId: "FAVOURITES_PLAYLIST_ID",
            limit: 20,
            pageParam: favNextCursor,
            random: isWidgetRandomOn,
            seed: isWidgetRandomOn ? favRandomSeed : null,
          });
          if (res?.musics?.length > 0) {
            allLoadedSongs = [...allLoadedSongs, ...res.musics];
            favNextCursor = res?.nextCursor || null;
            displayedSongsCount = allLoadedSongs.length;
          } else {
            favNextCursor = null;
          }
        } catch (e) {
          console.warn("Failed to load more favourites for widget:", e);
        } finally {
          isLoadingMoreSongs = false;
          persistWidgetUiState();
          if (!skipWidgetUpdate) {
            await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
          }
        }
      } else if (displayedSongsCount < allLoadedSongs.length) {
        displayedSongsCount = Math.min(
          displayedSongsCount + 20,
          allLoadedSongs.length,
        );
        persistWidgetUiState();
        if (!skipWidgetUpdate) {
          await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
        }
      }
      break;
    case "random":
      isWidgetRandomOn = !isWidgetRandomOn;
      try {
        storage.set("widget_random_on", isWidgetRandomOn);
      } catch (_) {}

      if (
        widgetViewMode === "songs" &&
        allLoadedSongs.length > 0 &&
        selectedPlaylist
      ) {
        if (selectedPlaylist.id === "FAVOURITES_PLAYLIST_ID") {
          isInitialLoadingSongs = true;
          favRandomSeed = isWidgetRandomOn ? Math.random() : null;
          await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
          try {
            const { songs, nextCursor } = await fetchFavouritesTracks({
              limit: 20,
              random: isWidgetRandomOn,
              seed: favRandomSeed,
            });
            allLoadedSongs = songs;
            favNextCursor = nextCursor;
            displayedSongsCount = 20;
          } finally {
            isInitialLoadingSongs = false;
            persistWidgetUiState();
            if (!skipWidgetUpdate) {
              await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
            }
          }
          return;
        } else if (isWidgetRandomOn) {
          for (let i = allLoadedSongs.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [allLoadedSongs[i], allLoadedSongs[j]] = [
              allLoadedSongs[j],
              allLoadedSongs[i],
            ];
          }
        } else {
          try {
            const {
              getDownloadedSongs,
            } = require("./downloads/downloadService.js");
            const raw = await getDownloadedSongs(selectedPlaylist.id);
            allLoadedSongs = raw || [];
          } catch (_) {}
        }
        persistWidgetUiState();
      }
      if (!skipWidgetUpdate) {
        await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
      }
      break;
    case "timer": {
      const currentTimer = player.timer;
      const isCurrentlyActive =
        currentTimer != null && currentTimer > Date.now();

      let currentIndex = storage.getNumber("widget_timer_index");
      if (currentIndex == null || currentIndex < 0 || !isCurrentlyActive) {
        currentIndex = -1;
      }

      const nextIndex = (currentIndex + 1) % TIMER_OPTIONS.length;
      const selectedOption = TIMER_OPTIONS[nextIndex];

      if (selectedOption.ms === 0) {
        await player.setTimer(null);
        storage.set("widget_timer_index", -1);
        storage.delete("widget_timer_label");
      } else {
        const targetTimestamp = Date.now() + selectedOption.ms;
        await player.setTimer(targetTimestamp);
        storage.set("widget_timer_index", nextIndex);
        storage.set("widget_timer_label", selectedOption.label);
      }

      if (!skipWidgetUpdate) {
        await updateMusicWidgetSnapshot(lastKnownTrack, lastKnownIsPlaying);
      }
      break;
    }
    case "select_playlist": {
      const playlistId = data?.playlistId;
      if (playlistId) {
        await selectPlaylistById(playlistId, { skipWidgetUpdate });
      }
      break;
    }
    case "play_song": {
      const songId = data?.songId;
      if (songId) {
        await playSongById(songId);
      }
      break;
    }
    default:
      if (target && target.startsWith("select_playlist:")) {
        const playlistId = target.replace("select_playlist:", "");
        await selectPlaylistById(playlistId, { skipWidgetUpdate });
      } else if (target && target.startsWith("play_song:")) {
        const songId = target.replace("play_song:", "");
        await playSongById(songId);
      }
      break;
  }
}

/**
 * Kept for backwards compatibility with app layout.
 */
export function initWidgetInteractionListener() {
  return { remove: () => {} };
}
