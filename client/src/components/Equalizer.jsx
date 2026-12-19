import React, { useEffect } from "react";
import { View, StyleSheet } from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withRepeat,
  withSequence,
  withDelay,
  Easing,
  cancelAnimation,
} from "react-native-reanimated";

const GOLD = "#E9CB85"; // light golden, premium

const Bar = ({
  isPlaying,
  color,
  minHeight,
  peaks,
  duration,
  delay,
  opacity,
}) => {
  const height = useSharedValue(minHeight);

  useEffect(() => {
    if (isPlaying) {
      const ease = Easing.inOut(Easing.quad);
      // organic up/down motion instead of a plain ping-pong
      const steps = peaks.map((p) => withTiming(p, { duration, easing: ease }));
      height.value = withDelay(
        delay,
        withRepeat(
          withSequence(
            ...steps,
            withTiming(minHeight, { duration, easing: ease }),
          ),
          -1,
          false,
        ),
      );
    } else {
      cancelAnimation(height);
      height.value = withTiming(minHeight, { duration: 300 });
    }
  }, [isPlaying, delay, duration, height, minHeight, peaks]);

  const animatedStyle = useAnimatedStyle(() => ({
    height: height.value,
  }));

  return (
    <Animated.View
      style={[styles.bar, { backgroundColor: color, opacity }, animatedStyle]}
    />
  );
};

const Equalizer = ({ isPlaying, color = GOLD, size = 22 }) => {
  const min = Math.max(8, size * 0.4);

  return (
    <View style={[styles.container, { height: size }]}>
      <Bar
        isPlaying={isPlaying}
        color={color}
        minHeight={min}
        peaks={[size * 0.55, size * 0.5, size * 0.45]}
        duration={450}
        delay={500}
        
      />
      <Bar
        isPlaying={isPlaying}
        color={color}
        minHeight={min}
        peaks={[size*0.45, size * 0.5, size * 0.4]}
        duration={300}
        delay={250}
        
      />
      <Bar
        isPlaying={isPlaying}
        color={color}
        minHeight={min}
        peaks={[size * 0.5, size * 0.55, size * 0.4]}
        duration={400}
        delay={400}
        
      />
      <Bar
        isPlaying={isPlaying}
        color={color}
        minHeight={min}
        peaks={[size * 0.4, size * 0.5, size * 0.45]}
        duration={200}
        delay={300}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "flex-end", // bars are fixed to the bottom and grow upward
    justifyContent: "center",
    gap: 5,
  },
  bar: {
    width: 4,
    borderRadius: 2,
  },
});

export default Equalizer;
