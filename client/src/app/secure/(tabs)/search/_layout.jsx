import { Stack } from "expo-router";

const _layout = () => {
    return (
        <Stack
            initialRouteName="Search"
            screenOptions={{
                headerShown: false,
                animation: "slide_from_right",
                contentStyle: {
      backgroundColor: "transparent",
    },
            }}
        />
    );
};

export default _layout;
