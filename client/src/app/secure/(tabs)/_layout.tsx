import React, { useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  PressableProps,
  StyleSheet,
  View,
  AppState,
} from "react-native";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import {
  Tabs,
  TabSlot,
  TabList,
  TabTrigger,
  TabTriggerSlotProps,
} from "expo-router/ui";
import { BlurView, BlurTargetView } from "expo-blur";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import MaterialIcons from "@react-native-vector-icons/material-icons/static";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  SharedValue,
  interpolate,
  interpolateColor,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { useAppStatus } from "@store/appState.store.js";
import TrackControllerMinView from "../../../components/TrackControllerMinView.jsx";
import { SeasonalSkiaBackground } from "@components/SeasonalSkiaBackground";

import {
  TabBarHideProvider,
  revealTabBar,
} from "../../../hooks/useTabBarScroll";

/*
 * Glass strategy
 * - iOS 26+ (build made with Xcode 26): real native Liquid Glass via
 *   expo-glass-effect, for both the bar and the moving selection pill.
 * - Everything else: expo-blur. On Android the blur needs a BlurTargetView
 *   around the content that sits behind the bar (see `blurTargetRef`).
 *
 * React Compiler note: shared values are only touched through `.get()` /
 * `.set()` (never `.value`).
 */

const NATIVE_GLASS =
  Platform.OS === "ios" &&
  isLiquidGlassAvailable() &&
  isGlassEffectAPIAvailable();

type MaterialIconName = React.ComponentProps<typeof MaterialIcons>["name"];

interface TabConfig {
  name: string;
  href: Href;
  label: string;
  icon: MaterialIconName;
}

interface GlassTabButtonProps extends TabTriggerSlotProps {
  icon: MaterialIconName;
  label: string;
  index: number;
  onFocused: (index: number) => void;
  // Long-press on the CURRENT tab (used to bring the mini player back)
  onLongPressFocused: () => void;
  // Shared motion state (owned by Layout)
  pillX: SharedValue<number>;
  tabWidth: SharedValue<number>;
  activeIndex: SharedValue<number>;
  didDrag: SharedValue<boolean>;
}

export const BAR_HEIGHT = 64;
const BAR_PADDING = 5;
const PILL_RADIUS = (BAR_HEIGHT - BAR_PADDING * 2) / 2;
const PILL_PRESSED_SCALE = 0.45; // pill grows by 45% while touched / dragged
const DRAG_ACTIVATION_PX = 8;

// Icon animation. The glyph is always RENDERED at the active size and scaled
// down when idle, so it stays crisp and the size animates on the UI thread
// (animating the `size` prop would re-render React on every frame).
const ICON_SIZE_IDLE = 22;
const ICON_SIZE_ACTIVE = 30;
const ICON_IDLE_SCALE = ICON_SIZE_IDLE / ICON_SIZE_ACTIVE;
const ICON_COLOR_IDLE = "#FFFFFF";
const ICON_COLOR_ACTIVE = "#ffcc88";

// Mini player auto-hide
const MINI_IDLE_MS = 10000; // no touch anywhere in the app for this long → drip away

// Scroll-to-hide: extra px pushed past the screen edge so the bar's shadow /
// glass edge is fully gone, and how far the mini player follows it down
// (BAR_HEIGHT = it settles into the bar's old slot).
const BAR_HIDE_OVERSHOOT = 24;
const MINI_FOLLOW_DISTANCE = BAR_HEIGHT;

// Settling spring (pill glides to a tab)
const SPRING_CONFIG = {
  damping: 20,
  stiffness: 240,
  mass: 0.75,
};

// Tighter spring used while the finger is dragging (liquid lag, no overshoot)
const FOLLOW_SPRING = {
  damping: 28,
  stiffness: 420,
  mass: 0.6,
};

// Spring for the "lift" (press / drag) of the pill
const LIFT_SPRING = {
  damping: 16,
  stiffness: 260,
  mass: 0.8,
};

const PRESS_SPRING = {
  damping: 18,
  stiffness: 320,
};

/**
 * 1 when the glass pill is exactly under tab `index`, fading to 0 one tab
 * away. Follows the pill live, so it works while sliding too.
 */
function tabProgress(
  pillX: number,
  tabWidth: number,
  activeIndex: number,
  index: number,
) {
  "worklet";
  if (tabWidth > 0) {
    return interpolate(
      Math.abs(pillX - index * tabWidth),
      [0, tabWidth],
      [1, 0],
      Extrapolation.CLAMP,
    );
  }
  // before the first layout
  return activeIndex === index ? 1 : 0;
}

