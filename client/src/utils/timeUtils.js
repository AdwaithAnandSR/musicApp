export const formatRemainingTimer = (targetTimer, now = Date.now()) => {
    if (!targetTimer) return "";
    const rem = targetTimer - now;
    if (rem <= 0) return "";

    const totalSec = Math.floor(rem / 1000);
    const mins = Math.floor(totalSec / 60);
    const hrs = Math.floor(mins / 60);

    if (hrs > 0) return `${hrs}h`;
    if (mins > 0) return `${mins}m`;
    return `${totalSec}s`;
};

export const getNextTimerTickMs = (targetTimer, now = Date.now()) => {
    if (!targetTimer) return null;
    const rem = targetTimer - now;
    if (rem <= 0) return null;

    if (rem < 60_000) {
        return 1000;
    }

    if (rem === 60_000) {
        return 1000;
    }

    const remainderPastMinute = rem % 60_000;
    return remainderPastMinute === 0 ? 60_000 : remainderPastMinute;
};
