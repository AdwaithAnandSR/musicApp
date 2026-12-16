/**
 * Bounded Map-backed LRU cache.
 * Reading an entry promotes it to most-recently-used; inserting past maxEntries evicts the oldest key.
 */
export const createLruCache = (maxEntries) => {
    const limit = Math.max(1, Number(maxEntries) || 1);
    const cache = new Map();

    return {
        get(key) {
            if (!cache.has(key)) return undefined;
            const value = cache.get(key);
            cache.delete(key);
            cache.set(key, value);
            return value;
        },
        set(key, value) {
            if (cache.has(key)) {
                cache.delete(key);
            } else if (cache.size >= limit) {
                const first = cache.keys().next();
                if (!first.done) {
                    cache.delete(first.value);
                }
            }
            cache.set(key, value);
        },
        has(key) {
            return cache.has(key);
        },
        get size() {
            return cache.size;
        },
        clear() {
            cache.clear();
        },
    };
};
