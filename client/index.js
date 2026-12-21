import 'expo-router/entry';
import { registerWidgetTaskHandler } from 'react-native-android-widget';
import { widgetTaskHandler } from './src/widgets/widgetTaskHandler';

registerWidgetTaskHandler(widgetTaskHandler);
// TEMP (widget step 1.2): proves the music-widget native module is linked. Removed in a later step.
try {
  const { ping } = require('./modules/music-widget');
  console.log('[MusicWidget]', ping());
} catch (e) {
  console.log('[MusicWidget] load failed', String(e));
}
