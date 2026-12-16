import searchSongs from "@controllers/search.controller.js";
import { fetchSongs } from "@controllers/song.controller.js";
import { fetchPlaylists, getPlaylistSongs } from "@controllers/playlists/fetch";
import {
  getDownloadedPlaylists,
  getDownloadedSongs,
} from "@services/downloads/downloadService";
import queryClient from "@services/queryClient";
import { saveRecentSearch, storage } from "@services/storage.js";
import { usePlayer } from "@store/player";
import { normalizeSongs } from "@utils/playlistUtils.js";

export type VoiceIntentType = "song" | "playlist" | "random" | "vibe";

export type VoiceExecutionStage =
  | "listening"
  | "understanding"
  | "searching"
  | "starting";

export interface VoiceSearchParams {
  q?: string | null;
  focus?: string | null;
  playlist?: string | null;
  artist?: string | null;
  genre?: string | null;
  title?: string | null;
}

export interface ParsedVoiceCommand {
  type: VoiceIntentType;
  rawQuery: string;
  cleanQuery: string;
  searchQuery: string;
  fallbackQuery: string;
  displayLabel: string;
  focus: string;
  playlistName: string;
  artistHint: string;
  genreHint: string;
  titleHint: string;
  shuffle: boolean;
  prefersLocal: boolean;
}

export type VoiceExecutionResult =
  | {
      ok: true;
      intent: ParsedVoiceCommand;
      track: Record<string, any>;
      queueLength: number;
    }
  | {
      ok: false;
      reason: "aborted" | "no_results" | "error";
      intent: ParsedVoiceCommand;
      fallbackQuery: string;
      errorMessage?: string;
    };

const RECENTLY_ADDED_PLAYLIST_ID = "6a3e689cfba948ae55682fe3";
const FAVOURITES_PLAYLIST_ID = "FAVOURITES_PLAYLIST_ID";
const ARTISTS_PLAYLIST_ID = "ARTISTS_PLAYLIST_ID";

const FOCUS_PLAYLIST = "vnd.android.cursor.item/playlist";
const FOCUS_AUDIO = "vnd.android.cursor.item/audio";
const FOCUS_ARTIST = "vnd.android.cursor.item/artist";
const FOCUS_GENRE = "vnd.android.cursor.item/genre";

const GENERIC_PLAY_QUERIES = new Set([
  "",
  "play",
  "music",
  "song",
  "songs",
  "something",
  "anything",
  "random",
  "shuffle",
  "mix",
  "quick mix",
  "some music",
  "some songs",
  "random song",
  "random songs",
  "random music",
  "shuffle music",
  "shuffle songs",
  "play something",
  "play anything",
  "play music",
  "play songs",
  "play random",
  "surprise me",
]);

const VIBE_KEYWORDS = new Set([
  // Languages & regional industries
  "malayalam",
  "mollywood",
  "mallu",
  "tamil",
  "kollywood",
  "hindi",
  "bollywood",
  "telugu",
  "tollywood",
  "kannada",
  "sandalwood",
  "punjabi",
  "bengali",
  "bangla",
  "english",
  "spanish",
  "latin",
  "korean",
  "kpop",
  "k-pop",
  "arabic",
  // Themes / religious / devotional
  "devotional",
  "hindu",
  "christian",
  "islamic",
  "muslim",
  "bhakti",
  "spiritual",
  "sacred",
  "prayer",
  "worship",
  "mantra",
  "mantras",
  "bhajan",
  "bhajans",
  "aarti",
  "keerthanam",
  "ayyappa",
  "mappila",
  "gospel",
  // Moods & activities
  "driving",
  "drive",
  "roadtrip",
  "commute",
  "highway",
  "car",
  "cruise",
  "cruising",
  "travel",
  "journey",
  "sleeping",
  "sleep",
  "bedtime",
  "lullaby",
  "nap",
  "insomnia",
  "slumber",
  "night",
  "midnight",
  "nocturnal",
  "nighttime",
  "morning",
  "sunrise",
  "dawn",
  "breakfast",
  "evening",
  "sunset",
  "dusk",
  "twilight",
  "afternoon",
  "noon",
  "daytime",
  "romantic",
  "romance",
  "love",
  "crush",
  "intimate",
  "valentine",
  "sad",
  "heartbreak",
  "breakup",
  "cry",
  "crying",
  "lonely",
  "melancholy",
  "melancholic",
  "emotional",
  "sorrow",
  "grief",
  "pain",
  "happy",
  "joy",
  "joyful",
  "cheerful",
  "uplifting",
  "positive",
  "bright",
  "sunny",
  "upbeat",
  "chill",
  "chilling",
  "relax",
  "relaxing",
  "calm",
  "peaceful",
  "soothing",
  "mellow",
  "unwind",
  "unwinding",
  "lounge",
  "party",
  "dance",
  "dancing",
  "club",
  "clubbing",
  "dj",
  "celebration",
  "festive",
  "groove",
  "groovy",
  "hype",
  "mass",
  "workout",
  "gym",
  "exercise",
  "running",
  "run",
  "jogging",
  "cardio",
  "fitness",
  "training",
  "pump",
  "energetic",
  "study",
  "studying",
  "focus",
  "work",
  "working",
  "coding",
  "reading",
  "concentration",
  "rain",
  "rainy",
  "monsoon",
  "storm",
  "cozy",
  "coffee",
  "cafe",
  "nostalgic",
  "nostalgia",
  "memories",
  "bittersweet",
  // Genres / eras / track types
  "lofi",
  "lo-fi",
  "slowed",
  "reverb",
  "chillhop",
  "acoustic",
  "unplugged",
  "remix",
  "remixes",
  "instrumental",
  "bgm",
  "karaoke",
  "live",
  "concert",
  "mashup",
  "mashups",
  "rap",
  "hiphop",
  "hip-hop",
  "melody",
  "melodies",
  "melodious",
  "duet",
  "duets",
  "classical",
  "carnatic",
  "hindustani",
  "semi-classical",
  "rock",
  "metal",
  "pop",
  "jazz",
  "blues",
  "folk",
  "naadan",
  "kuthu",
  "ghazal",
  "ghazals",
  "sufi",
  "qawwali",
  "edm",
  "electronic",
  "synth",
  "techno",
  "indie",
  "classic",
  "classics",
  "retro",
  "vintage",
  "evergreen",
  "golden",
  "oldies",
  "old",
  "latest",
  "new",
  "recent",
  "modern",
  "hits",
  "vibe",
  "vibes",
  "mood",
  "radio",
  "mix",
]);

