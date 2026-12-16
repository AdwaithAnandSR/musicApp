/**
 * Bounded Map-backed LRU cache with per-entry TTL expiration.
 * Suitable for warm serverless instances and single-process Node servers.
 */
export function createTtlLruCache({
  maxEntries = 150,
  ttlMs = 3 * 60 * 1000,
} = {}) {
  const limit = Math.max(1, Number(maxEntries) || 150);
  const defaultTtlMs = Math.max(1, Number(ttlMs) || 60000);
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
    clear() {
      cache.clear();
    },
    get size() {
      return cache.size;
    },
  };
}
