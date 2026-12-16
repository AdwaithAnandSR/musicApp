import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import {
  Easing,
  cancelAnimation,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { GeminiVoiceBackdrop } from "@components/voice/GeminiVoiceBackdrop";
import { VoiceStatusOverlay } from "@components/voice/VoiceStatusOverlay";
import {
  STAGE_ENERGY,
  useVoiceCommandRunner,
} from "@hooks/useVoiceCommandRunner";

/**
 * Cold-start-safe handler & Gemini-style animated status screen for Android
 * Google Assistant / Gemini `MEDIA_PLAY_FROM_SEARCH` voice intents.
 */
export default function PlayVoiceScreen() {
  const stageEnergySV = useSharedValue(STAGE_ENERGY.listening);
  const pulseSV = useSharedValue(0);
  const exitSV = useSharedValue(1);

  useEffect(() => {
    pulseSV.set(
      withRepeat(
        withTiming(1, {
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
        }),
        -1,
        true,
      ),
    );

    return () => {
      cancelAnimation(pulseSV);
      cancelAnimation(stageEnergySV);
      cancelAnimation(exitSV);
    };
  }, [pulseSV, stageEnergySV, exitSV]);

  const { rawQuery, cancel } = useVoiceCommandRunner(stageEnergySV, exitSV);

  return (
    <View style={styles.root}>
      <GeminiVoiceBackdrop
        stageEnergySV={stageEnergySV}
        pulseSV={pulseSV}
        exitSV={exitSV}
      />
      <VoiceStatusOverlay
        pulseSV={pulseSV}
        exitSV={exitSV}
        rawQuery={rawQuery}
        onCancel={cancel}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#050711",
  },
});