const VIBE_PHRASE_REGEX =
  /\b(?:road trip|long drive|car ride|late night|wake up|date night|feel good|laid back|rainy day|slowed reverb|slowed and reverb|lo fi|hip hop|k pop|semi classical)\b/i;

const VIBE_FLUFF_WORDS = new Set([
  "some",
  "any",
  "good",
  "best",
  "top",
  "nice",
  "song",
  "songs",
  "music",
  "track",
  "tracks",
  "tune",
  "tunes",
  "hit",
  "hits",
]);

function normalizeText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripVibeConversationalFluff(query: string): string {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return "";

  const kept: string[] = [];
  let prevBare = "";

  for (const token of tokens) {
    const bare = token
      .toLowerCase()
      .replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");

    const isFeelGood = bare === "good" && prevBare === "feel";
    if (!isFeelGood && bare && VIBE_FLUFF_WORDS.has(bare)) {
      prevBare = bare;
      continue;
    }

    kept.push(token);
    prevBare = bare;
  }

  return kept.join(" ").trim();
}

function stripConversationalFraming(raw: string): string {
  let cleaned = raw.trim();
  // Remove leading Assistant/Gemini phrasing
  cleaned = cleaned.replace(
    /^(?:hey\s+(?:google|gemini)[,\s]+)?(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:start\s+playing|put\s+on|listen\s+to|stream|play|shuffle)\s+/i,
    "",
  );
  // Remove trailing app routing suffix like "on music" or "in vividmusic"
  cleaned = cleaned.replace(
    /\s+(?:on|in|using|via)\s+(?:vivid\s*music|music)(?:\s+app)?$/i,
    "",
  );
  return cleaned.replace(/\s+/g, " ").trim();
}

function mergeUniqueWords(parts: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    for (const word of trimmed.split(/\s+/)) {
      const key = word.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(word);
      }
    }
  }
  return out.join(" ");
}

function extractByArtist(query: string): {
  titlePart: string;
  artistPart: string;
} {
  const match = query.match(/^(.+?)\s+by\s+(.+)$/i);
  if (!match) {
    return { titlePart: query, artistPart: "" };
  }
  return {
    titlePart: match[1].trim(),
    artistPart: match[2].trim(),
  };
}

function hasVibeSignal(query: string): boolean {
  const normalized = normalizeForMatch(query);
  if (!normalized) return false;
  if (/\b(?:19[5-9]0s|20[0-2]0s|[5-9]0s|(?:00|10|20)s)\b/i.test(normalized)) {
    return true;
  }
  if (
    /\b(?:songs|tracks|tunes|hits|mix|vibes|radio|collection)\b$/i.test(
      normalized,
    )
  ) {
    return true;
  }
  if (VIBE_PHRASE_REGEX.test(normalized)) {
    return true;
  }
  const tokens = normalized.split(" ");
  return tokens.some((token) => VIBE_KEYWORDS.has(token));
}

