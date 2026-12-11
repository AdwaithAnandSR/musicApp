import React, { useCallback, useEffect, useMemo } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { type Href, useRouter } from "expo-router";
import {
  Tabs,
  TabSlot,
  TabList,
  TabTrigger,
  TabTriggerSlotProps,
} from "expo-router/ui";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import MaterialIcons from "@react-native-vector-icons/material-icons/static";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { useAppStatus } from "@store/appState.store.js";
import TrackControllerMinView from "../../../components/TrackControllerMinView.jsx";

type MaterialIconName = React.ComponentProps<typeof MaterialIcons>["name"];

interface TabConfig {
  name: string;
  href: Href;
  label: string;
  icon: MaterialIconName;
}

interface GlassTabItemProps extends TabTriggerSlotProps {
  icon: MaterialIconName;
  label: string;
  index: number;
  hoveredIndex: SharedValue<number>;
  onFocused: (index: number) => void;
}

const BAR_HEIGHT = 64;
const BAR_PADDING = 5;

const SNAP_SPRING = {
  damping: 20,
  stiffness: 260,
  mass: 0.72,
};

const LENS_SPRING = {
  damping: 18,
  stiffness: 300,
  mass: 0.65,
};

const GlassTabItem = React.forwardRef<View, GlassTabItemProps>(
  ({ icon, label, isFocused, index, hoveredIndex, onFocused }, ref) => {
    useEffect(() => {
      if (isFocused) {
        onFocused(index);
      }
    }, [isFocused, index, onFocused]);

    // Drives highlight directly on UI thread while sliding across tabs
    const activeLayerStyle = useAnimatedStyle(() => {
      const isActive = hoveredIndex.value === index;
      return {
        opacity: withTiming(isActive ? 1 : 0, { duration: 110 }),
        transform: [
          {
            scale: withSpring(isActive ? 1.05 : 0.96, LENS_SPRING),
          },
        ],
      };
    });

    const inactiveLayerStyle = useAnimatedStyle(() => {
      const isActive = hoveredIndex.value === index;
      return {
        opacity: withTiming(isActive ? 0 : 1, { duration: 110 }),
      };
    });

    return (
      <View ref={ref} style={styles.tabButton} pointerEvents="none">
        {/* Inactive muted state */}
        <Animated.View style={[styles.tabContent, inactiveLayerStyle]}>
          <MaterialIcons
            name={icon}
            size={22}
            color="rgba(255, 255, 255, 0.52)"
          />
          <Text numberOfLines={1} style={styles.tabLabelInactive}>
            {label}
          </Text>
        </Animated.View>

        {/* Active illuminated state */}
        <Animated.View
          style={[styles.tabContent, styles.activeOverlay, activeLayerStyle]}
        >
          <MaterialIcons name={icon} size={22} color="#FFFFFF" />
          <Text numberOfLines={1} style={styles.tabLabelActive}>
            {label}
          </Text>
        </Animated.View>
      </View>
    );
  }
);

GlassTabItem.displayName = "GlassTabItem";

