#!/usr/bin/env bash
# Step 1.1: create the music-widget local Expo module skeleton (Android only).
# Run from the Expo app root (the folder that contains app.json).
set -e
[ -f app.json ] || { echo "ERROR: run this from the Expo app root (app.json not found)"; exit 1; }
[ ! -e modules/music-widget ] || { echo "ERROR: modules/music-widget already exists"; exit 1; }

M=modules/music-widget
A=$M/android
K=$A/src/main/java/expo/modules/musicwidget
R=$A/src/main/res
mkdir -p "$K" "$R/layout" "$R/xml" "$R/values" "$R/drawable"

cat > $M/expo-module.config.json <<'EOF'
{
  "platforms": ["android"],
  "android": {
    "modules": ["expo.modules.musicwidget.MusicWidgetModule"]
  }
}
EOF

cat > $M/index.ts <<'EOF'
import { requireOptionalNativeModule } from "expo-modules-core";

type MusicWidgetNative = {
  ping(): string;
};

const native = requireOptionalNativeModule<MusicWidgetNative>("MusicWidget");

export function ping(): string {
  return native ? native.ping() : "native-module-missing";
}

export default native;
EOF

cat > $A/build.gradle <<'EOF'
plugins {
  id 'com.android.library'
  id 'expo-module-gradle-plugin'
}

group = 'expo.modules.musicwidget'
version = '1.0.0'

android {
  namespace "expo.modules.musicwidget"
  defaultConfig {
    versionCode 1
    versionName "1.0.0"
  }
}

dependencies {
  implementation 'androidx.core:core-ktx:1.15.0'
}
EOF

cat > $A/src/main/AndroidManifest.xml <<'EOF'
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application>
    <receiver
      android:name="expo.modules.musicwidget.HeroWidgetProvider"
      android:exported="false"
      android:label="@string/mw_hero_label">
      <intent-filter>
        <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
      </intent-filter>
      <meta-data
        android:name="android.appwidget.provider"
        android:resource="@xml/mw_hero_info" />
    </receiver>
  </application>
</manifest>
EOF

cat > $K/MusicWidgetModule.kt <<'EOF'
package expo.modules.musicwidget

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MusicWidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MusicWidget")

    Function("ping") {
      "pong from MusicWidget native module"
    }
  }
}
EOF

cat > $K/PlaybackActions.kt <<'EOF'
package expo.modules.musicwidget

import android.app.PendingIntent
import android.content.Context
import android.content.Intent

/**
 * Sends the same actions expo-audio's own notification buttons use to its
 * AudioControlsService. No JS runtime is involved.
 */
object PlaybackActions {
  const val SERVICE_CLASS = "expo.modules.audio.service.AudioControlsService"

  const val PLAY = "expo.modules.audio.action.PLAY"
  const val PAUSE = "expo.modules.audio.action.PAUSE"
  const val TOGGLE = "expo.modules.audio.action.TOGGLE"
  const val SEEK_FORWARD = "expo.modules.audio.action.SEEK_FORWARD"
  const val SEEK_BACKWARD = "expo.modules.audio.action.SEEK_BACKWARD"
  const val NEXT_TRACK = "expo.modules.audio.action.NEXT_TRACK"
  const val PREVIOUS_TRACK = "expo.modules.audio.action.PREVIOUS_TRACK"

  fun serviceIntent(context: Context, action: String): PendingIntent {
    val intent = Intent()
      .setClassName(context.packageName, SERVICE_CLASS)
      .setAction(action)
    return PendingIntent.getService(
      context,
      action.hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  fun openAppIntent(context: Context): PendingIntent? {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?: return null
    return PendingIntent.getActivity(
      context,
      0,
      launch,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }
}
EOF

cat > $K/WidgetRenderer.kt <<'EOF'
package expo.modules.musicwidget

import android.content.Context
import android.widget.RemoteViews

object WidgetRenderer {
  fun buildHero(context: Context): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.mw_hero)

    views.setTextViewText(R.id.mw_title, "Music widget v2")
    views.setTextViewText(R.id.mw_artist, "Skeleton build")
    views.setImageViewResource(R.id.mw_play, R.drawable.mw_ic_play)

    views.setOnClickPendingIntent(
      R.id.mw_prev,
      PlaybackActions.serviceIntent(context, PlaybackActions.PREVIOUS_TRACK)
    )
    views.setOnClickPendingIntent(
      R.id.mw_play,
      PlaybackActions.serviceIntent(context, PlaybackActions.TOGGLE)
    )
    views.setOnClickPendingIntent(
      R.id.mw_next,
      PlaybackActions.serviceIntent(context, PlaybackActions.NEXT_TRACK)
    )
    PlaybackActions.openAppIntent(context)?.let {
      views.setOnClickPendingIntent(R.id.mw_scrim, it)
    }

    return views
  }
}
EOF

cat > $K/HeroWidgetProvider.kt <<'EOF'
package expo.modules.musicwidget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context

class HeroWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    for (id in appWidgetIds) {
      appWidgetManager.updateAppWidget(id, WidgetRenderer.buildHero(context))
    }
  }
}
EOF

cat > $R/xml/mw_hero_info.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:minWidth="250dp"
    android:minHeight="110dp"
    android:targetCellWidth="4"
    android:targetCellHeight="2"
    android:minResizeWidth="110dp"
    android:minResizeHeight="40dp"
    android:resizeMode="horizontal|vertical"
    android:updatePeriodMillis="0"
    android:widgetCategory="home_screen"
    android:initialLayout="@layout/mw_hero"
    android:previewLayout="@layout/mw_hero"
    android:description="@string/mw_hero_description" />