function extractPlaylistCandidate(raw: string, playlistExtra: string): string {
  if (playlistExtra) return playlistExtra;
  let candidate = stripConversationalFraming(raw);
  candidate = candidate
    .replace(/\b(?:my|the|a|an|this|some)\b/gi, " ")
    .replace(/\b(?:playlist|playlists|folder|downloaded|offline|songs|music)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return candidate;
}

export function parseVoiceCommand(
  input: VoiceSearchParams = {},
): ParsedVoiceCommand {
  const rawQuery = normalizeText(input.q);
  const focus = normalizeText(input.focus).toLowerCase();
  const playlistExtra = normalizeText(input.playlist);
  const artistExtra = normalizeText(input.artist);
  const genreExtra = normalizeText(input.genre);
  const titleExtra = normalizeText(input.title);

  const combinedRaw =
    rawQuery ||
    mergeUniqueWords([titleExtra, artistExtra, playlistExtra, genreExtra]);

  const shuffle = /\b(?:shuffle|random|surprise)\b/i.test(combinedRaw);
  const prefersLocal = /\b(?:downloaded|downloads|offline|local)\b/i.test(
    combinedRaw,
  );
  const cleanQuery = stripConversationalFraming(combinedRaw);
  const normalizedRaw = normalizeForMatch(combinedRaw);
  const normalizedClean = normalizeForMatch(cleanQuery);

  // 1. Specific Playlist intent
  const isSpecialPlaylistMention =
    /\b(?:favourites?|favorites?|liked\s+songs|recently\s+added)\b/i.test(
      combinedRaw,
    );
  const isPlaylistQuery =
    focus === FOCUS_PLAYLIST ||
    playlistExtra.length > 0 ||
    /\bplaylists?\b/i.test(combinedRaw) ||
    isSpecialPlaylistMention;

  if (isPlaylistQuery) {
    const playlistName = isSpecialPlaylistMention
      ? stripConversationalFraming(combinedRaw)
      : extractPlaylistCandidate(combinedRaw, playlistExtra);
    const displayLabel = playlistName || "Playlist";
    return {
      type: "playlist",
      rawQuery: combinedRaw,
      cleanQuery,
      searchQuery: playlistName || cleanQuery,
      fallbackQuery: playlistName || cleanQuery,
      displayLabel,
      focus,
      playlistName,
      artistHint: artistExtra,
      genreHint: genreExtra,
      titleHint: titleExtra,
      shuffle,
      prefersLocal,
    };
  }

  // 2. Random / Generic Play intent
  const hasSpecificExtras = Boolean(
    titleExtra || artistExtra || genreExtra || playlistExtra,
  );
  if (
    !hasSpecificExtras &&
    (GENERIC_PLAY_QUERIES.has(normalizedRaw) ||
      GENERIC_PLAY_QUERIES.has(normalizedClean))
  ) {
    return {
      type: "random",
      rawQuery: combinedRaw,
      cleanQuery,
      searchQuery: "",
      fallbackQuery: "",
      displayLabel: shuffle ? "Shuffled Mix" : "Random Mix",
      focus,
      playlistName: "",
      artistHint: "",
      genreHint: "",
      titleHint: "",
      shuffle: true,
      prefersLocal,
    };
  }

  // 3. Theme / Mood / Language / Genre / Artist-catalog intent
  const { titlePart, artistPart } = extractByArtist(cleanQuery);
  const resolvedArtist = artistExtra || artistPart;
  const resolvedTitle = titleExtra || (artistPart ? titlePart : "");

  const isExplicitGenreOrArtistFocus =
    focus === FOCUS_GENRE ||
    Boolean(genreExtra) ||
    (focus === FOCUS_ARTIST && !resolvedTitle);

  const isVibe =
    isExplicitGenreOrArtistFocus ||
    (focus !== FOCUS_AUDIO && !titleExtra && hasVibeSignal(cleanQuery));

  if (isVibe) {
    const cleanedVibeBase =
      stripVibeConversationalFluff(cleanQuery || titleExtra) ||
      cleanQuery ||
      titleExtra;
    const vibeSearchQuery = mergeUniqueWords([
      cleanedVibeBase,
      genreExtra,
      !resolvedTitle ? resolvedArtist : "",
    ]);
    const displayLabel = vibeSearchQuery || cleanQuery || "Matching Vibe";
    return {
      type: "vibe",
      rawQuery: combinedRaw,
      cleanQuery,
      searchQuery: vibeSearchQuery,
      fallbackQuery: vibeSearchQuery,
      displayLabel,
      focus,
      playlistName: "",
      artistHint: resolvedArtist,
      genreHint: genreExtra,
      titleHint: resolvedTitle,
      shuffle,
      prefersLocal,
    };
  }

  // 4. Specific Song intent
  const songTitle = resolvedTitle || cleanQuery;
  const songSearchQuery = mergeUniqueWords([
    songTitle,
    resolvedArtist &&
    !songTitle.toLowerCase().includes(resolvedArtist.toLowerCase())
      ? resolvedArtist
      : "",
  ]);

  return {
    type: "song",
    rawQuery: combinedRaw,
    cleanQuery,
    searchQuery: songSearchQuery || cleanQuery,
    fallbackQuery: songSearchQuery || cleanQuery,
    displayLabel: songTitle || songSearchQuery || "Song",
    focus,
    playlistName: "",
    artistHint: resolvedArtist,
    genreHint: genreExtra,
    titleHint: songTitle,
    shuffle,
    prefersLocal,
  };
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const anyErr = err as { name?: string; code?: string; message?: string };
  return (
    anyErr.name === "AbortError" ||
    anyErr.name === "CanceledError" ||
    anyErr.code === "ERR_CANCELED"
  );
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error("Aborted");
    err.name = "AbortError";
    throw err;
  }
}