const Layout = () => {
  const router = useRouter();
  const isAdmin = useAppStatus((state) => state.user?.role === "admin");
  const insets = useSafeAreaInsets();
  const bottomOffset = Math.max(insets.bottom, 12) + 8;

  const tabs = useMemo<TabConfig[]>(() => {
    const base: TabConfig[] = [
      { name: "Home", href: "/secure/Home", label: "Home", icon: "music-note" },
      { name: "Search", href: "/secure/Search", label: "Search", icon: "search" },
      {
        name: "playlists",
        href: "/secure/playlists",
        label: "Library",
        icon: "queue-music",
      },
    ];

    if (isAdmin) {
      base.push({
        name: "AdminPanel",
        href: "/secure/AdminPanel",
        label: "Admin",
        icon: "admin-panel-settings",
      });
    }

    return base;
  }, [isAdmin]);

  const tabWidthSV = useSharedValue(0);
  const tabCountSV = useSharedValue(tabs.length);
  const activeIndex = useSharedValue(0);
  const hoveredIndex = useSharedValue(0);
  const pillX = useSharedValue(0);
  const isScrubbing = useSharedValue(0);
  const velocityStretch = useSharedValue(0);

  useEffect(() => {
    tabCountSV.value = tabs.length;
  }, [tabs.length, tabCountSV]);

  const triggerSelectionHaptic = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
  }, []);

  const triggerPressHaptic = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, []);

  const navigateToIndex = useCallback(
    (index: number) => {
      const target = tabs[index];
      if (target) {
        router.navigate(target.href);
      }
    },
    [router, tabs]
  );

  // Syncs pill if navigation happens externally (deep link, Android back, etc.)
  const handleFocused = useCallback(
    (index: number) => {
      if (isScrubbing.value === 1) return;
      activeIndex.value = index;
      hoveredIndex.value = index;
      if (tabWidthSV.value > 0) {
        pillX.value = withSpring(index * tabWidthSV.value, SNAP_SPRING);
      }
    },
    [activeIndex, hoveredIndex, isScrubbing, pillX, tabWidthSV]
  );

  const scrubGesture = useMemo(
    () =>
      Gesture.Pan()
        .manualActivation(true)
        .shouldCancelWhenOutside(false)
        .onTouchesDown((e, manager) => {
          const w = tabWidthSV.value;
          const count = tabCountSV.value;
          if (w <= 0 || count <= 0) return;

          const touchX = e.allTouches[0]?.x ?? 0;
          const idx = Math.max(
            0,
            Math.min(count - 1, Math.floor((touchX - BAR_PADDING) / w))
          );

          isScrubbing.value = 1;
          hoveredIndex.value = idx;
          pillX.value = withSpring(idx * w, LENS_SPRING);
          runOnJS(triggerPressHaptic)();

          manager.activate();
        })
        .onUpdate((e) => {
          const w = tabWidthSV.value;
          const count = tabCountSV.value;
          if (w <= 0 || count <= 0) return;

          const maxPillX = (count - 1) * w;
          const rawX = e.x - BAR_PADDING - w / 2;

          // Rubber-band resistance when dragging past left or right edge
          let clampedX = rawX;
          if (rawX < 0) {
            clampedX = rawX * 0.22;
          } else if (rawX > maxPillX) {
            clampedX = maxPillX + (rawX - maxPillX) * 0.22;
          }

          pillX.value = clampedX;

          // Subtle liquid stretch proportional to horizontal swipe speed
          const speedStretch = Math.min(Math.abs(e.velocityX) / 2600, 0.14);
          velocityStretch.value = withSpring(speedStretch, {
            damping: 16,
            stiffness: 260,
          });

          const nextIdx = Math.max(
            0,
            Math.min(count - 1, Math.floor((e.x - BAR_PADDING) / w))
          );

          if (nextIdx !== hoveredIndex.value) {
            hoveredIndex.value = nextIdx;
            runOnJS(triggerSelectionHaptic)();
          }
        })
        .onEnd((_, success) => {
          if (success) {
            const finalIdx = hoveredIndex.value;
            activeIndex.value = finalIdx;
            runOnJS(navigateToIndex)(finalIdx);
          } else {
            hoveredIndex.value = activeIndex.value;
          }
        })
        .onFinalize(() => {
          isScrubbing.value = 0;
          velocityStretch.value = withSpring(0, SNAP_SPRING);
          pillX.value = withSpring(
            activeIndex.value * tabWidthSV.value,
            SNAP_SPRING
          );
        }),
    [
      activeIndex,
      hoveredIndex,
      isScrubbing,
      navigateToIndex,
      pillX,
      tabCountSV,
      tabWidthSV,
      triggerPressHaptic,
      triggerSelectionHaptic,
      velocityStretch,
    ]
  );

  // Subtle whole-dock lift on press
  const dockScaleStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scale: withSpring(isScrubbing.value ? 1.02 : 1, LENS_SPRING),
      },
    ],
  }));

  // Sliding Liquid Glass bubble lens
  const slidingLensStyle = useAnimatedStyle(() => {
    const scrubbing = isScrubbing.value === 1;
    const stretch = velocityStretch.value;

    const scaleX = withSpring(
      scrubbing ? 1.08 + stretch : 1,
      LENS_SPRING
    );
    const scaleY = withSpring(
      scrubbing ? 1.18 - stretch * 0.35 : 1,
      LENS_SPRING
    );

    return {
      width: tabWidthSV.value,
      opacity: tabWidthSV.value > 0 ? 1 : 0,
      backgroundColor: withTiming(
        scrubbing
          ? "rgba(255, 255, 255, 0.24)"
          : "rgba(255, 255, 255, 0.15)",
        { duration: 120 }
      ),
      borderColor: withTiming(
        scrubbing
          ? "rgba(255, 255, 255, 0.42)"
          : "rgba(255, 255, 255, 0.22)",
        { duration: 120 }
      ),
      transform: [{ translateX: pillX.value }, { scaleX }, { scaleY }],
    };
  });

  const handleBarLayout = useCallback(
    (width: number) => {
      const innerWidth = Math.max(width - BAR_PADDING * 2, 0);
      const nextTabWidth = tabs.length > 0 ? innerWidth / tabs.length : 0;
      tabWidthSV.value = nextTabWidth;

      if (isScrubbing.value === 0) {
        pillX.value = activeIndex.value * nextTabWidth;
      }
    },
    [activeIndex, isScrubbing, pillX, tabWidthSV, tabs.length]
  );

  return (
    <View style={styles.root}>
      <Tabs style={styles.tabsContainer}>
        {/* 1. Active screen */}
        <TabSlot />

        {/* 2. Hidden direct-child TabList registers routes */}
        <TabList style={styles.hiddenTabList}>
          {tabs.map((tab) => (
            <TabTrigger key={tab.name} name={tab.name} href={tab.href} />
          ))}
        </TabList>

        {/* 3. Mini player above the floating pill */}
        <View
          style={[
            styles.miniPlayerWrapper,
            { bottom: bottomOffset + BAR_HEIGHT + 12 },
          ]}
          pointerEvents="box-none"
        >
          <TrackControllerMinView />
        </View>

        {/* 4. Floating press-and-slide Liquid Glass pill */}
        <View
          style={[styles.floatingBarWrapper, { bottom: bottomOffset }]}
          pointerEvents="box-none"
        >
          <GestureDetector gesture={scrubGesture}>
            <Animated.View
              style={[styles.pillShell, dockScaleStyle]}
              onLayout={(e) => handleBarLayout(e.nativeEvent.layout.width)}
            >
              {/* Layer A: Clipped frosted glass backdrop */}
              <View style={styles.blurClipContainer} pointerEvents="none">
                <BlurView
                  intensity={Platform.OS === "ios" ? 85 : 70}
                  tint={
                    Platform.OS === "ios" ? "systemChromeMaterialDark" : "dark"
                  }
                  experimentalBlurMethod="dimezisBlurView"
                  style={StyleSheet.absoluteFill}
                />
                <View style={styles.glassTintOverlay} />
              </View>

              {/* Layer B: Unclipped sliding glass lens (bulges smoothly on press) */}
              <Animated.View
                pointerEvents="none"
                style={[styles.slidingLens, slidingLensStyle]}
              />

              {/* Layer C: Icons & labels synced via TabTrigger */}
              <View style={styles.tabRow} pointerEvents="none">
                {tabs.map((tab, index) => (
                  <TabTrigger key={tab.name} name={tab.name} asChild>
                    <GlassTabItem
                      icon={tab.icon}
                      label={tab.label}
                      index={index}
                      hoveredIndex={hoveredIndex}
                      onFocused={handleFocused}
                    />
                  </TabTrigger>
                ))}
              </View>
            </Animated.View>
          </GestureDetector>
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
  pillShell: {
    width: "100%",
    maxWidth: 380,
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    padding: BAR_PADDING,
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 20,
    elevation: 14,
  },
  blurClipContainer: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: BAR_HEIGHT / 2,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    borderColor: "rgba(255, 255, 255, 0.16)",
    borderTopColor: "rgba(255, 255, 255, 0.32)",
  },
  glassTintOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor:
      Platform.OS === "ios"
        ? "rgba(24, 24, 28, 0.40)"
        : "rgba(22, 22, 26, 0.65)",
  },
  slidingLens: {
    position: "absolute",
    top: BAR_PADDING,
    bottom: BAR_PADDING,
    left: BAR_PADDING,
    borderRadius: (BAR_HEIGHT - BAR_PADDING * 2) / 2,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    borderTopColor: "rgba(255, 255, 255, 0.55)",
    shadowColor: "#FFFFFF",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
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
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  activeOverlay: {
    position: "absolute",
  },
  tabLabelActive: {
    fontSize: 10,
    letterSpacing: 0.1,
    color: "#FFFFFF",
    fontWeight: "600",
  },
  tabLabelInactive: {
    fontSize: 10,
    letterSpacing: 0.1,
    color: "rgba(255, 255, 255, 0.52)",
    fontWeight: "500",
  },
});

export default Layout;
