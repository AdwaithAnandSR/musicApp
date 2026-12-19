import { View, Text, StyleSheet } from "react-native";

import { useOptionalTheme } from "@context/ThemeContext";
import { useMultiSelect } from "@store/appState.store.js";

const SelectionCheckmark = ({ songId }) => {
    const theme = useOptionalTheme();
    const isSelected = useMultiSelect((state) =>
        Boolean(state.selectedIds[songId]),
    );

    if (!isSelected) return null;

    return (
        <View style={styles.checkBoxContainer}>
            <Text
                style={[
                    styles.checkMark,
                    { color: theme?.colors.accent ?? "rgb(246,7,135)" },
                ]}
            >
                ✓
            </Text>
        </View>
    );
};

const styles = StyleSheet.create({
    checkBoxContainer: {
        marginLeft: 10,
    },
    checkMark: {
        color: "rgb(246,7,135)",
        fontWeight: "bold",
    },
});

export default SelectionCheckmark;