function filterPlayableSongs(songs: unknown): Record<string, any>[] {
  const normalized = normalizeSongs(Array.isArray(songs) ? songs : []);
  return normalized.filter((song: Record<string, any>) =>
    Boolean(song && (song.url || song.cloudUrl || song.localUrl)),
  );
}

function shuffleSongs(
  songs: Record<string, any>[],
  firstTrackId?: string,
): Record<string, any>[] {
  const copy = [...songs];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  if (firstTrackId) {
    const idx = copy.findIndex((s) => (s.id || s._id) === firstTrackId);
    if (idx > 0) {
      const [first] = copy.splice(idx, 1);
      copy.unshift(first);
    }
  }
  return copy;
}

function registerSmartVoicePagination(
  playlistId: string,
  query: string,
  initialNextPage: number | null,
  initialHasMore: boolean,
) {
  if (!initialHasMore || !initialNextPage) return;

  let nextPage: number | null = initialNextPage;
  let hasMore = Boolean(initialHasMore);
  let isFetching = false;

  const controller = {
    getHasNextPage: () => Boolean(hasMore && nextPage),
    getIsFetchingNextPage: () => isFetching,
    fetchNextPage: async () => {
      if (isFetching || !hasMore || !nextPage) return;
      isFetching = true;
      try {
        const res = await searchSongs({
          query,
          page: nextPage,
          limit: 25,
        });
        const moreSongs = filterPlayableSongs(res?.songs);
        hasMore = Boolean(res?.hasMore);
        nextPage = res?.nextPage ?? null;
        if (moreSongs.length > 0) {
          usePlayer.getState().appendToQueue(playlistId, moreSongs);
        }
      } catch (err) {
        console.warn("Voice smart queue pagination failed:", err);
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

function registerRemotePlaylistPagination({
  playlistId,
  initialCursor,
  isRandom,
  randomSeed,
}: {
  playlistId: string;
  initialCursor: string | null;
  isRandom: boolean;
  randomSeed: number | null;
}) {
  if (!playlistId || !initialCursor) return;

  let nextCursor: string | null = initialCursor;
  let isFetching = false;

  const controller = {
    getHasNextPage: () => Boolean(nextCursor),
    getIsFetchingNextPage: () => isFetching,
    fetchNextPage: async () => {
      if (isFetching || !nextCursor) return;
      isFetching = true;
      try {
        const res = await getPlaylistSongs({
          playlistId,
          limit: 50,
          pageParam: nextCursor,
          random: isRandom,
          seed: isRandom ? randomSeed : null,
        });
        const fetchedTracks = filterPlayableSongs(res?.musics);
        nextCursor = res?.nextCursor ?? null;
        if (fetchedTracks.length > 0) {
          usePlayer
            .getState()
            .appendToQueue(
              playlistId,
              fetchedTracks,
              isRandom,
              isRandom ? randomSeed : null,
            );
        }
      } catch (err) {
        console.warn("Voice playlist pagination failed:", err);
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

async function gatherAllDownloadedSongs(): Promise<Record<string, any>[]> {
  const playlists = await getDownloadedPlaylists();
  const byId = new Map<string, Record<string, any>>();
  for (const pl of playlists) {
    const songs = await getDownloadedSongs(pl.id || pl._id);
    for (const s of songs) {
      const id = String(s.id || s._id || "");
      if (id && s.localUrl && !byId.has(id)) {
        byId.set(id, { ...s, id, _id: id, isLocal: true, url: s.localUrl });
      }
    }
  }
  return Array.from(byId.values());
}

function scoreSongCandidate(
  song: Record<string, any>,
  intent: ParsedVoiceCommand,
): number {
  const title = normalizeForMatch(
    String(song.metadata?.title || song.title || ""),
  );
  const artist = normalizeForMatch(
    [
      ...(Array.isArray(song.metadata?.artists) ? song.metadata.artists : []),
      song.artist || "",
    ].join(" "),
  );

  const targetTitle = normalizeForMatch(intent.titleHint || intent.cleanQuery);
  const targetArtist = normalizeForMatch(intent.artistHint);

  let score = 0;
  if (targetTitle) {
    if (title === targetTitle) score += 120;
    else if (title.startsWith(targetTitle)) score += 80;
    else if (title.includes(targetTitle)) score += 50;
  }

  if (targetArtist) {
    if (artist.includes(targetArtist)) score += 60;
  }

  return score;
}

function orderSongResults(
  songs: Record<string, any>[],
  intent: ParsedVoiceCommand,
): Record<string, any>[] {
  if (songs.length <= 1) return songs;

  let bestIndex = 0;
  let bestScore = -1;
  songs.slice(0, 8).forEach((song, idx) => {
    const score = scoreSongCandidate(song, intent);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = idx;
    }
  });

  if (bestIndex <= 0) return songs;
  const reordered = [...songs];
  const [best] = reordered.splice(bestIndex, 1);
  reordered.unshift(best);
  return reordered;
}

function scorePlaylistMatch(
  playlistName: string,
  targetName: string,
): number {
  const cand = normalizeForMatch(playlistName);
  const target = normalizeForMatch(targetName);
  if (!cand || !target) return 0;
  if (cand === target) return 100;
  if (cand.startsWith(target)) return 80;
  if (cand.includes(target)) return 65;
  if (target.includes(cand) && cand.length >= 3) return 55;

  const targetTokens = target.split(" ").filter(Boolean);
  const candTokens = new Set(cand.split(" ").filter(Boolean));
  if (targetTokens.length === 0) return 0;

  let hits = 0;
  for (const t of targetTokens) {
    if (candTokens.has(t) || cand.includes(t)) {
      hits += 1;
    }
  }
  if (hits === 0) return 0;
  return Math.round((hits / targetTokens.length) * 50);
}

function filterLocalSongsForQuery(
  localSongs: Record<string, any>[],
  query: string,
): Record<string, any>[] {
  const normalized = normalizeForMatch(query);
  if (!normalized) return localSongs;
  const tokens = normalized.split(" ").filter((t) => t.length >= 2);
  if (tokens.length === 0) return [];

  const scored: { song: Record<string, any>; score: number }[] = [];
  for (const song of localSongs) {
    const haystack = normalizeForMatch(
      [
        song.title,
        song.artist,
        song.metadata?.title,
        ...(Array.isArray(song.metadata?.artists) ? song.metadata.artists : []),
        song.metadata?.album_or_movie,
        song.metadata?.language,
        ...(Array.isArray(song.metadata?.genre)
          ? song.metadata.genre
          : [song.metadata?.genre]),
        ...(Array.isArray(song.metadata?.moods) ? song.metadata.moods : []),
        ...(Array.isArray(song.metadata?.activities)
          ? song.metadata.activities
          : []),
      ]
        .filter(Boolean)
        .join(" "),
    );
    let hits = 0;
    for (const token of tokens) {
      if (haystack.includes(token)) hits += 1;
    }
    if (hits > 0) {
      scored.push({ song, score: hits });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.song);
}

async function startQueuePlayback({
  playlistId,
  tracks,
  track,
  isLocal = false,
  isRandomPlaylist = false,
  randomSeed = null,
}: {
  playlistId: string;
  tracks: Record<string, any>[];
  track: Record<string, any>;
  isLocal?: boolean;
  isRandomPlaylist?: boolean;
  randomSeed?: number | null;
}): Promise<boolean> {
  const trackId = String(track.id || track._id);
  return Boolean(
    await usePlayer.getState().changePlaylistAndPlay({
      playlistId,
      trackId,
      tracksOverride: tracks,
      isLocal,
      isRandomPlaylist,
      randomSeed,
    }),
  );
}

async function handleRandomIntent(
  intent: ParsedVoiceCommand,
  signal?: AbortSignal,
  onStageChange?: (stage: VoiceExecutionStage) => void,
): Promise<VoiceExecutionResult> {
  onStageChange?.("searching");
  try {
    const startAt = Math.random();
    const res = await fetchSongs({
      pageParam: { startAt },
      abortSignal: signal,
    });
    throwIfAborted(signal);

    const tracks = filterPlayableSongs(res?.musics);
    if (tracks.length > 0) {
      const existingHome = queryClient.getQueryData(["HOME"]);
      if (!existingHome) {
        queryClient.setQueryData(["HOME"], {
          pages: [res],
          pageParams: [{ startAt }],
        });
      }
      const chosen = tracks[0];
      onStageChange?.("starting");
      const started = await startQueuePlayback({
        playlistId: "HOME",
        tracks,
        track: chosen,
        isLocal: false,
        isRandomPlaylist: true,
        randomSeed: startAt,
      });
      if (started) {
        return { ok: true, intent, track: chosen, queueLength: tracks.length };
      }
    }
  } catch (err) {
    if (isAbortError(err)) {
      return {
        ok: false,
        reason: "aborted",
        intent,
        fallbackQuery: intent.fallbackQuery,
      };
    }
    console.warn("Remote random fetch failed, checking local downloads:", err);
  }

  throwIfAborted(signal);
  const localSongs = shuffleSongs(await gatherAllDownloadedSongs());
  if (localSongs.length > 0) {
    onStageChange?.("starting");
    const chosen = localSongs[0];
    const started = await startQueuePlayback({
      playlistId: "local-VOICE-RANDOM",
      tracks: localSongs,
      track: chosen,
      isLocal: true,
      isRandomPlaylist: true,
      randomSeed: Math.random(),
    });
    if (started) {
      return {
        ok: true,
        intent,
        track: chosen,
        queueLength: localSongs.length,
      };
    }
  }

  return {
    ok: false,
    reason: "no_results",
    intent,
    fallbackQuery: intent.fallbackQuery,
  };
}

const PLAYLIST_MATCH_MIN_SCORE = 30;

type PlaylistCandidate = {
  id: string;
  name: string;
  isLocalOnly: boolean;
};

function toRemotePlaylistCandidates(
  playlistsList: Record<string, any>[],
): PlaylistCandidate[] {
  const seenIds = new Set<string>();
  const out: PlaylistCandidate[] = [];
  for (const pl of playlistsList) {
    const id = String(pl?._id || pl?.id || "");
    if (!id || id === ARTISTS_PLAYLIST_ID || pl?.isArtistsFolder) continue;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    out.push({
      id,
      name: String(pl?.name || ""),
      isLocalOnly: false,
    });
  }
  return out;
}

function pickBestPlaylistCandidate(
  candidates: PlaylistCandidate[],
  normTarget: string,
): PlaylistCandidate | null {
  if (candidates.length === 0) return null;

  if (!normTarget) {
    return (
      candidates.find((c) => c.id !== FAVOURITES_PLAYLIST_ID) ||
      candidates[0] ||
      null
    );
  }

  let best: PlaylistCandidate | null = null;
  let bestScore = 0;

  for (const candidate of candidates) {
    const score = scorePlaylistMatch(candidate.name, normTarget);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return bestScore >= PLAYLIST_MATCH_MIN_SCORE ? best : null;
}

async function resolveMatchedPlaylist(
  targetName: string,
  prefersLocal: boolean,
  signal?: AbortSignal,
): Promise<PlaylistCandidate | null> {
  const normTarget = normalizeForMatch(targetName);

  // Built-in virtual playlists
  if (
    /\b(?:favourites?|favorites?|liked\s+songs|fav)\b/i.test(normTarget)
  ) {
    return {
      id: FAVOURITES_PLAYLIST_ID,
      name: "Favourites",
      isLocalOnly: false,
    };
  }
  if (/\b(?:recently\s+added|recent\s+additions)\b/i.test(normTarget)) {
    return {
      id: RECENTLY_ADDED_PLAYLIST_ID,
      name: "Recently Added",
      isLocalOnly: false,
    };
  }

  // 1. Check local downloaded playlists first
  const localPlaylists = await getDownloadedPlaylists();
  throwIfAborted(signal);

  const localCandidates: PlaylistCandidate[] = localPlaylists.map(
    (p: Record<string, any>) => ({
      id: String(p.id || p._id),
      name: String(p.name || ""),
      isLocalOnly: true,
    }),
  );

  if (prefersLocal) {
    return pickBestPlaylistCandidate(localCandidates, normTarget);
  }

  // 2. Check TanStack Query ["playlists"] cache + MMKV "playlists" before hitting the network
  const cachedRaw = queryClient.getQueryData<{
    pages?: { playlists?: Record<string, any>[] }[];
  }>(["playlists"]);
  const cachedList =
    cachedRaw?.pages?.flatMap((page) => page.playlists || []) ?? [];

  let mmkvList: Record<string, any>[] = [];
  try {
    const storedRaw = storage.getString("playlists");
    if (storedRaw) {
      const parsed = JSON.parse(storedRaw);
      if (Array.isArray(parsed)) mmkvList = parsed;
    }
  } catch (_) {}

  const cachedRemoteCandidates = toRemotePlaylistCandidates([
    ...cachedList,
    ...mmkvList,
  ]);
  const cachedPool = [...cachedRemoteCandidates, ...localCandidates];

  if (cachedPool.length > 0) {
    const cachedMatch = pickBestPlaylistCandidate(cachedPool, normTarget);
    if (cachedMatch) {
      return cachedMatch;
    }
  }

  // 3. Fallback to remote pagination only if cache was empty or had no match meeting threshold
  let fetchedPlaylists: Record<string, any>[] = [];
  try {
    let page = 1;
    let nextPage: number | null = 1;
    const fetched: Record<string, any>[] = [];
    while (nextPage && page <= 3) {
      const res = await fetchPlaylists({ pageParam: page, abortSignal: signal });
      throwIfAborted(signal);
      if (Array.isArray(res?.playlists)) {
        fetched.push(...res.playlists);
      }
      nextPage = res?.nextPage ?? null;
      page += 1;
    }
    fetchedPlaylists = fetched;
  } catch (err) {
    if (isAbortError(err)) throw err;
  }

  if (fetchedPlaylists.length === 0) {
    return null;
  }

  const fetchedRemoteCandidates = toRemotePlaylistCandidates(fetchedPlaylists);
  return pickBestPlaylistCandidate(
    [...fetchedRemoteCandidates, ...localCandidates],
    normTarget,
  );
}

async function handlePlaylistIntent(
  intent: ParsedVoiceCommand,
  signal?: AbortSignal,
  onStageChange?: (stage: VoiceExecutionStage) => void,
): Promise<VoiceExecutionResult> {
  onStageChange?.("searching");
  let matched: { id: string; name: string; isLocalOnly: boolean } | null = null;
  try {
    matched = await resolveMatchedPlaylist(
      intent.playlistName,
      intent.prefersLocal,
      signal,
    );
  } catch (err) {
    if (isAbortError(err)) {
      return {
        ok: false,
        reason: "aborted",
        intent,
        fallbackQuery: intent.fallbackQuery,
      };
    }
  }
  throwIfAborted(signal);

  if (matched) {
    const seed = intent.shuffle ? Math.random() : null;
    if (matched.isLocalOnly || intent.prefersLocal) {
      const localSongs = filterPlayableSongs(await getDownloadedSongs(matched.id));
      throwIfAborted(signal);
      if (localSongs.length > 0) {
        const tracks = intent.shuffle ? shuffleSongs(localSongs) : localSongs;
        onStageChange?.("starting");
        const started = await startQueuePlayback({
          playlistId: `local-${matched.id}`,
          tracks,
          track: tracks[0],
          isLocal: true,
          isRandomPlaylist: intent.shuffle,
          randomSeed: seed,
        });
        if (started) {
          return {
            ok: true,
            intent,
            track: tracks[0],
            queueLength: tracks.length,
          };
        }
      }
    } else {
      try {
        const res = await getPlaylistSongs({
          playlistId: matched.id,
          limit: 50,
          random: intent.shuffle,
          seed,
          signal,
        });
        throwIfAborted(signal);
        const tracks = filterPlayableSongs(res?.musics);
        if (tracks.length > 0) {
          registerRemotePlaylistPagination({
            playlistId: matched.id,
            initialCursor: res?.nextCursor ?? null,
            isRandom: intent.shuffle,
            randomSeed: seed,
          });
          onStageChange?.("starting");
          const started = await startQueuePlayback({
            playlistId: matched.id,
            tracks,
            track: tracks[0],
            isLocal: false,
            isRandomPlaylist: intent.shuffle,
            randomSeed: seed,
          });
          if (started) {
            return {
              ok: true,
              intent,
              track: tracks[0],
              queueLength: tracks.length,
            };
          }
        }
      } catch (err) {
        if (isAbortError(err)) {
          return {
            ok: false,
            reason: "aborted",
            intent,
            fallbackQuery: intent.fallbackQuery,
          };
        }
        // Fallback to offline downloaded songs for this playlist
        const localSongs = filterPlayableSongs(
          await getDownloadedSongs(matched.id),
        );
        throwIfAborted(signal);
        if (localSongs.length > 0) {
          const tracks = intent.shuffle ? shuffleSongs(localSongs) : localSongs;
          onStageChange?.("starting");
          const started = await startQueuePlayback({
            playlistId: `local-${matched.id}`,
            tracks,
            track: tracks[0],
            isLocal: true,
            isRandomPlaylist: intent.shuffle,
            randomSeed: seed,
          });
          if (started) {
            return {
              ok: true,
              intent,
              track: tracks[0],
              queueLength: tracks.length,
            };
          }
        }
      }
    }
  }

  // Fallback: if no saved playlist matched, resolve as a smart-search vibe queue
  if (intent.searchQuery.length >= 2) {
    return handleSearchIntent(
      { ...intent, type: "vibe" },
      signal,
      onStageChange,
    );
  }

  return {
    ok: false,
    reason: "no_results",
    intent,
    fallbackQuery: intent.fallbackQuery,
  };
}

async function handleSearchIntent(
  intent: ParsedVoiceCommand,
  signal?: AbortSignal,
  onStageChange?: (stage: VoiceExecutionStage) => void,
): Promise<VoiceExecutionResult> {
  onStageChange?.("searching");
  const query = intent.searchQuery.trim();
  if (!query) {
    return handleRandomIntent(
      { ...intent, type: "random" },
      signal,
      onStageChange,
    );
  }

  let networkError = false;
  try {
    const limit = intent.type === "vibe" ? 30 : 25;
    let res = await searchSongs({
      query,
      page: 1,
      limit,
      signal,
    });
    throwIfAborted(signal);

    let tracks = filterPlayableSongs(res?.songs);

    // If "<title> <artist>" missed, retry with title alone
    if (
      tracks.length === 0 &&
      intent.type === "song" &&
      intent.titleHint &&
      intent.artistHint &&
      intent.titleHint.toLowerCase() !== query.toLowerCase()
    ) {
      res = await searchSongs({
        query: intent.titleHint,
        page: 1,
        limit,
        signal,
      });
      throwIfAborted(signal);
      tracks = filterPlayableSongs(res?.songs);
    }

    if (tracks.length > 0) {
      let orderedTracks =
        intent.type === "song" ? orderSongResults(tracks, intent) : tracks;

      const seed = intent.shuffle ? Math.random() : null;
      if (intent.shuffle && intent.type === "vibe") {
        orderedTracks = shuffleSongs(orderedTracks);
      }

      const virtualId = `VOICE-${intent.type.toUpperCase()}-${query}`;
      queryClient.setQueryData([virtualId], {
        pages: [{ musics: orderedTracks, nextCursor: null }],
        pageParams: [null],
      });

      if (!intent.shuffle) {
        registerSmartVoicePagination(
          virtualId,
          query,
          res?.nextPage ?? null,
          Boolean(res?.hasMore),
        );
      }

      saveRecentSearch(intent.fallbackQuery || query);
      onStageChange?.("starting");

      const firstTrack = orderedTracks[0];
      const started = await startQueuePlayback({
        playlistId: virtualId,
        tracks: orderedTracks,
        track: firstTrack,
        isLocal: false,
        isRandomPlaylist: Boolean(intent.shuffle && intent.type === "vibe"),
        randomSeed: seed,
      });

      if (started) {
        return {
          ok: true,
          intent,
          track: firstTrack,
          queueLength: orderedTracks.length,
        };
      }
    }
  } catch (err) {
    if (isAbortError(err)) {
      return {
        ok: false,
        reason: "aborted",
        intent,
        fallbackQuery: intent.fallbackQuery,
      };
    }
    networkError = true;
    console.warn("Voice search failed:", err);
  }

  // Offline / no-remote fallback: check downloaded library
  throwIfAborted(signal);
  const localSongs = await gatherAllDownloadedSongs();
  const localMatches = filterLocalSongsForQuery(localSongs, query);
  if (localMatches.length > 0) {
    const ordered =
      intent.type === "song"
        ? orderSongResults(localMatches, intent)
        : intent.shuffle
          ? shuffleSongs(localMatches)
          : localMatches;
    onStageChange?.("starting");
    const started = await startQueuePlayback({
      playlistId: `local-VOICE-${query}`,
      tracks: ordered,
      track: ordered[0],
      isLocal: true,
      isRandomPlaylist: Boolean(intent.shuffle && intent.type === "vibe"),
      randomSeed: intent.shuffle ? Math.random() : null,
    });
    if (started) {
      return {
        ok: true,
        intent,
        track: ordered[0],
        queueLength: ordered.length,
      };
    }
  }

  return {
    ok: false,
    reason: networkError ? "error" : "no_results",
    intent,
    fallbackQuery: intent.fallbackQuery || query,
  };
}

export async function executeVoiceCommand({
  params,
  signal,
  onStageChange,
}: {
  params: VoiceSearchParams;
  signal?: AbortSignal;
  onStageChange?: (stage: VoiceExecutionStage, intent: ParsedVoiceCommand) => void;
}): Promise<VoiceExecutionResult> {
  const intent = parseVoiceCommand(params);
  const emitStage = (stage: VoiceExecutionStage) => {
    onStageChange?.(stage, intent);
  };

  emitStage("understanding");
  throwIfAborted(signal);

  switch (intent.type) {
    case "random":
      return handleRandomIntent(intent, signal, emitStage);
    case "playlist":
      return handlePlaylistIntent(intent, signal, emitStage);
    case "vibe":
    case "song":
    default:
      return handleSearchIntent(intent, signal, emitStage);
  }
}