const GlassTabButton = React.forwardRef<
  React.ComponentRef<typeof Pressable>,
  GlassTabButtonProps
>(
  (
    {
      icon,
      // label is intentionally unused (icon-only bar) but destructured so it
      // doesn't get spread onto the Pressable
      label: _label,
      isFocused,
      index,
      onFocused,
      onLongPressFocused,
      pillX,
      tabWidth,
      activeIndex,
      didDrag,
      onPress,
      onPressIn,
      onPressOut,
      ...props
    },
    ref,
  ) => {
    const pressed = useSharedValue(0);
    const pressScale = useSharedValue(1);

    useEffect(() => {
      if (isFocused) {
        onFocused(index);
      }
    }, [isFocused, index, onFocused]);

    // Spring runs only when `pressed` changes (not on every pillX frame).
    // A reaction (instead of useDerivedValue) never evaluates on the JS
    // thread during render, so it can't trigger Reanimated's strict warning.
    useAnimatedReaction(
      () => pressed.get(),
      (isPressed) => {
        pressScale.set(withSpring(isPressed ? 0.92 : 1, PRESS_SPRING));
      },
    );

    // Size + dimming: icon grows from idle → active size as the pill arrives.
    const contentAnimStyle = useAnimatedStyle(() => {
      const p = tabProgress(
        pillX.get(),
        tabWidth.get(),
        activeIndex.get(),
        index,
      );
      const sizeScale = ICON_IDLE_SCALE + (1 - ICON_IDLE_SCALE) * p;

      return {
        opacity: 0.56 + 0.44 * p,
        transform: [{ scale: pressScale.get() * sizeScale }],
      };
    });

    // Color: an accent-colored copy of the icon is cross-faded in on top of
    // the white one. The white icon stays opaque underneath, so mid-slide the
    // color blends white → accent with no dip in brightness.
    const activeIconStyle = useAnimatedStyle(() => ({
      opacity: tabProgress(
        pillX.get(),
        tabWidth.get(),
        activeIndex.get(),
        index,
      ),
    }));

    const handlePressIn: PressableProps["onPressIn"] = (e) => {
      pressed.set(1);
      onPressIn?.(e);
    };

    const handlePressOut: PressableProps["onPressOut"] = (e) => {
      pressed.set(0);
      onPressOut?.(e);
    };

    const handlePress: PressableProps["onPress"] = (e) => {
      // A slide gesture already selected a tab on release; don't let the
      // Pressable also fire for the tab the finger originally touched.
      if (didDrag.get()) return;
      onPress?.(e);
    };

    // Pressable skips `onPress` once `onLongPress` fires, so a long press on
    // a tab that is NOT current still has to navigate, like a normal tap.
    const handleLongPress: PressableProps["onLongPress"] = (e) => {
      if (didDrag.get()) return;
      if (isFocused) {
        onLongPressFocused();
      } else {
        onPress?.(e);
      }
    };

    return (
      <Pressable
        ref={ref}
        {...props}
        onPress={handlePress}
        onLongPress={handleLongPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={styles.tabButton}
      >
        <Animated.View style={[styles.tabContent, contentAnimStyle]}>
          <MaterialIcons
            name={icon}
            size={ICON_SIZE_ACTIVE}
            color={ICON_COLOR_IDLE}
          />
          <Animated.View
            pointerEvents="none"
            style={[styles.iconOverlay, activeIconStyle]}
          >
            <MaterialIcons
              name={icon}
              size={ICON_SIZE_ACTIVE}
              color={ICON_COLOR_ACTIVE}
            />
          </Animated.View>
        </Animated.View>
      </Pressable>
    );
  },
);

GlassTabButton.displayName = "GlassTabButton";

const Layout = () => {
  const isAdmin = useAppStatus((state) => state.user?.role === "admin");
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const bottomOffset = Math.max(insets.bottom, 8);

  const [rowWidth, setRowWidth] = useState(0);
  const [inBackground, setInBackground] = useState(false);

  // Android blur samples whatever is inside this view (the screens).
  const blurTargetRef = useRef<React.ComponentRef<typeof View> | null>(null);

  // --- Mini player auto-hide ---
  const [miniHidden, setMiniHidden] = useState(false);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const lastActivityRef = useRef(0);
  const miniProgress = useSharedValue(1); // 0 = shown, 1 = dripped into the bar

  // --- Motion state (shared between UI-thread gesture + animated styles) ---
  const activeIndex = useSharedValue(0); // tab that is actually focused
  const pillX = useSharedValue(0); // current x of the glass pill
  const tabWidth = useSharedValue(0);
  const tabCount = useSharedValue(0);
  const pressed = useSharedValue(0); // finger is on the pill / dragging
  const lift = useSharedValue(0); // springy 0 → 1 version of `pressed`
  const isDragging = useSharedValue(false);
  const didDrag = useSharedValue(false); // true after a slide, until next touch-down

  // --- Scroll-to-hide (0 = visible, 1 = hidden). Written by screens through
  // useTabBarScrollHandler(), read here for the bar + mini player transforms.
  const barHide = useSharedValue(0);

  // Verify exact filename casing inside client/src/app/secure/(tabs)/
  const tabs: TabConfig[] = [
    { name: "Home", href: "/secure/Home", label: "Home", icon: "music-note" },
    {
      name: "Search",
      href: "/secure/search" as Href,
      label: "Search",
      icon: "search",
    },
    {
      name: "playlists",
      href: "/secure/playlists" as Href,
      label: "Library",
      icon: "queue-music",
    },
  ];

  if (isAdmin) {
    tabs.push({
      name: "AdminPanel",
      href: "/secure/AdminPanel",
      label: "Admin",
      icon: "admin-panel-settings",
    });
  }

  const handleFocused = (index: number) => {
    activeIndex.set(index);
  };

  // Any touch anywhere inside this layout (screens, bar, mini player) counts
  // as activity. Only writes a ref, so it never re-renders.
  const markActive = () => {
    lastActivityRef.current = Date.now();
  };

  const showMini = () => {
    markActive();
    setMiniHidden(false);
  };

  // Idle watcher: while the mini player is visible, wait until MINI_IDLE_MS
  // have passed since the last touch, then hide it. Re-arms itself for the
  // remaining time if the user touched something in between.
  useEffect(() => {
    if (miniHidden || inBackground) return; // changed

    lastActivityRef.current = Date.now();
    let timeoutId: ReturnType<typeof setTimeout>;

    const check = () => {
      const idleFor = Date.now() - lastActivityRef.current;
      if (idleFor >= MINI_IDLE_MS) {
        setMiniHidden(true);
      } else {
        timeoutId = setTimeout(check, MINI_IDLE_MS - idleFor);
      }
    };

    timeoutId = setTimeout(check, MINI_IDLE_MS);
    return () => clearTimeout(timeoutId);
  }, [miniHidden, inBackground]);

  // Drip in (hide) = accelerate like a falling drop; reverse = decelerate out.
  useEffect(() => {
    if (inBackground) {
      miniProgress.set(1); // snap to hidden, unseen
      return;
    }
    miniProgress.set(withSpring(miniHidden ? 1 : 0));
  }, [miniHidden, inBackground, miniProgress]);

  // Keep tab geometry in shared values (re-runs when admin tab appears/disappears)
  useEffect(() => {
    tabCount.set(tabs.length);
    tabWidth.set(tabs.length > 0 && rowWidth > 0 ? rowWidth / tabs.length : 0);
  }, [rowWidth, tabs.length, tabCount, tabWidth]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        setInBackground(true);
        setMiniHidden(false);
      } else if (next === "active") {
        setInBackground(false);
      }
    });

    return () => sub.remove();
  }, []);

  // Settle the pill on the focused tab whenever focus / geometry changes
  // (but never fight the finger while dragging).
  useAnimatedReaction(
    () => ({ index: activeIndex.get(), width: tabWidth.get() }),
    (cur, prev) => {
      if (isDragging.get()) return;
      const target = cur.index * cur.width;
      if (!prev || prev.width !== cur.width) {
        // first layout or resize: snap, don't animate from 0
        pillX.set(target);
      } else {
        pillX.set(withSpring(target, SPRING_CONFIG));
      }
    },
  );

  // Switching tabs always brings the bar back (the new screen has its own
  // scroll position, so a hidden bar there would feel broken).
  useAnimatedReaction(
    () => activeIndex.get(),
    (cur, prev) => {
      if (prev !== null && cur !== prev) revealTabBar(barHide);
    },
  );

  // 0 → 1 while the pill is touched / dragged (springy, so it feels "liquid")
  useAnimatedReaction(
    () => pressed.get(),
    (isPressed) => {
      lift.set(withSpring(isPressed, LIFT_SPRING));
    },
  );

  // Called (via runOnJS) when the finger lifts after a slide.
  // The focused index comes from the shared value, so no ref is needed.
  const selectTab = (index: number) => {
    if (index === activeIndex.get()) return;
    const tab = tabs[index];
    if (!tab) return;
    router.navigate(tab.href);
  };

  const panGesture = Gesture.Pan()
    // Only claim the touch once the finger moves sideways, so plain taps
    // still go to the Pressables untouched.
    .activeOffsetX([-DRAG_ACTIVATION_PX, DRAG_ACTIVATION_PX])
    .onBegin((e) => {
      didDrag.set(false);
      const w = tabWidth.get();
      const x0 = pillX.get();
      // Touching the glass pill itself makes it "lift", like iOS.
      if (w > 0 && e.x >= x0 && e.x <= x0 + w) {
        pressed.set(1);
      }
    })
    .onStart(() => {
      isDragging.set(true);
      didDrag.set(true);
      pressed.set(1);
    })
    .onUpdate((e) => {
      const w = tabWidth.get();
      if (w <= 0) return;
      const maxX = (tabCount.get() - 1) * w;
      const target = Math.min(Math.max(e.x - w / 2, 0), maxX);
      pillX.set(withSpring(target, FOLLOW_SPRING));
    })
    .onEnd((e, success) => {
      const w = tabWidth.get();
      const count = tabCount.get();
      if (w <= 0 || count <= 0) return;

      if (!success) {
        // gesture was cancelled: glide back to the focused tab
        pillX.set(withSpring(activeIndex.get() * w, SPRING_CONFIG));
        return;
      }

      const idx = Math.min(Math.max(Math.floor(e.x / w), 0), count - 1);
      pillX.set(withSpring(idx * w, SPRING_CONFIG));
      runOnJS(selectTab)(idx);
    })
    .onFinalize(() => {
      isDragging.set(false);
      pressed.set(0);
    });

  // Note: no `opacity` here. A GlassView (or any parent) at opacity 0 never
  // renders its glass, so the pill is simply not mounted until measured.
  const slidingPillStyle = useAnimatedStyle(() => {
    const l = lift.get();
    return {
      width: tabWidth.get(),
      transform: [
        { translateX: pillX.get() },
        { scale: 1 + PILL_PRESSED_SCALE * l },
      ],
      backgroundColor: interpolateColor(
        l,
        [0, 1],
        ["rgba(255, 255, 255, 0.10)", "rgba(255, 255, 255, 0.20)"],
      ),
    };
  });

  // The mini player is squeezed into a thin vertical streak (scaleX) that
  // falls into the bar (scaleY), because the transform origin is the centre
  // of the tab bar. The bar is drawn on top, so it disappears "into" it.
  const miniDripStyle = useAnimatedStyle(() => {
    const p = miniProgress.get();
    return {
      opacity: interpolate(p, [0, 1], [1, 0], Extrapolation.CLAMP),
      transform: [
        {
          translateY: interpolate(
            p,
            [0, 1],
            [0, BAR_HEIGHT + 3],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  });

  // Bar slides straight down off-screen. Translate only: animating opacity on
  // a GlassView parent breaks native glass rendering.
  const barHideStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY:
          barHide.get() * (BAR_HEIGHT + bottomOffset + BAR_HIDE_OVERSHOOT),
      },
    ],
  }));

  // Mini player follows the bar down into the freed space. It's on an OUTER
  // wrapper so it composes with (and doesn't overwrite) the drip transform.
  const miniFollowStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: barHide.get() * MINI_FOLLOW_DISTANCE }],
  }));

  const miniTransformOrigin: [number, number, number] | string =
    containerSize.height > 0
      ? [
          containerSize.width / 2,
          containerSize.height - bottomOffset - BAR_HEIGHT / 2,
          0,
        ]
      : "50% 100%";

  const barContent = (
    <>
      {/* Moving glass capsule behind the active tab */}
      {rowWidth > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[styles.slidingPill, slidingPillStyle]}
        />
      )}

      {/* Tap = Pressable per tab. Slide = pan across the whole row. */}
      <GestureDetector gesture={panGesture}>
        <View
          style={styles.tabRow}
          onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}
        >
          {/* Secondary triggers reference primary routes by `name` */}
          {tabs.map((tab, index) => (
            <TabTrigger key={tab.name} name={tab.name} asChild>
              <GlassTabButton
                icon={tab.icon}
                label={tab.label}
                index={index}
                onFocused={handleFocused}
                onLongPressFocused={showMini}
                pillX={pillX}
                tabWidth={tabWidth}
                activeIndex={activeIndex}
                didDrag={didDrag}
              />
            </TabTrigger>
          ))}
        </View>
      </GestureDetector>
    </>
  );

  return (
    <TabBarHideProvider value={barHide}>
      <View style={styles.root} onTouchStart={markActive}>
        <Tabs style={styles.tabsContainer}>
      
          {/* 1. Active screen content (also the Android blur source) */}
          <BlurTargetView ref={blurTargetRef} style={styles.blurTarget}>
            <TabSlot />
          </BlurTargetView>
<SeasonalSkiaBackground count={56} />
          {/* 2. Primary TabList MUST be a direct child of Tabs to register routes */}
          <TabList style={styles.hiddenTabList}>
            {tabs.map((tab) => (
              <TabTrigger key={tab.name} name={tab.name} href={tab.href} />
            ))}
          </TabList>

          {/* 3. Mini player. The wrapper fills the same area the player already
            positions itself in, so its own layout is untouched; it only adds
            the drip transform. While hidden it must not eat touches. */}
          <Animated.View
            pointerEvents="box-none"
            style={[StyleSheet.absoluteFill, miniFollowStyle]}
          >
            <Animated.View
              pointerEvents={miniHidden ? "none" : "box-none"}

              onLayout={(e) => {
                const { width, height } = e.nativeEvent.layout;
                setContainerSize((prev) =>
                  prev.width === width && prev.height === height
                    ? prev
                    : { width, height },
                );
              }}
              style={[
                StyleSheet.absoluteFill,
                { transformOrigin: miniTransformOrigin },
                miniDripStyle,
              ]}
            >
              <TrackControllerMinView
                BAR_HEIGHT={BAR_HEIGHT}
                bottomOffset={bottomOffset}
              />
            </Animated.View>
          </Animated.View>

          {/* 4. Floating glass pill tab bar (drawn after the mini player so
            the drip disappears behind it) */}
          <Animated.View
            style={[
              styles.floatingBarWrapper,
              { bottom: bottomOffset },
              barHideStyle,
            ]}
            pointerEvents="box-none"
          >
            <View style={styles.pillShadowWrapper}>
              {NATIVE_GLASS ? (
                <GlassView
                  glassEffectStyle="regular"
                  colorScheme="dark"
                  tintColor="rgba(20, 20, 24, 0.25)"
                  style={styles.pillContainer}
                >
                  {barContent}
                </GlassView>
              ) : (
                <BlurView
                  intensity={Platform.OS === "ios" ? 85 : 20}
                  tint={
                    Platform.OS === "ios" ? "systemChromeMaterialDark" : "dark"
                  }
                  blurMethod="dimezisBlurView"
                  blurTarget={blurTargetRef}
                  style={[styles.pillContainer, styles.pillContainerFallback]}
                >
                  {barContent}
                </BlurView>
              )}
            </View>
          </Animated.View>
        </Tabs>
      </View>
    </TabBarHideProvider>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#000000",
  },
  tabsContainer: {
    flex: 1,
  },
  blurTarget: {
    flex: 1,
  },
  hiddenTabList: {
    display: "none",
  },
  miniPlayerWrapper: {
    position: "absolute",
    left: 0,
    right: 0,
  },
  floatingBarWrapper: {
    position: "absolute",
    left: 18,
    right: 18,
    alignItems: "center",
  },
  pillShadowWrapper: {
    width: "100%",
  },
  // Shared by native glass and blur
  pillContainer: {
    width: "100%",
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    padding: BAR_PADDING,
  },
  // Only for the blur fallback (native glass draws its own edge + fill)
  pillContainerFallback: {
    backgroundColor:
      Platform.OS === "ios"
        ? "rgba(24, 24, 28, 0.42)"
        : "rgba(22, 22, 26, 0.65)",
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    borderColor: "rgba(255, 255, 255, 0.16)",
    borderTopColor: "rgba(255, 255, 255, 0.30)",
  },

  slidingPill: {
    position: "absolute",
    top: BAR_PADDING,
    bottom: BAR_PADDING,
    left: BAR_PADDING,
    borderRadius: PILL_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    borderTopColor: "rgba(255, 255, 255, 0.38)",
  },
  slidingPillBlur: {
    ...StyleSheet.absoluteFill,
    borderRadius: PILL_RADIUS,
    overflow: "hidden", // needed for BlurView to respect borderRadius
  },

  slidingPillGlass: {
    ...StyleSheet.absoluteFill,
    borderRadius: PILL_RADIUS,
  },
  tabRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  tabButton: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  tabContent: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  iconOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",

    alignItems: "center",
    justifyContent: "center",
  },
});

export default Layout;
