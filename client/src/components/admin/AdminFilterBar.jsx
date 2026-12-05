import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

const PINK = "#f9c1e9";
const DEFAULT_FILTERS = ["All", "Pending", "Verified"];

const AdminFilterBar = ({
    filters = DEFAULT_FILTERS,
    activeFilter,
    pendingCount,
    onSelectFilter,
}) => {
    return (
        <View style={styles.filterRow}>
            {filters.map((f) => (
                <TouchableOpacity
                    key={f}
                    style={[
                        styles.filterBtn,
                        activeFilter === f && styles.filterBtnActive,
                    ]}
                    onPress={() => onSelectFilter(f)}
                >
                    <Text
                        style={[
                            styles.filterText,
                            activeFilter === f && styles.filterTextActive,
                        ]}
                    >
                        {f}
                        {f === "Pending" && pendingCount > 0
                            ? ` (${pendingCount})`
                            : ""}
                    </Text>
                </TouchableOpacity>
            ))}
        </View>
    );
};

const styles = StyleSheet.create({
    filterRow: {
        flexDirection: "row",
        paddingHorizontal: 16,
        paddingVertical: 12,
        gap: 8,
        borderBottomWidth: 1,
        borderBottomColor: "#111",
    },
    filterBtn: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 20,
        backgroundColor: "#111",
        borderWidth: 1,
        borderColor: "#222",
    },
    filterBtnActive: {
        backgroundColor: PINK,
        borderColor: PINK,
    },
    filterText: {
        color: "#666",
        fontSize: 13,
        fontWeight: "600",
    },
    filterTextActive: {
        color: "#000",
    },
});

export default AdminFilterBar;
