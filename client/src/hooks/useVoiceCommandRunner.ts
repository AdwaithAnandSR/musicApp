import { useEffect, useRef } from "react";
import { Easing, type SharedValue, withTiming } from "react-native-reanimated";
import { router, useLocalSearchParams, useRootNavigationState } from "expo-router";
import * as Haptics from "expo-haptics";
import { create } from "zustand";

import checkIsAuth from "@controllers/auth/checkIsAuth";
import { getToken } from "@services/storage.js";
import { useAppStatus } from "@store/appState.store.js";
import { ensureBackgroundAudioMode } from "@store/player";
import { formatTrackSubtitle } from "@utils/playlistUtils.js";
import {
  type ParsedVoiceCommand,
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

export interface MatchedTrackPreview {
  title: string;
  subtitle: string;
  artwork: string | null;
  queueLength: number;
}

export interface VoiceHints {
  playlistName: string;
  artistHint: string;
  genreHint: string;
  shuffle: boolean;
  prefersLocal: boolean;
}

interface VoiceUiState {
  stage: VoiceExecutionStage;
  intentType: VoiceIntentType;
  displayLabel: string;
  hints: VoiceHints;
  matchedTrack: MatchedTrackPreview | null;
  statusNote: string | null;
  isSlowSearch: boolean;
}

const EMPTY_HINTS: VoiceHints = {
  playlistName: "",
  artistHint: "",
  genreHint: "",
  shuffle: false,
  prefersLocal: false,
};

export const useVoiceUiState = create<VoiceUiState>(() => ({
  stage: "listening",
  intentType: "random",
  displayLabel: "",
  hints: EMPTY_HINTS,
  matchedTrack: null,
  statusNote: null,
  isSlowSearch: false,
}));

function toHints(intent: ParsedVoiceCommand): VoiceHints {
  return {
    playlistName: intent.playlistName,
    artistHint: intent.artistHint,
    genreHint: intent.genreHint,
    shuffle: intent.shuffle,
    prefersLocal: intent.prefersLocal,
  };
}

function toMatchedPreview(
  track: Record<string, any>,
  queueLength: number,
  fallbackLabel: string,
  artistHint: string,
): MatchedTrackPreview {
  const title =
    typeof track?.title === "string" && track.title.trim()
      ? track.title.trim()
      : typeof track?.name === "string" && track.name.trim()
        ? track.name.trim()
        : fallbackLabel || "Playing music";

  const subtitle = formatTrackSubtitle(track) || artistHint;
  const artwork =
    typeof track?.artwork === "string" && track.artwork.trim()
      ? track.artwork.trim()
      : typeof track?.cover === "string" && track.cover.trim()
        ? track.cover.trim()
        : null;

  return {
    title,
    subtitle,
    artwork,
    queueLength,
  };
}

function firstParam(value: string | string[] | undefined): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return "";
}

const SLOW_SEARCH_MS = 3000;
const CONFIRMATION_HOLD_MS = 1500;
const EXIT_FADE_MS = 500;

export function useVoiceCommandRunner(
  stageEnergySV: SharedValue<number>,
  exitSV: SharedValue<number>,
) {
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

    exitSV.set(1);
    useVoiceUiState.setState({
      stage: "listening",
      intentType: initialIntent.type,
      displayLabel: initialIntent.displayLabel,
      hints: toHints(initialIntent),
      matchedTrack: null,
      statusNote: null,
      isSlowSearch: false,
    });
    stageEnergySV.set(STAGE_ENERGY.listening);

    let finishTimeout: ReturnType<typeof setTimeout> | null = null;
    let exitTimeout: ReturnType<typeof setTimeout> | null = null;
    let slowSearchTimeout: ReturnType<typeof setTimeout> | null = null;

    const clearSlowSearchTimer = () => {
      if (slowSearchTimeout) {
        clearTimeout(slowSearchTimeout);
        slowSearchTimeout = null;
      }
    };

    const updateStage = (
      nextStage: VoiceExecutionStage,
      nextIntent: ParsedVoiceCommand,
      matchedTrack: MatchedTrackPreview | null = null,
      statusNote: string | null = null,
    ) => {
      clearSlowSearchTimer();

      if (nextStage === "searching") {
        slowSearchTimeout = setTimeout(() => {
          if (controller.signal.aborted || didNavigateRef.current) return;
          if (useVoiceUiState.getState().stage === "searching") {
            useVoiceUiState.setState({ isSlowSearch: true });
          }
        }, SLOW_SEARCH_MS);
      }

      useVoiceUiState.setState({
        stage: nextStage,
        intentType: nextIntent.type,
        displayLabel: nextIntent.displayLabel,
        hints: toHints(nextIntent),
        ...(matchedTrack !== null ? { matchedTrack } : {}),
        ...(statusNote !== null ? { statusNote } : {}),
        isSlowSearch: false,
      });

      stageEnergySV.set(
        withTiming(STAGE_ENERGY[nextStage], {
          duration: 420,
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
          updateStage(nextStage, nextIntent);
        },
      });

      clearSlowSearchTimer();
      if (controller.signal.aborted || didNavigateRef.current) return;

      if (result.ok) {
        const preview = toMatchedPreview(
          result.track,
          result.queueLength,
          result.intent.displayLabel,
          result.intent.artistHint,
        );
        updateStage(
          "starting",
          result.intent,
          preview,
          result.statusNote ?? null,
        );
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});

        exitTimeout = setTimeout(() => {
          if (controller.signal.aborted || didNavigateRef.current) return;
          exitSV.set(
            withTiming(0, {
              duration: EXIT_FADE_MS,
              easing: Easing.out(Easing.cubic),
            }),
          );
        }, CONFIRMATION_HOLD_MS - EXIT_FADE_MS);

        finishTimeout = setTimeout(() => {
          if (controller.signal.aborted || didNavigateRef.current) return;
          didNavigateRef.current = true;
          router.replace("/secure/Home");
        }, CONFIRMATION_HOLD_MS);
        return;
      }

      if (result.reason === "aborted") {
        return;
      }

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning,
      ).catch(() => {});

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
      clearSlowSearchTimer();
      if (exitTimeout) clearTimeout(exitTimeout);
      if (finishTimeout) clearTimeout(finishTimeout);
      controller.abort();
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (!didNavigateRef.current) {
        handledKeyRef.current = null;
      }
    };
  }, [
    isNavReady,
    commandKey,
    q,
    focus,
    playlist,
    artist,
    genre,
    title,
    stageEnergySV,
    exitSV,
  ]);

  const cancel = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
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
