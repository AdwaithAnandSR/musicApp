import 'expo-router/entry';
import { AppRegistry } from 'react-native';

const WIDGET_RESUME_ACTION_MAP = {
  TOGGLE: 'play_pause',
  PLAY: 'play_pause',
  NEXT: 'next',
  PREVIOUS: 'prev',
};

const WIDGET_DIRECT_ACTIONS = new Set([
  'play_pause',
  'next',
  'prev',
  'open_app',
  'download',
  'fav',
  'random',
  'timer',
  'exit_to_controls',
  'back_to_playlists',
  'load_more_songs',
  'select_playlist',
  'play_song',
]);

AppRegistry.registerHeadlessTask('MusicWidgetResume', () => async (data) => {
  const rawAction = String(data?.action || '').trim();
  if (!rawAction) return;

  if (rawAction === 'wake') {
    try {
      const { usePlayer } = require('./src/store/player.js');
      const deadline = Date.now() + 60000;
      while (Date.now() < deadline) {
        const state = usePlayer.getState();
        if (state?._nativeConnected) {
          const boundary = state._nativeQueueBoundaryState;
          if (boundary !== 'fetching' && boundary !== 'retrying') return;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    } catch (error) {
      console.warn('Widget queue continuation wake failed:', error);
    }
    return;
  }

  const normalizedAction = rawAction.startsWith('expo.modules.music.')
    ? rawAction.slice('expo.modules.music.'.length)
    : rawAction;
  const upperAction = normalizedAction.toUpperCase();
  const lowerAction = normalizedAction.toLowerCase();
  const target =
    WIDGET_RESUME_ACTION_MAP[upperAction] ||
    (WIDGET_DIRECT_ACTIONS.has(lowerAction) ? lowerAction : null);
  if (!target) return;

  const rawWidgetData = data?.widgetData;
  let payload = null;
  if (typeof rawWidgetData === 'string' && rawWidgetData.trim()) {
    try {
      payload = JSON.parse(rawWidgetData);
    } catch (_) {}
  } else if (rawWidgetData && typeof rawWidgetData === 'object') {
    payload = rawWidgetData;
  }
  if (payload && typeof payload === 'object') {
    if (payload.playlistId != null) {
      data.playlistId = String(payload.playlistId);
    }
    if (payload.songId != null) {
      data.songId = String(payload.songId);
    }
  }

  try {
    const { handleWidgetAction } = require('./src/services/widgetService.js');
    await handleWidgetAction(target, data, {});
  } catch (error) {
    console.warn('Widget resume headless action failed:', error);
  }
});
