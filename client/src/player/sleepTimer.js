import { storage } from "@services/storage.js";

let playerTimerTimeout = null;

export const formatTimerLabel = (remainingMs) => {
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / (60 * 1000)));
  if (totalMinutes >= 60) {
    const hours = Math.round(totalMinutes / 60);
    return `${hours} hr`;
  }
  return `${totalMinutes} min`;
};

export const clearSleepTimerStorage = () => {
  try {
    storage.set("widget_timer_index", -1);
    storage.delete("widget_timer_label");
  } catch (_) {}
};

export const clearSleepTimerHandle = () => {
  if (playerTimerTimeout) {
    clearTimeout(playerTimerTimeout);
    playerTimerTimeout = null;
  }
  clearSleepTimerStorage();
};

/**
 * Schedules or cancels the sleep timer and syncs widget_timer_label in MMKV.
 * Returns the normalized target timestamp (or null if cleared/expired).
 */
export const configureSleepTimer = (time, onExpire) => {
  if (playerTimerTimeout) {
    clearTimeout(playerTimerTimeout);
    playerTimerTimeout = null;
  }

  const isValidFuture = time != null && time > Date.now();
  if (!isValidFuture) {
    clearSleepTimerStorage();
    return null;
  }

  const delay = time - Date.now();
  playerTimerTimeout = setTimeout(() => {
    playerTimerTimeout = null;
    clearSleepTimerStorage();
    onExpire?.();
  }, delay);

  try {
    storage.set("widget_timer_label", formatTimerLabel(delay));
  } catch (_) {}

  return time;
};

export const isSleepTimerExpired = (timer) =>
  timer != null && timer < Date.now();
