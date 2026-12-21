#!/usr/bin/env bash
set +e
sec() { echo; echo "=== $1 ==="; }

sec "fingerprints (lines, md5 first 8)"
for f in src/widgets/MusicWidget.tsx src/widgets/widgetTaskHandler.tsx src/services/widgetService.js src/store/player.js src/player/audioEngine.js src/player/queueManager.js src/player/sleepTimer.js src/app/_layout.jsx index.js app.json package.json eas.json src/app/secure/others/AddPlaylist.jsx; do
  if [ -f "$f" ]; then
    printf "%s  %s lines  %s\n" "$f" "$(wc -l < "$f")" "$(md5sum < "$f" | cut -c1-8)"
  else
    echo "$f  MISSING"
  fi
done

sec "package.json"
cat package.json

sec "git history"
git log --oneline | head -20
git branch -a
git rev-parse --show-toplevel

sec "source tree (no assets)"
find src -type f | grep -v "/assets/" | sort

sec "todo.txt"
cat todo.txt

sec "eas.json"
cat eas.json

sec "widget references in src"
grep -rniE "widget" src -l

sec "widget usage in AddPlaylist.jsx"
grep -n -i "widget" src/app/secure/others/AddPlaylist.jsx

sec "expo-audio pristine source from npm"
VER=$(node -p "((require('./package.json').dependencies||{})['expo-audio']||'').replace(/[^0-9.]/g,'')")
echo "expo-audio version in package.json: $VER"
T="${TMPDIR:-/tmp}/ea"
rm -rf "$T"
mkdir -p "$T"
( cd "$T" && npm pack "expo-audio@$VER" 2>&1 | tail -2 && tar xzf expo-audio-*.tgz )
E="$T/package"
find "$E/android" -name "*.kt" | sort
echo "--- manifest ---"
cat "$E/android/src/main/AndroidManifest.xml"
echo "--- build.gradle ---"
cat "$E/android/build.gradle"
echo "--- media session usage ---"
grep -rn "MediaSessionService\|MediaLibraryService\|SessionToken\|MediaSession\|MediaController\|setSessionActivity\|CommandButton\|SessionCommand" "$E/android/src" --include=*.kt | head -80
echo "--- service class source ---"
for f in $(grep -rl "MediaSessionService\|MediaLibraryService" "$E/android/src" --include=*.kt | head -3); do
  echo "--- $f ---"
  sed -n 1,220p "$f"
done