EOF

cat > $R/values/strings.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="mw_hero_label">Music Hero (v2)</string>
    <string name="mw_hero_description">Full-artwork player with controls</string>
    <string name="mw_cd_prev">Previous track</string>
    <string name="mw_cd_play">Play or pause</string>
    <string name="mw_cd_next">Next track</string>
    <string name="mw_default_title">Nothing playing</string>
    <string name="mw_default_artist">Tap to open Music</string>
</resources>
EOF

cat > $R/layout/mw_hero.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@android:id/background"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="@drawable/mw_bg_card">

    <ImageView
        android:id="@+id/mw_art"
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:contentDescription="@null"
        android:scaleType="centerCrop"
        android:src="@drawable/mw_art_placeholder" />

    <ImageView
        android:id="@+id/mw_scrim"
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:contentDescription="@null"
        android:scaleType="fitXY"
        android:src="@drawable/mw_scrim" />

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:gravity="bottom"
        android:orientation="vertical"
        android:padding="14dp">

        <TextView
            android:id="@+id/mw_title"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:ellipsize="end"
            android:maxLines="1"
            android:text="@string/mw_default_title"
            android:textColor="#FFFFFFFF"
            android:textSize="16sp"
            android:textStyle="bold" />

        <TextView
            android:id="@+id/mw_artist"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:ellipsize="end"
            android:maxLines="1"
            android:text="@string/mw_default_artist"
            android:textColor="#B3FFFFFF"
            android:textSize="12sp" />

        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="8dp"
            android:gravity="center_vertical"
            android:orientation="horizontal">

            <ImageButton
                android:id="@+id/mw_prev"
                android:layout_width="44dp"
                android:layout_height="44dp"
                android:background="@drawable/mw_btn_ripple"
                android:contentDescription="@string/mw_cd_prev"
                android:padding="10dp"
                android:scaleType="fitCenter"
                android:src="@drawable/mw_ic_prev" />

            <ImageButton
                android:id="@+id/mw_play"
                android:layout_width="48dp"
                android:layout_height="48dp"
                android:layout_marginStart="8dp"
                android:layout_marginEnd="8dp"
                android:background="@drawable/mw_btn_play_bg"
                android:contentDescription="@string/mw_cd_play"
                android:padding="12dp"
                android:scaleType="fitCenter"
                android:src="@drawable/mw_ic_play"
                android:tint="#FF18181B" />

            <ImageButton
                android:id="@+id/mw_next"
                android:layout_width="44dp"
                android:layout_height="44dp"
                android:background="@drawable/mw_btn_ripple"
                android:contentDescription="@string/mw_cd_next"
                android:padding="10dp"
                android:scaleType="fitCenter"
                android:src="@drawable/mw_ic_next" />
        </LinearLayout>
    </LinearLayout>
</FrameLayout>
EOF

cat > $R/drawable/mw_bg_card.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android"
    android:shape="rectangle">
    <solid android:color="#FF121214" />
</shape>
EOF

cat > $R/drawable/mw_art_placeholder.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android"
    android:shape="rectangle">
    <solid android:color="#FF1F1F23" />
</shape>
EOF

cat > $R/drawable/mw_scrim.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android"
    android:shape="rectangle">
    <gradient
        android:angle="90"
        android:centerColor="#66000000"
        android:endColor="#14000000"
        android:startColor="#CC000000" />
</shape>
EOF

cat > $R/drawable/mw_btn_ripple.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<ripple xmlns:android="http://schemas.android.com/apk/res/android"
    android:color="#33FFFFFF">
    <item android:id="@android:id/mask">
        <shape android:shape="oval">
            <solid android:color="#FFFFFFFF" />
        </shape>
    </item>
</ripple>
EOF

cat > $R/drawable/mw_btn_play_bg.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<ripple xmlns:android="http://schemas.android.com/apk/res/android"
    android:color="#33000000">
    <item>
        <shape android:shape="oval">
            <solid android:color="#FFFFFFFF" />
        </shape>
    </item>
    <item android:id="@android:id/mask">
        <shape android:shape="oval">
            <solid android:color="#FFFFFFFF" />
        </shape>
    </item>
</ripple>
EOF

cat > $R/drawable/mw_ic_play.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M8,5.14v14l11,-7 -11,-7z" />
</vector>
EOF

cat > $R/drawable/mw_ic_pause.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M6,19h4V5H6v14zM14,5v14h4V5h-4z" />
</vector>
EOF

cat > $R/drawable/mw_ic_prev.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M6,6h2v12H6V6zM9.5,12l8.5,6V6l-8.5,6z" />
</vector>
EOF

cat > $R/drawable/mw_ic_next.xml <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M6,18l8.5,-6L6,6v12zM16,6v12h2V6h-2z" />
</vector>
EOF

echo
echo "=== created files ==="
find "$M" -type f | sort
echo
echo "=== validation ==="
node -e "JSON.parse(require('fs').readFileSync('$M/expo-module.config.json','utf8')); console.log('OK expo-module.config.json')"
if command -v python3 >/dev/null 2>&1; then
  for f in $(find "$M" -name '*.xml' | sort); do
    python3 -c "import sys, xml.dom.minidom as m; m.parse(sys.argv[1])" "$f" && echo "OK $f" || echo "BAD XML $f"
  done
else
  echo "python3 not found: XML well-formedness check skipped"
fi
echo
git status --short || true
