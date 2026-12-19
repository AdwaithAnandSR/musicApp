import { useMemo } from "react";
import { Text, StyleSheet } from "react-native";

import { useOptionalTheme } from "@context/ThemeContext";

const HighlightedText = ({ title, search = "", isCurrent }) => {
    const theme = useOptionalTheme();
    const accentColor = theme?.colors.accent ?? "rgb(246,7,135)";
    const primaryTextColor = theme?.colors.textPrimary ?? "white";
    const cleanSearch = typeof search === "string" ? search.trim() : "";
    const titleStr = typeof title === "string" ? title : String(title || "");

    const matcher = useMemo(() => {
        if (!cleanSearch) return null;

        const rawTokens = cleanSearch.split(/\s+/).filter(Boolean);
        if (rawTokens.length === 0) return null;

        const minLen = rawTokens.length === 1 ? 1 : 2;
        let filtered = rawTokens.filter((tok) => tok.length >= minLen);
        if (filtered.length === 0) {
            filtered = rawTokens;
        }

        const uniqueMap = new Map();
        for (const tok of filtered) {
            const lower = tok.toLowerCase();
            if (!uniqueMap.has(lower)) {
                uniqueMap.set(lower, tok);
            }
        }

        // Longest tokens first so multi-char matches take precedence over shorter substrings.
        const uniqueLower = Array.from(uniqueMap.keys()).sort(
            (a, b) => b.length - a.length,
        );
        const escaped = uniqueLower.map((tok) =>
            tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        );

        return {
            regex: new RegExp(`(${escaped.join("|")})`, "gi"),
            tokenSet: new Set(uniqueLower),
        };
    }, [cleanSearch]);

    if (!matcher) {
        return (
            <Text
                numberOfLines={2}
                style={[
                    styles.title,
                    { color: isCurrent ? accentColor : primaryTextColor }
                ]}
            >
                {titleStr}
            </Text>
        );
    }

    const parts = titleStr.split(matcher.regex);

    return (
        <Text
            numberOfLines={2}
            style={[
                styles.title,
                { color: isCurrent ? accentColor : primaryTextColor }
            ]}
        >
            {parts.map((part, index) =>
                matcher.tokenSet.has(part.toLowerCase()) ? (
                    <Text
                        key={index}
                        style={[styles.title, { color: accentColor }]}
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
