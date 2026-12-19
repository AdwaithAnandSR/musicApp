/**
 * Bounded Map-backed LRU cache with per-entry TTL expiration.
 * Suitable for warm serverless instances and single-process Node servers.
 */
export function createTtlLruCache({
  maxEntries = 150,
  ttlMs = 3 * 60 * 1000,
} = {}) {
  const parsedMax = Number(maxEntries);
  const limit = Number.isFinite(parsedMax) ? Math.max(0, Math.floor(parsedMax)) : 150;
  const parsedTtl = Number(ttlMs);
  const defaultTtlMs = Number.isFinite(parsedTtl) && parsedTtl > 0 ? parsedTtl : 60000;
  const cache = new Map();

  return {
    get(key) {
      if (!cache.has(key)) return undefined;
      const entry = cache.get(key);
      if (Date.now() > entry.expiresAt) {
        cache.delete(key);
        return undefined;
      }
      cache.delete(key);
      cache.set(key, entry);
      return entry.value;
    },
    set(key, value, customTtlMs) {
      if (limit <= 0) return;
      if (cache.has(key)) {
        cache.delete(key);
      } else {
        const now = Date.now();
        while (cache.size >= limit) {
          const first = cache.entries().next();
          if (first.done) break;
          const [oldestKey, oldestEntry] = first.value;
          cache.delete(oldestKey);
          if (now <= oldestEntry.expiresAt && cache.size < limit) {
            break;
          }
        }
      }
      const ttl = customTtlMs ?? defaultTtlMs;
      cache.set(key, { value, expiresAt: Date.now() + ttl });
    },
    delete(key) {
      return cache.delete(key);
    },
    deleteByPrefix(prefix) {
      let removed = 0;
      for (const key of cache.keys()) {
        if (typeof key === "string" && key.startsWith(prefix)) {
          cache.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
    clear() {
      cache.clear();
    },
    get size() {
      return cache.size;
    },
  };
}
