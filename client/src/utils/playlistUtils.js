export const normalizeSong = (song) => {
    if (!song || typeof song !== "object") return song;
    const songId = song._id || song.id;
    const artwork = song.cover || song.artwork;
    if (
        song.id === songId &&
        song._id === songId &&
        song.artwork === artwork &&
        song.cover === artwork
    ) {
        return song;
    }
    return {
        ...song,
        id: songId,
        _id: songId,
        artwork,
        cover: artwork,
    };
};

export const normalizeSongs = (list) =>
    Array.isArray(list) ? list.map(normalizeSong) : [];

export const formatTrackDuration = (seconds) => {
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
        return "";
    }
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? `0${secs}` : secs}`;
};

export const formatTrackSubtitle = (track) => {
    if (!track || typeof track !== "object") return "";
    const metaArtists = Array.isArray(track?.metadata?.artists)
        ? track.metadata.artists.filter(Boolean)
        : [];
    const artistText =
        metaArtists.length > 0
            ? metaArtists.join(", ")
            : typeof track?.artist === "string" &&
                track.artist.trim() &&
                track.artist.trim().toLowerCase() !== "unknown"
              ? track.artist.trim()
              : "";
    const rawAlbum =
        track?.metadata?.album_or_movie ||
        track?.album_or_movie ||
        track?.album ||
        track?.albumTitle ||
        "";
    const albumText = typeof rawAlbum === "string" ? rawAlbum.trim() : "";

    if (
        artistText &&
        albumText &&
        albumText.toLowerCase() !== artistText.toLowerCase()
    ) {
        return `${artistText} · ${albumText}`;
    }
    return artistText || albumText;
};

export const formatHeaderTotalLabel = (total) => {
    if (typeof total === "number" && Number.isFinite(total)) {
        if (total <= 0) return null;
        return `${total} ${total === 1 ? "song" : "songs"}`;
    }
    if (typeof total === "string") {
        const trimmed = total.trim();
        return trimmed.length > 0 ? trimmed : null;
    }
    return null;
};

export const filterAddablePlaylists = (queryClient) => {
    const playlists =
        queryClient
            ?.getQueryData(["playlists"])
            ?.pages?.flatMap((page) => page.playlists || []) || [];

    return playlists.filter((item) => {
        const name = item?.name?.toLowerCase()?.trim();
        const id = (item?._id || item?.id || "").toString().toLowerCase();
        return (
            name !== "recently added" &&
            name !== "recently-added" &&
            name !== "recentlyadded" &&
            id !== "recently-added" &&
            id !== "recently_added" &&
            id !== "recentlyadded"
        );
    });
};

export const getRecentlyAddedHeaderLabel = (dateString, now = new Date()) => {
    if (!dateString) return null;
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return null;

    const today = new Date(now);
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);

    const isSameDate = (d1, d2) =>
        d1.getFullYear() === d2.getFullYear() &&
        d1.getMonth() === d2.getMonth() &&
        d1.getDate() === d2.getDate();

    if (isSameDate(date, today)) return "Today";
    if (isSameDate(date, yesterday)) return "Yesterday";
    return date.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
    });
};

const LOCAL_SYNONYM_GROUPS = [
    ["driving", "drive", "roadtrip", "road trip", "long drive", "commute", "cruise", "cruising", "highway", "car"],
    ["devotional", "spiritual", "bhakti", "prayer", "meditation", "yoga", "sacred", "hindu", "bhajan", "aarti", "keerthanam", "mantra", "ayyappa", "christian", "islamic", "mappila", "worship", "gospel"],
    ["lofi", "lo fi", "slowed", "reverb", "slowed reverb", "chillhop", "chill", "mellow", "calm"],
    ["sleeping", "sleep", "bedtime", "lullaby", "nap", "calm", "peaceful", "soothing", "serene"],
    ["night", "late night", "midnight", "nocturnal", "dreamy", "mellow"],
    ["morning", "sunrise", "dawn", "wake up", "uplifting", "fresh", "cheerful"],
    ["evening", "sunset", "dusk", "twilight", "mellow", "warm", "nostalgic"],
    ["romantic", "romance", "love", "crush", "date night", "tender", "sweet"],
    ["sad", "heartbreak", "breakup", "lonely", "melancholy", "melancholic", "emotional", "sorrow", "longing"],
    ["happy", "joy", "joyful", "cheerful", "feel good", "uplifting", "positive", "upbeat"],
    ["chill", "chilling", "relax", "relaxing", "calm", "peaceful", "soothing", "mellow", "laid back"],
    ["party", "dance", "dancing", "club", "clubbing", "dj", "celebration", "festive", "groove", "groovy", "upbeat"],
    ["workout", "gym", "exercise", "running", "jogging", "cardio", "fitness", "energetic", "powerful", "fast"],
    ["study", "studying", "focus", "coding", "reading", "concentration", "calm", "instrumental"],
    ["rain", "rainy", "rainy day", "monsoon", "storm", "cozy", "coffee", "nostalgic"],
    ["nostalgic", "nostalgia", "memories", "bittersweet", "classic", "classics", "retro", "vintage", "evergreen", "golden", "oldies"],
    ["malayalam", "mollywood", "mallu"],
    ["tamil", "kollywood"],
    ["hindi", "bollywood"],
    ["telugu", "tollywood"],
    ["kannada", "sandalwood"],
    ["bengali", "bangla"],
];

const LOCAL_SYNONYM_MAP = (() => {
    const map = new Map();
    for (const group of LOCAL_SYNONYM_GROUPS) {
        for (const term of group) {
            let set = map.get(term);
            if (!set) {
                set = new Set();
                map.set(term, set);
            }
            for (const other of group) {
                if (other !== term) set.add(other);
            }
        }
    }
    return map;
})();

const LOCAL_FILLER_TOKENS = new Set([
    "song",
    "songs",
    "music",
    "track",
    "tracks",
    "hit",
    "hits",
    "tune",
    "tunes",
    "some",
    "any",
    "good",
    "best",
    "top",
    "nice",
    "play",
]);

const MULTIWORD_SYNONYM_PHRASES = [
    "road trip",
    "long drive",
    "late night",
    "wake up",
    "date night",
    "feel good",
    "laid back",
    "rainy day",
    "slowed reverb",
    "lo fi",
];

function normalizeLocalSearchText(value) {
    if (value == null) return "";
    return String(value)
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function toLocalPhoneticToken(token) {
    if (!token || !/[a-z]/.test(token)) return token;
    return token
        .replace(/aa/g, "a")
        .replace(/(?:ee|ea)/g, "i")
        .replace(/oo/g, "u")
        .replace(/dh/g, "d")
        .replace(/th/g, "t")
        .replace(/bh/g, "b")
        .replace(/ph/g, "f")
        .replace(/sh/g, "s")
        .replace(/w/g, "v")
        .replace(/([a-z])\1+/g, "$1");
}

function toPhoneticVariantsText(normalizedText) {
    if (!normalizedText) return "";
    const tokens = normalizedText.split(" ").filter(Boolean);
    const out = [...tokens];
    const seen = new Set(tokens);
    const pushUnique = (val) => {
        if (val && !seen.has(val)) {
            seen.add(val);
            out.push(val);
        }
    };

    for (let i = 0; i < tokens.length; i += 1) {
        if (/^[a-z]$/.test(tokens[i])) {
            let j = i;
            let initials = "";
            while (j < tokens.length && j - i < 3 && /^[a-z]$/.test(tokens[j])) {
                initials += tokens[j];
                j += 1;
            }
            if (initials.length >= 2) pushUnique(initials);
            i = j - 1;
        }
    }

    for (const tok of tokens) {
        pushUnique(toLocalPhoneticToken(tok));
    }
    return out.join(" ");
}

function containsWholeTerm(paddedHaystack, term) {
    return Boolean(term && paddedHaystack.includes(` ${term} `));
}

function extractQueryConcepts(cleanQuery) {
    const normalized = normalizeLocalSearchText(cleanQuery);
    if (!normalized) return { normalized: "", phonetic: "", concepts: [] };

    const concepts = [];
    let remaining = ` ${normalized} `;

    for (const phrase of MULTIWORD_SYNONYM_PHRASES) {
        if (remaining.includes(` ${phrase} `)) {
            concepts.push(phrase);
            remaining = remaining.replace(` ${phrase} `, " ");
        }
    }

    const rawTokens = remaining.trim().split(/\s+/).filter(Boolean);
    const meaningful = rawTokens.filter((t) => !LOCAL_FILLER_TOKENS.has(t));
    const sourceTokens = meaningful.length > 0 ? meaningful : normalized.split(" ").filter(Boolean);

    const minLen = sourceTokens.length === 1 ? 1 : 2;
    const filtered = sourceTokens.filter((t) => t.length >= minLen);
    const finalTokens = filtered.length > 0 ? filtered : sourceTokens;

    for (const tok of finalTokens) {
        if (!concepts.includes(tok)) {
            concepts.push(tok);
        }
    }

    return {
        normalized,
        phonetic: toPhoneticVariantsText(normalized),
        concepts,
    };
}

/**
 * Shared local/offline song matcher used by playlist filters, offline Search fallback,
 * and voice offline search. Matches titles, artists, albums, moods, activities, languages,
 * Romanized Indic phonetic transliteration variants, and vibe/theme synonyms.
 */
export const filterSongsByQuery = (songs, cleanQuery) => {
    if (!Array.isArray(songs)) return [];
    const { normalized, phonetic, concepts } = extractQueryConcepts(cleanQuery);
    if (!normalized || concepts.length === 0) return songs;

    const singleConcept = concepts.length === 1 ? concepts[0] : "";
    const scored = [];

    for (let idx = 0; idx < songs.length; idx += 1) {
        const song = songs[idx];
        if (!song || typeof song !== "object") continue;

        const titleNorm = normalizeLocalSearchText(
            [song.title, song.metadata?.title, song.metadata?.original_title]
                .filter(Boolean)
                .join(" "),
        );
        const artistNorm = normalizeLocalSearchText(
            [
                song.artist,
                ...(Array.isArray(song.metadata?.artists) ? song.metadata.artists : []),
                ...(Array.isArray(song.metadata?.composers) ? song.metadata.composers : []),
            ]
                .filter((v) => typeof v === "string" && v.trim().toLowerCase() !== "unknown")
                .join(" "),
        );
        const albumNorm = normalizeLocalSearchText(
            [
                song.metadata?.album_or_movie,
                song.album_or_movie,
                song.album,
                song.albumTitle,
            ]
                .filter(Boolean)
                .join(" "),
        );
        const metaNorm = normalizeLocalSearchText(
            [
                ...(Array.isArray(song.metadata?.moods) ? song.metadata.moods : []),
                ...(Array.isArray(song.metadata?.activities) ? song.metadata.activities : []),
                song.metadata?.language,
                song.lang,
                song.metadata?.genre,
                ...(Array.isArray(song.metadata?.sub_genres) ? song.metadata.sub_genres : []),
                ...(Array.isArray(song.metadata?.vibe_descriptors) ? song.metadata.vibe_descriptors : []),
                ...(Array.isArray(song.metadata?.lyrical_themes) ? song.metadata.lyrical_themes : []),
                song.metadata?.track_type,
            ]
                .filter(Boolean)
                .join(" "),
        );

        const titlePhonetic = toPhoneticVariantsText(titleNorm);
        const artistPhonetic = toPhoneticVariantsText(artistNorm);
        const albumPhonetic = toPhoneticVariantsText(albumNorm);
        const combinedPadded = ` ${[titleNorm, artistNorm, albumNorm, metaNorm].filter(Boolean).join(" ")} `;

        let score = 0;
        let matchedConcepts = 0;

        if (titleNorm === normalized) score += 60;
        else if (titleNorm.includes(normalized)) score += 35;
        else if (artistNorm.includes(normalized)) score += 26;
        else if (albumNorm.includes(normalized)) score += 22;
        else if (phonetic && titlePhonetic.includes(phonetic)) score += 24;

        for (const concept of concepts) {
            const conceptPhonetic = toLocalPhoneticToken(concept);
            let conceptScore = 0;

            if (titleNorm.includes(concept)) conceptScore = Math.max(conceptScore, 22);
            if (artistNorm.includes(concept)) conceptScore = Math.max(conceptScore, 16);
            if (albumNorm.includes(concept)) conceptScore = Math.max(conceptScore, 14);
            if (metaNorm.includes(concept)) conceptScore = Math.max(conceptScore, 12);

            if (conceptPhonetic.length >= 2) {
                if (titlePhonetic.includes(conceptPhonetic)) {
                    conceptScore = Math.max(conceptScore, 14);
                } else if (artistPhonetic.includes(conceptPhonetic)) {
                    conceptScore = Math.max(conceptScore, 10);
                } else if (albumPhonetic.includes(conceptPhonetic)) {
                    conceptScore = Math.max(conceptScore, 8);
                }
            }

            const synonyms = LOCAL_SYNONYM_MAP.get(concept);
            if (synonyms) {
                for (const syn of synonyms) {
                    if (containsWholeTerm(combinedPadded, syn)) {
                        conceptScore = Math.max(conceptScore, 7);
                        break;
                    }
                }
            }

            // Avoid matching tiny 1-char tokens inside multi-concept synonyms unless directly present
            if (conceptScore === 0 && singleConcept && combinedPadded.includes(singleConcept)) {
                conceptScore = 10;
            }

            if (conceptScore > 0) {
                matchedConcepts += 1;
                score += conceptScore;
            }
        }

        if (matchedConcepts > 0) {
            scored.push({ song, matchedConcepts, score, idx });
        }
    }

    scored.sort((a, b) => {
        if (b.matchedConcepts !== a.matchedConcepts) {
            return b.matchedConcepts - a.matchedConcepts;
        }
        if (b.score !== a.score) {
            return b.score - a.score;
        }
        return a.idx - b.idx;
    });

    return scored.map((entry) => entry.song);
};

/**
 * Collects unique playable downloaded songs across all offline playlists.
 */
export const collectDownloadedSongs = async (
    getDownloadedPlaylists,
    getDownloadedSongs,
    { markIsLocal = true } = {},
) => {
    if (
        typeof getDownloadedPlaylists !== "function" ||
        typeof getDownloadedSongs !== "function"
    ) {
        return [];
    }

    const playlists = await getDownloadedPlaylists();
    const byId = new Map();

    for (const pl of Array.isArray(playlists) ? playlists : []) {
        const songs = await getDownloadedSongs(pl.id || pl._id);
        for (const s of Array.isArray(songs) ? songs : []) {
            const id = String(s?.id || s?._id || "");
            if (id && s?.localUrl && !byId.has(id)) {
                byId.set(id, {
                    ...s,
                    id,
                    _id: id,
                    isLocal: markIsLocal,
                    localUrl: s.localUrl,
                    url: s.localUrl,
                });
            }
        }
    }

    return Array.from(byId.values());
};

export const peekNext = (state) => {
    if (!state) return null;
    const {
        repeatMode,
        playNextQueue = [],
        smartQueueEnabled = false,
        smartNextTrack = null,
        currentTrackIndex = -1,
        queue = [],
        isPlayingFromPlayNext = false,
    } = state;

    if (repeatMode === "one") return null;
    if (Array.isArray(playNextQueue) && playNextQueue.length > 0) {
        return playNextQueue[0] ?? null;
    }
    if (smartQueueEnabled && smartNextTrack) {
        return smartNextTrack;
    }
    if (currentTrackIndex >= 0 && currentTrackIndex + 1 < queue.length) {
        return queue[currentTrackIndex + 1] ?? null;
    }
    if (
        repeatMode === "queue" &&
        (queue.length > 1 || (isPlayingFromPlayNext && queue.length > 0))
    ) {
        return queue[0] ?? null;
    }
    return null;
};

export const getAdjacentTracks = (state) => {
    if (!state) {
        return {
            nextTrack: null,
            prevTrack: null,
            canGoNext: false,
            canGoPrev: false,
        };
    }

    const {
        repeatMode,
        currentTrackIndex,
        queue = [],
        smartHistory = [],
        currentPlaylistId,
        playlistControllers = {},
        isPlayingFromPlayNext = false,
    } = state;

    const nextTrack = peekNext(state);

    let prevTrack = null;
    if (repeatMode !== "one") {
        if (isPlayingFromPlayNext) {
            if (Array.isArray(smartHistory) && smartHistory.length > 0) {
                prevTrack = smartHistory[smartHistory.length - 1] ?? null;
            } else if (
                currentTrackIndex >= 0 &&
                currentTrackIndex < queue.length
            ) {
                prevTrack = queue[currentTrackIndex] ?? null;
            }
        } else if (currentTrackIndex - 1 >= 0) {
            prevTrack = queue[currentTrackIndex - 1] ?? null;
        } else if (repeatMode === "queue" && queue.length > 1) {
            prevTrack = queue[queue.length - 1] ?? null;
        }
    }

    const hasNextPage = Boolean(
        currentPlaylistId &&
        playlistControllers[currentPlaylistId]?.getHasNextPage?.(),
    );

    return {
        nextTrack,
        prevTrack,
        canGoNext: Boolean(nextTrack) || (repeatMode !== "one" && hasNextPage),
        canGoPrev: Boolean(prevTrack),
    };
};
