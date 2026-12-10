import React from "react";
import { View } from "react-native";
import { Stack } from "expo-router";

import Toast from "@services/Toast.js";
import PopUpOptions from "@components/PopUpOptions.jsx";

const _layout = () => {
    return (
        <View style={{ flex: 1, backgroundColor: "black" }}>
            <Stack
                screenOptions={{
                    headerShown: false,
                    animation: "none"
                }}
            >
                <Stack.Screen name="(tabs)" />
                <Stack.Screen
                    name="(trackFullView)/TrackControllerFullView"
                    options={{
                        presentation: "transparentModal",
                        animation: "slide_from_bottom",
                        headerShown: false
                    }}
                />

                <Stack.Screen
                    name="others/AddPlaylist"
                    options={{
                        animation: "slide_from_right"
                    }}
                />
                <Stack.Screen
                    name="others/Youtube"
                    options={{
                        animation: "slide_from_right"
                    }}
                />
                <Stack.Screen
                    name="others/SongMetadata"
                    options={{
                        animation: "slide_from_right"
                    }}
                />
            </Stack>
            <PopUpOptions />
            <Toast />
        </View>
    );
};

export default _layout;
