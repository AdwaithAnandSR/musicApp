import { MMKV } from "react-native-mmkv";

export const storage = new MMKV();

// ── Legacy keys kept for backward compat ───────────────
const safeParseJson = (raw, fallback) => {
    if (!raw) return fallback;
    try {
        return JSON.parse(raw);
    } catch {
        return fallback;
    }
};
export const playlists = safeParseJson(storage.getString("playlists"), []);
export const storedPage = storage.getNumber("storedPage");

// ── Auth token helpers ──────────────────────────────────
export const getToken = () => storage.getString("authToken") ?? null;
export const setToken = token => storage.set("authToken", token);
export const removeToken = () => storage.delete("authToken");

// ── Stored user info helpers ────────────────────────────
export const getUser = () => safeParseJson(storage.getString("user"), null);
export const setUser = user => storage.set("user", JSON.stringify(user));
export const removeUser = () => storage.delete("user");

export const getIsAuth = () => {
    return storage.getBoolean("isAuth") ?? false;
};
export const setIsAuth = v => storage.set("isAuth", v);

// ── Smart Queue preference ──────────────────────────────
const SMART_QUEUE_STORAGE_KEY = "smart_queue_enabled";

export const getSmartQueueEnabled = () => {
    try {
        return storage.getBoolean(SMART_QUEUE_STORAGE_KEY) ?? false;
    } catch (_e) {
        return false;
    }
};

export const setSmartQueueEnabled = (enabled) => {
    try {
        storage.set(SMART_QUEUE_STORAGE_KEY, Boolean(enabled));
    } catch (e) {
        console.warn("Failed to save smart queue preference:", e);
    }
};

// ── Recent Smart Searches ───────────────────────────────
const RECENT_SEARCHES_KEY = "recent_smart_searches";
const MAX_RECENT_SEARCHES = 8;

export const getRecentSearches = () => {
    try {
        const raw = storage.getString(RECENT_SEARCHES_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed)
            ? parsed.filter((item) => typeof item === "string" && item.trim().length >= 2)
            : [];
    } catch (_e) {
        return [];
    }
};

export const saveRecentSearch = (query) => {
    const cleaned = typeof query === "string" ? query.trim() : "";
    if (cleaned.length < 2) return getRecentSearches();

    try {
        const existing = getRecentSearches().filter(
            (item) => item.toLowerCase() !== cleaned.toLowerCase(),
        );
        const next = [cleaned, ...existing].slice(0, MAX_RECENT_SEARCHES);
        storage.set(RECENT_SEARCHES_KEY, JSON.stringify(next));
        return next;
    } catch (_e) {
        return [];
    }
};

export const removeRecentSearch = (query) => {
    const target = typeof query === "string" ? query.trim().toLowerCase() : "";
    if (!target) return getRecentSearches();

    try {
        const next = getRecentSearches().filter(
            (item) => item.toLowerCase() !== target,
        );
        storage.set(RECENT_SEARCHES_KEY, JSON.stringify(next));
        return next;
    } catch (_e) {
        return [];
    }
};

export const clearRecentSearches = () => {
    try {
        storage.delete(RECENT_SEARCHES_KEY);
    } catch (e) {
        console.warn("Failed to clear recent searches:", e);
    }
    return [];
};

// ── Last Playback Session ──────────────────────────────────
export const saveLastPlaybackSession = session => {
    try {
        storage.set("last_playback_session", JSON.stringify(session));
    } catch (e) {
        console.warn("Failed to save last playback session:", e);
    }
};

export const getLastPlaybackSession = () => {
    try {
        const raw = storage.getString("last_playback_session");
        return raw ? JSON.parse(raw) : null;
    } catch (_e) {
        return null;
    }
};

export const clearLastPlaybackSession = () => {
    try {
        storage.delete("last_playback_session");
    } catch (e) {
        console.warn("Failed to clear last playback session:", e);
    }
};

// ── Storage health ──────────────────────────────────────
const MMKV_TRIM_THRESHOLD_BYTES = 20 * 1024 * 1024;
const size = storage.size;
console.log(
    `current storage size (mmkv): ${(size / (1024 * 1024)).toFixed(2)} mb`
);

if (size > MMKV_TRIM_THRESHOLD_BYTES) {
    storage.delete("HOME");
    storage.trim();
}
