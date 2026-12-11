import { createContext, useContext } from "react";
import {
  Easing,
  SharedValue,
  useAnimatedScrollHandler,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

/*
 * Scroll-to-hide for the floating tab bar.
 *
 * `progress` is one shared value owned by the tab layout:
 *   0 = bar fully visible, 1 = bar fully hidden.
 *
 * Behaviour
 * - Scrolling DOWN: nothing happens for the first HIDE_THRESHOLD px, then the
 *   bar follows the finger 1:1-ish (HIDE_DISTANCE px of scroll = fully hidden).
 * - Scrolling UP: after SHOW_THRESHOLD px it comes back the same way.
 *   Any direction change resets the threshold counter.
 * - Releasing the finger snaps to fully shown / hidden so it never rests
 *   half-way. Momentum after release doesn't drag it around again.
 * - Near the top of the list the bar is always shown.
 * - Over-scroll / rubber-banding (iOS bounce, Android stretch) is ignored,
 *   so bouncing at the bottom doesn't pop the bar back in.
 *
 * React Compiler: shared values are only used through .get() / .set().
 */

export const HIDE_THRESHOLD = 36; // px of downward scroll before hiding starts
export const SHOW_THRESHOLD = 18; // px of upward scroll before showing starts
export const HIDE_DISTANCE = 110; // px of scroll (past threshold) for 0 → 1
const TOP_ZONE = 12; // within this many px of the top, always show
const SNAP_MS = 240;

const SNAP_EASING = Easing.out(Easing.cubic);

const TabBarHideContext = createContext<SharedValue<number> | null>(null);

export const TabBarHideProvider = TabBarHideContext.Provider;

export function useTabBarHideProgress() {
  const progress = useContext(TabBarHideContext);
  if (!progress) {
    throw new Error(
      "useTabBarHideProgress must be used inside the (tabs) layout's TabBarHideProvider",
    );
  }
  return progress;
}

/** Show the bar again (worklet-safe, also fine from JS). */
export function revealTabBar(progress: SharedValue<number>) {
  "worklet";
  if (progress.get() !== 0) {
    progress.set(withTiming(0, { duration: SNAP_MS, easing: SNAP_EASING }));
  }
}

/**
 * Returns an animated onScroll handler. Pass it to an Animated.ScrollView /
 * Animated.FlatList (or Animated.createAnimatedComponent(FlashList)) together
 * with scrollEventThrottle={16}.
 */
export function useTabBarScrollHandler() {
  const progress = useTabBarHideProgress();

  const lastY = useSharedValue(0);
  // Signed distance travelled in the current direction (+ down, - up).
  const travel = useSharedValue(0);
  // True between finger release and the next drag: momentum may still
  // scroll, but it no longer moves the bar (the snap already decided).
  const settled = useSharedValue(false);

  return useAnimatedScrollHandler({
    onBeginDrag: () => {
      settled.set(false);
      travel.set(0);
    },

    onScroll: (e) => {
      const maxY = Math.max(
        e.contentSize.height - e.layoutMeasurement.height,
        0,
      );
      // Clamp away bounce / over-scroll so it can't reverse the direction.
      const y = Math.min(Math.max(e.contentOffset.y, 0), maxY);
      const dy = y - lastY.get();
      lastY.set(y);

      if (y <= TOP_ZONE) {
        travel.set(0);
        revealTabBar(progress);
        return;
      }
      if (dy === 0 || settled.get()) return;

      // Accumulate in the same direction, restart on a direction change.
      const prevTravel = travel.get();
      const sameDir =
        prevTravel === 0 || Math.sign(prevTravel) === Math.sign(dy);
      const nextTravel = sameDir ? prevTravel + dy : dy;
      travel.set(nextTravel);

      const threshold = nextTravel > 0 ? HIDE_THRESHOLD : SHOW_THRESHOLD;
      const past = Math.abs(nextTravel) - threshold;
      if (past <= 0) return;

      // Only the part of this frame's delta that lies beyond the threshold
      // moves the bar, so it starts from rest instead of jumping.
      const effective = Math.sign(dy) * Math.min(Math.abs(dy), past);
      const next = Math.min(
        Math.max(progress.get() + effective / HIDE_DISTANCE, 0),
        1,
      );
      progress.set(next);
    },

    onEndDrag: () => {
      settled.set(true);

      const t = travel.get();
      const p = progress.get();
      let target: number;

      if (t > 0 && t >= HIDE_THRESHOLD)
        target = 1; // was clearly scrolling down
      else if (t < 0 && -t >= SHOW_THRESHOLD)
        target = 0; // clearly scrolling up
      else target = p > 0.5 ? 1 : 0; // short / ambiguous drag: nearest end

      if (lastY.get() <= TOP_ZONE) target = 0;

      if (p !== target) {
        progress.set(
          withTiming(target, { duration: SNAP_MS, easing: SNAP_EASING }),
        );
      }
    },
  });
}
