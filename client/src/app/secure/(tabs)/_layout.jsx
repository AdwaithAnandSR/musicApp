import { View } from "react-native";
import { NativeTabs } from "expo-router/native-tabs";

import { useAppStatus } from "@store/appState.store.js";
import TrackControllerMinView from "../../../components/TrackControllerMinView.jsx";

const Layout = () => {
  const isAdmin = useAppStatus((state) => state.user?.role === "admin");

  return (
    <View style={{ flex: 1, backgroundColor: "black" }}>
      <NativeTabs
        
        rippleColor="transparent"
        labelVisibilityMode="unlabeled"
        minimizeBehavior="onScrollDown"
        backgroundColor="black"
        disableAutomaticContentInsets
      >
        <NativeTabs.Trigger name="Home">
          <NativeTabs.Trigger.Icon md="music_note" sf="music.note" />
        </NativeTabs.Trigger>

        <NativeTabs.Trigger name="search">
          <NativeTabs.Trigger.Icon md="search" sf="magnifyingglass" />
        </NativeTabs.Trigger>

        <NativeTabs.Trigger name="playlists">
          <NativeTabs.Trigger.Icon md="queue_music" sf="music.note.list" />
        </NativeTabs.Trigger>

        {isAdmin && (
          <NativeTabs.Trigger name="AdminPanel">
            <NativeTabs.Trigger.Icon
              md="admin_panel_settings"
              sf="shield.lefthalf.filled"
            />
          </NativeTabs.Trigger>
        )}
      </NativeTabs>

      <TrackControllerMinView />
    </View>
  );
};

export default Layout;
