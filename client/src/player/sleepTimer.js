import { storage } from "@services/storage.js";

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
  clearSleepTimerStorage();
};

/**
 * Syncs the persisted sleep timer label. Native Media3 owns the actual timer
 * deadline and cancellation, including while the JS process is not running.
 */
export const configureSleepTimer = (time) => {
  const isValidFuture = time != null && time > Date.now();
  if (!isValidFuture) {
    clearSleepTimerStorage();
    return null;
  }

  try {
    storage.set("widget_timer_label", formatTimerLabel(time - Date.now()));
  } catch (_) {}

  return time;
};

export const isSleepTimerExpired = (timer) =>
  timer != null && timer < Date.now();
