import { useEffect, useRef } from "react";
import { Easing, type SharedValue, withTiming } from "react-native-reanimated";
import { router, useLocalSearchParams, useRootNavigationState } from "expo-router";
import { create } from "zustand";

import checkIsAuth from "@controllers/auth/checkIsAuth";
import { getToken } from "@services/storage.js";
import { useAppStatus } from "@store/appState.store.js";
import { ensureBackgroundAudioMode } from "@store/player";
import {
  type VoiceExecutionStage,
  type VoiceIntentType,
  executeVoiceCommand,
  parseVoiceCommand,
} from "@utils/voiceCommandParser";

export const STAGE_ENERGY: Record<VoiceExecutionStage, number> = {
  listening: 0.28,
  understanding: 0.55,
  searching: 0.85,
  starting: 1.2,
};

interface VoiceUiState {
  stage: VoiceExecutionStage;
  intentType: VoiceIntentType;
  displayLabel: string;
}

export const useVoiceUiState = create<VoiceUiState>(() => ({
  stage: "listening",
  intentType: "random",
  displayLabel: "",
}));

function firstParam(value: string | string[] | undefined): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return "";
}

export function useVoiceCommandRunner(stageEnergySV: SharedValue<number>) {
  const rootNavState = useRootNavigationState();
  const isNavReady = Boolean(rootNavState?.key);

  const rawParams = useLocalSearchParams();
  const q = firstParam(rawParams.q);
  const focus = firstParam(rawParams.focus);
  const playlist = firstParam(rawParams.playlist);
  const artist = firstParam(rawParams.artist);
  const genre = firstParam(rawParams.genre);
  const title = firstParam(rawParams.title);

  const commandKey = JSON.stringify([q, focus, playlist, artist, genre, title]);
  const parsedPreview = parseVoiceCommand({
    q,
    focus,
    playlist,
    artist,
    genre,
    title,
  });

  const handledKeyRef = useRef<string | null>(null);
  const didNavigateRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isNavReady || didNavigateRef.current) return;
    if (handledKeyRef.current === commandKey) return;

    handledKeyRef.current = commandKey;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const paramsPayload = { q, focus, playlist, artist, genre, title };
    const initialIntent = parseVoiceCommand(paramsPayload);

    useVoiceUiState.setState({
      stage: "listening",
      intentType: initialIntent.type,
      displayLabel: initialIntent.displayLabel,
    });
    stageEnergySV.set(STAGE_ENERGY.listening);

    let finishTimeout: ReturnType<typeof setTimeout> | null = null;

    const updateStage = (
      nextStage: VoiceExecutionStage,
      intentType: VoiceIntentType,
      displayLabel: string,
    ) => {
      useVoiceUiState.setState({
        stage: nextStage,
        intentType,
        displayLabel,
      });
      stageEnergySV.set(
        withTiming(STAGE_ENERGY[nextStage], {
          duration: 480,
          easing: Easing.out(Easing.cubic),
        }),
      );
    };

    const run = async () => {
      try {
        await ensureBackgroundAudioMode();

        const token = getToken();
        const currentVerified = Boolean(useAppStatus.getState().user?.isVerified);

        if (!currentVerified && token) {
          await checkIsAuth();
        }
      } catch (err) {
        console.warn("Voice screen readiness check failed:", err);
      }

      if (controller.signal.aborted || didNavigateRef.current) return;

      const finalVerified = Boolean(useAppStatus.getState().user?.isVerified);
      if (!finalVerified) {
        didNavigateRef.current = true;
        router.replace("/");
        return;
      }

      const result = await executeVoiceCommand({
        params: paramsPayload,
        signal: controller.signal,
        onStageChange: (nextStage, nextIntent) => {
          if (controller.signal.aborted) return;
          updateStage(nextStage, nextIntent.type, nextIntent.displayLabel);
        },
      });

      if (controller.signal.aborted || didNavigateRef.current) return;

      if (result.ok) {
        updateStage(
          "starting",
          result.intent.type,
          result.intent.displayLabel,
        );
        finishTimeout = setTimeout(() => {
          if (controller.signal.aborted || didNavigateRef.current) return;
          didNavigateRef.current = true;
          router.replace("/secure/Home");
        }, 120);
        return;
      }

      if (result.reason === "aborted") {
        return;
      }

      didNavigateRef.current = true;
      router.replace({
        pathname: "/secure/search/Search",
        params: {
          q: result.fallbackQuery,
          voiceFallback: "1",
        },
      });
    };

    void run();

    return () => {
      if (finishTimeout) clearTimeout(finishTimeout);
      controller.abort();
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (!didNavigateRef.current) {
        handledKeyRef.current = null;
      }
    };
  }, [isNavReady, commandKey, q, focus, playlist, artist, genre, title, stageEnergySV]);

  const cancel = () => {
    abortControllerRef.current?.abort();
    if (didNavigateRef.current) return;
    didNavigateRef.current = true;
    const verified = Boolean(useAppStatus.getState().user?.isVerified);
    router.replace(verified ? "/secure/Home" : "/");
  };

  return {
    rawQuery: parsedPreview.rawQuery,
    cancel,
  };
}
