import { Text, StyleSheet } from "react-native";

const HighlightedText = ({ title, search = "", isCurrent }) => {
    const cleanSearch = (search || "").trim();
    const titleStr = typeof title === "string" ? title : String(title || "");
    if (cleanSearch === "")
        return (
            <Text
                numberOfLines={2}
                style={[
                    styles.title,
                    { color: isCurrent ? "rgb(246,7,135)" : "white" }
                ]}
            >
                {titleStr}
            </Text>
        );

    const escaped = cleanSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(${escaped})`, "gi");
    const parts = titleStr.split(regex);

    return (
        <Text
            numberOfLines={2}
            style={[
                styles.title,
                { color: isCurrent ? "rgb(246,7,135)" : "white" }
            ]}
        >
            {parts.map((part, index) =>
                part.toLowerCase() === cleanSearch.toLowerCase() ? (
                    <Text
                        key={index}
                        style={[styles.title, { color: "rgb(246,7,135)" }]}
                    >
                        {part}
                    </Text>
                ) : (
                    <Text key={index}>{part}</Text>
                )
            )}
        </Text>
    );
};

const styles = StyleSheet.create({
    title: {
        color: "white",
        flexShrink: 1,
        fontSize: 14.5,
        lineHeight: 19,
        fontWeight: "bold",
        paddingRight: 4
    }
});

export default HighlightedText;
