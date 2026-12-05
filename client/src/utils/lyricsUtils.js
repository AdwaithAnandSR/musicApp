const getLyricWindow = (lyrics, index) => {
    const item = lyrics[index];
    if (!item) return null;

    let nextItem = null;
    for (let j = index + 1; j < lyrics.length; j++) {
        if (lyrics[j]) {
            nextItem = lyrics[j];
            break;
        }
    }

    const startTime = (item.start ?? 0) - 0.5;
    const endTime = nextItem
        ? (nextItem.start ?? 0) - 0.5
        : (item.end ?? startTime + 10);

    return { startTime, endTime };
};

const matchesLyricAt = (lyrics, index, currentTime) => {
    if (index < 0 || index >= lyrics.length) return false;
    const window = getLyricWindow(lyrics, index);
    if (!window) return false;
    return currentTime >= window.startTime && currentTime < window.endTime;
};

export const findActiveLyricIndex = (lyrics, currentTime, lastIndex = -1) => {
    if (!Array.isArray(lyrics) || lyrics.length === 0) return -1;
    if (typeof currentTime !== "number" || Number.isNaN(currentTime)) return -1;

    // O(1) check around lastIndex during normal sequential playback
    if (lastIndex >= 0 && lastIndex < lyrics.length) {
        if (matchesLyricAt(lyrics, lastIndex, currentTime)) {
            return lastIndex;
        }
        if (matchesLyricAt(lyrics, lastIndex + 1, currentTime)) {
            return lastIndex + 1;
        }
    }

    // Binary search fallback for seeks and initial lookup
    let low = 0;
    let high = lyrics.length - 1;
    let candidate = -1;

    while (low <= high) {
        const mid = (low + high) >> 1;
        let probe = mid;
        while (probe <= high && !lyrics[probe]) probe++;
        if (probe > high) {
            high = mid - 1;
            continue;
        }
        const startTime = (lyrics[probe].start ?? 0) - 0.5;
        if (currentTime >= startTime) {
            candidate = probe;
            low = probe + 1;
        } else {
            high = mid - 1;
        }
    }

    if (candidate !== -1 && matchesLyricAt(lyrics, candidate, currentTime)) {
        return candidate;
    }

    return -1;
};
