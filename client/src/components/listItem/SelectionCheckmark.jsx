import { View, Text, StyleSheet } from "react-native";

import { useMultiSelect } from "@store/appState.store.js";

const SelectionCheckmark = ({ songId }) => {
    const isSelected = useMultiSelect((state) =>
        Boolean(state.selectedIds[songId]),
    );

    if (!isSelected) return null;

    return (
        <View style={styles.checkBoxContainer}>
            <Text style={styles.checkMark}>✓</Text>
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
