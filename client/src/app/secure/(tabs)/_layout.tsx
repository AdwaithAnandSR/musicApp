import React, { useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  PressableProps,
  StyleSheet,
  View,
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
  // Shared motion state (owned by Layout)
  pillX: SharedValue<number>;
  tabWidth: SharedValue<number>;
  activeIndex: SharedValue<number>;
  didDrag: SharedValue<boolean>;
}

export const BAR_HEIGHT = 64;
const BAR_PADDING = 5;
const PILL_RADIUS = (BAR_HEIGHT - BAR_PADDING * 2) / 2;
const PILL_PRESSED_SCALE = 0.45; // pill grows by 50% while touched / dragged
const DRAG_ACTIVATION_PX = 8;

// Icon animation. The glyph is always RENDERED at the active size and scaled
// down when idle, so it stays crisp and the size animates on the UI thread
// (animating the `size` prop would re-render React on every frame).
const ICON_SIZE_IDLE = 22;
const ICON_SIZE_ACTIVE = 30;
const ICON_IDLE_SCALE = ICON_SIZE_IDLE / ICON_SIZE_ACTIVE;
const ICON_COLOR_IDLE = "#FFFFFF";
const ICON_COLOR_ACTIVE = "#ffcc88";
const PILL_BLUR_INTENSITY = 100;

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

const GlassTabButton = React.forwardRef<View, GlassTabButtonProps>(
  (
    {
      icon,
      // label is intentionally unused (icon-only bar) but destructured so it
      // doesn't get spread onto the Pressable
      label: _label,
      isFocused,
      index,
      onFocused,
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

    return (
      <Pressable
        ref={ref}
        {...props}
        onPress={handlePress}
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

  // Android blur samples whatever is inside this view (the screens).
  const blurTargetRef = useRef<View | null>(null);

  // --- Motion state (shared between UI-thread gesture + animated styles) ---
  const activeIndex = useSharedValue(0); // tab that is actually focused
  const pillX = useSharedValue(0); // current x of the glass pill
  const tabWidth = useSharedValue(0);
  const tabCount = useSharedValue(0);
  const pressed = useSharedValue(0); // finger is on the pill / dragging
  const lift = useSharedValue(0); // springy 0 → 1 version of `pressed`
  const isDragging = useSharedValue(false);
  const didDrag = useSharedValue(false); // true after a slide, until next touch-down

  // Verify exact filename casing inside client/src/app/secure/(tabs)/
  const tabs: TabConfig[] = [
    { name: "Home", href: "/secure/Home", label: "Home", icon: "music-note" },
    { name: "Search", href: "/secure/search", label: "Search", icon: "search" },
    {
      name: "playlists",
      href: "/secure/playlists",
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

  // Keep tab geometry in shared values (re-runs when admin tab appears/disappears)
  useEffect(() => {
    tabCount.set(tabs.length);
    tabWidth.set(tabs.length > 0 && rowWidth > 0 ? rowWidth / tabs.length : 0);
  }, [rowWidth, tabs.length, tabCount, tabWidth]);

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
  const barContent = (
    <>
      {/* Moving glass capsule behind the active tab */}
      {rowWidth > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[styles.slidingPill, slidingPillStyle]}
        >
          <BlurView
            intensity={PILL_BLUR_INTENSITY}
            tint="light"
            blurMethod="dimezisBlurView"
            blurTarget={blurTargetRef}
            style={styles.slidingPillBlur}
          />
        </Animated.View>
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
    <View style={styles.root}>
      <Tabs style={styles.tabsContainer}>
        {/* 1. Active screen content (also the Android blur source) */}
        <BlurTargetView ref={blurTargetRef} style={styles.blurTarget}>
          <TabSlot />
        </BlurTargetView>

        {/* 2. Primary TabList MUST be a direct child of Tabs to register routes */}
        <TabList style={styles.hiddenTabList}>
          {tabs.map((tab) => (
            <TabTrigger key={tab.name} name={tab.name} href={tab.href} />
          ))}
        </TabList>

        {/* 3. Mini player right above the floating glass pill */}
        
          <TrackControllerMinView BAR_HEIGHT={BAR_HEIGHT + bottomOffset} />
      

        {/* 4. Floating glass pill tab bar */}
        <View
          style={[styles.floatingBarWrapper, { bottom: bottomOffset }]}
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
        </View>
      </Tabs>
    </View>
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
    ...StyleSheet.absoluteFillObject,
    borderRadius: PILL_RADIUS,
    overflow: "hidden", // needed for BlurView to respect borderRadius
  },

  slidingPillGlass: {
    ...StyleSheet.absoluteFillObject,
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
