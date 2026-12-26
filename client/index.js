import 'expo-router/entry';
import { AppRegistry } from 'react-native';
import { registerWidgetTaskHandler } from 'react-native-android-widget';
import { widgetTaskHandler } from './src/widgets/widgetTaskHandler';

registerWidgetTaskHandler(widgetTaskHandler);

const WIDGET_RESUME_ACTION_MAP = {
  TOGGLE: 'play_pause',
  PLAY: 'play_pause',
  NEXT: 'next',
  PREVIOUS: 'prev',
};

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
  const target = WIDGET_RESUME_ACTION_MAP[normalizedAction.toUpperCase()];
  if (!target) return;

  try {
    const { handleWidgetAction } = require('./src/services/widgetService.js');
    await handleWidgetAction(target, data, {});
  } catch (error) {
    console.warn('Widget resume headless action failed:', error);
  }
});
