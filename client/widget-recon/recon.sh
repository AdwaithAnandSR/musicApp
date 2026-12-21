#!/usr/bin/env bash
set +e
sec() { echo; echo "=== $1 ==="; }

sec "git"
git status --short | head -20
git branch --show-current
git log -1 --oneline

sec "node / npm"
node -v
npm -v

sec "package versions"
for p in expo react-native expo-audio expo-modules-core react-native-android-widget react-native-mmkv; do
  printf "%s: " "$p"
  node -p "JSON.parse(require('fs').readFileSync('node_modules/$p/package.json','utf8')).version" 2>&1
done

sec "app root listing"
ls -la

sec "native projects present?"
ls android 2>&1 | head -20
ls ios 2>&1 | head -5

sec "gradle files (only if android/ exists)"
for f in android/build.gradle android/settings.gradle android/gradle.properties android/gradle/wrapper/gradle-wrapper.properties; do
  echo "--- $f ---"
  [ -f "$f" ] && cat "$f" || echo "(missing)"
done
echo "--- android/app/build.gradle (first 120 lines) ---"
[ -f android/app/build.gradle ] && sed -n 1,120p android/app/build.gradle || echo "(missing)"

sec "expo-audio android sources"
find node_modules/expo-audio/android -name "*.kt" | sort
echo "--- manifest ---"
cat node_modules/expo-audio/android/src/main/AndroidManifest.xml 2>&1
echo "--- build.gradle ---"
cat node_modules/expo-audio/android/build.gradle 2>&1

sec "expo-audio media session usage"
grep -rn "MediaSessionService\|MediaLibraryService\|SessionToken\|MediaSession\|MediaController\|setSessionActivity\|CommandButton\|SessionCommand" node_modules/expo-audio/android/src --include=*.kt 2>&1 | head -80

sec "expo-audio service class source"
for f in $(grep -rl "MediaSessionService\|MediaLibraryService" node_modules/expo-audio/android/src --include=*.kt 2>/dev/null | head -3); do
  echo "--- $f ---"
  sed -n 1,200p "$f"
done

sec "local modules and autolinking"
ls modules 2>&1
ls patches 2>&1
grep -n "autolinking" -A8 package.json

sec "app.json android block and plugin names"
node -p "JSON.stringify(require('./app.json').expo.android, null, 2)"
node -e "const a=require('./app.json').expo; console.log(JSON.stringify(a.plugins.map(p=>Array.isArray(p)?p[0]:p)))"

sec "existing widget references"
ls src/widgets 2>&1
grep -rn "react-native-android-widget" --include=*.js --include=*.jsx --include=*.ts --include=*.tsx --include=*.json . 2>/dev/null | grep -v node_modules | head -20

sec "tools"
java -version 2>&1
echo "ANDROID_HOME=$ANDROID_HOME"
echo "ANDROID_SDK_ROOT=$ANDROID_SDK_ROOT"
ls "$ANDROID_HOME/platforms" 2>&1 | head
which adb
adb devices 2>&1
