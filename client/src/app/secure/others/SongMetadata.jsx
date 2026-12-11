import React, { useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Clipboard,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { Directory, File } from "expo-file-system";
import { router } from "expo-router";

import {
    fetchSongsWithoutMetadata,
    saveSongsMetadata,
} from "@controllers/admin.js";
import { useAppStatus } from "@store/appState.store.js";

const PINK = "#f9c1e9";
const MAX_BATCH_SIZE = 500;

const errorMessage = (error, fallback) =>
    error?.response?.data?.message || error?.message || fallback;

const isPickerCancellation = error =>
    error?.message?.toLowerCase().includes("cancel");

const SongMetadata = () => {
    const isAdmin = useAppStatus(state => state.user?.role === "admin");
    const [skip, setSkip] = useState("0");
    const [limit, setLimit] = useState("50");
    const [exportJson, setExportJson] = useState("");
    const [exportSummary, setExportSummary] = useState(null);
    const [isFetching, setIsFetching] = useState(false);
    const [isSavingFile, setIsSavingFile] = useState(false);
    const [importText, setImportText] = useState("");
    const [importSource, setImportSource] = useState("");
    const [importResult, setImportResult] = useState(null);
    const [isReadingFile, setIsReadingFile] = useState(false);
    const [isImporting, setIsImporting] = useState(false);

    const handleFetch = async () => {
        const parsedSkip = Number(skip);
        const parsedLimit = Number(limit);

        if (
            !Number.isSafeInteger(parsedSkip) ||
            parsedSkip < 0 ||
            !Number.isSafeInteger(parsedLimit) ||
            parsedLimit < 1 ||
            parsedLimit > MAX_BATCH_SIZE
        ) {
            Alert.alert(
                "Invalid batch",
                `Skip must be 0 or greater. Limit must be between 1 and ${MAX_BATCH_SIZE}.`,
            );
            return;
        }

        setIsFetching(true);
        try {
            const data = await fetchSongsWithoutMetadata({
                skip: parsedSkip,
                limit: parsedLimit,
            });
            const songs = Array.isArray(data.songs) ? data.songs : [];
            setExportJson(`${JSON.stringify(songs, null, 2)}\n`);
            setExportSummary({
                exported: songs.length,
                totalRemaining: data.totalRemaining ?? 0,
                nextSkip: data.nextSkip ?? parsedSkip + songs.length,
            });
        } catch (error) {
            Alert.alert(
                "Export failed",
                errorMessage(error, "Failed to fetch songs without metadata."),
            );
        } finally {
            setIsFetching(false);
        }
    };

    const handleCopy = () => {
        if (!exportJson) return;
        Clipboard.setString(exportJson);
        Alert.alert("Copied", "The exported JSON is on your clipboard.");
    };

    const handleDownload = async () => {
        if (!exportJson) return;

        setIsSavingFile(true);
        try {
            const directory = await Directory.pickDirectoryAsync();
            const file = directory.createFile(
                `songs-without-metadata-${Date.now()}.json`,
                "application/json",
            );
            await file.write(exportJson);
            Alert.alert(
                "JSON saved",
                `${file.name} was saved to the selected device folder.`,
            );
        } catch (error) {
            if (!isPickerCancellation(error)) {
                Alert.alert(
                    "Save failed",
                    errorMessage(error, "Could not save the JSON file."),
                );
            }
        } finally {
            setIsSavingFile(false);
        }
    };

    const handleChooseFile = async () => {
        setIsReadingFile(true);
        try {
            const picked = await File.pickFileAsync({
                mimeTypes: ["application/json", "text/json", "text/plain"],
            });
            if (picked.canceled || !picked.result) return;

            const contents = await picked.result.text();
            setImportText(contents);
            setImportSource(picked.result.name || "Selected JSON file");
            setImportResult(null);
        } catch (error) {
            if (!isPickerCancellation(error)) {
                Alert.alert(
                    "Could not read file",
                    errorMessage(error, "Choose a valid JSON text file."),
                );
            }
        } finally {
            setIsReadingFile(false);
        }
    };

    const saveItems = async items => {
        setIsImporting(true);
        try {
            const result = await saveSongsMetadata(items);
            setImportResult(result);
            setImportText("");
            setImportSource("");

            const details = [
                `Matched: ${result.matched ?? 0}`,
                `Modified: ${result.modified ?? 0}`,
                `Skipped: ${result.skipped?.length ?? 0}`,
            ].join("\n");
            Alert.alert("Metadata saved", details);
        } catch (error) {
            Alert.alert(
                "Import failed",
                errorMessage(error, "Failed to save song metadata."),
            );
        } finally {
            setIsImporting(false);
        }
    };

    const handleImport = () => {
        let items;
        try {
            items = JSON.parse(importText);
        } catch {
            Alert.alert("Invalid JSON", "Paste or choose a valid JSON file.");
            return;
        }

        if (!Array.isArray(items) || items.length === 0) {
            Alert.alert(
                "Invalid format",
                "The JSON must be a non-empty array of song metadata items.",
            );
            return;
        }

        if (items.length > MAX_BATCH_SIZE) {
            Alert.alert(
                "Batch too large",
                `Import at most ${MAX_BATCH_SIZE} items at a time.`,
            );
            return;
        }

        Alert.alert(
            "Save metadata",
            `Update songs using the ${items.length} item${items.length === 1 ? "" : "s"} in this file?`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Save",
                    onPress: () => saveItems(items),
                },
            ],
        );
    };

    if (!isAdmin) {
        return (
            <View style={styles.accessContainer}>
                <Text style={styles.accessTitle}>Admin access required</Text>
                <TouchableOpacity onPress={() => router.back()}>
                    <Text style={styles.backText}>{"< Back"}</Text>
                </TouchableOpacity>
            </View>
        );
    }

    return (
        <KeyboardAvoidingView
            style={styles.container}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
            <StatusBar barStyle="light-content" />
            <View style={styles.header}>
                <TouchableOpacity
                    onPress={() => router.back()}
                    style={styles.backButton}
                >
                    <Text style={styles.backText}>{"< Back"}</Text>
                </TouchableOpacity>
                <Text style={styles.title}>Song Metadata</Text>
            </View>

            <ScrollView
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
            >
                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Export remaining songs</Text>
                    <Text style={styles.description}>
                        Fetch songs where metadata.generated_at does not exist.
                        Songs are ordered by ID for stable skip/limit batches.
                    </Text>

                    <View style={styles.row}>
                        <View style={styles.numberField}>
                            <Text style={styles.label}>Skip</Text>
                            <TextInput
                                style={styles.input}
                                value={skip}
                                onChangeText={setSkip}
                                keyboardType="number-pad"
                                placeholder="0"
                                placeholderTextColor="#666"
                            />
                        </View>
                        <View style={styles.numberField}>
                            <Text style={styles.label}>Limit (max {MAX_BATCH_SIZE})</Text>
                            <TextInput
                                style={styles.input}
                                value={limit}
                                onChangeText={setLimit}
                                keyboardType="number-pad"
                                placeholder="50"
                                placeholderTextColor="#666"
                            />
                        </View>
                    </View>

                    <TouchableOpacity
                        style={[styles.primaryButton, isFetching && styles.disabled]}
                        onPress={handleFetch}
                        disabled={isFetching}
                    >
                        {isFetching ? (
                            <ActivityIndicator color="#000" />
                        ) : (
                            <Text style={styles.primaryButtonText}>Fetch songs</Text>
                        )}
                    </TouchableOpacity>

                    {exportSummary && (
                        <View style={styles.summary}>
                            <Text style={styles.summaryText}>
                                Exported: {exportSummary.exported}
                            </Text>
                            <Text style={styles.summaryText}>
                                Total remaining: {exportSummary.totalRemaining}
                            </Text>
                            <Text style={styles.summaryText}>
                                Next skip: {exportSummary.nextSkip}
                            </Text>
                        </View>
                    )}

                    <TextInput
                        style={styles.preview}
                        value={exportJson}
                        placeholder="The exported JSON array will appear here."
                        placeholderTextColor="#555"
                        multiline
                        editable={false}
                        textAlignVertical="top"
                    />

                    <View style={styles.row}>
                        <TouchableOpacity
                            style={[
                                styles.secondaryButton,
                                styles.halfButton,
                                !exportJson && styles.disabled,
                            ]}
                            onPress={handleCopy}
                            disabled={!exportJson}
                        >
                            <Text style={styles.secondaryButtonText}>Copy JSON</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[
                                styles.secondaryButton,
                                styles.halfButton,
                                (!exportJson || isSavingFile) && styles.disabled,
                            ]}
                            onPress={handleDownload}
                            disabled={!exportJson || isSavingFile}
                        >
                            {isSavingFile ? (
                                <ActivityIndicator color={PINK} />
                            ) : (
                                <Text style={styles.secondaryButtonText}>
                                    Save JSON to device
                                </Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>

                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Import song metadata</Text>
                    <Text style={styles.description}>
                        Choose a JSON file or paste a non-empty array. Each item must
                        contain a valid _id and a metadata object. generated_at is
                        optional and defaults to the import time.
                    </Text>
                    <Text style={styles.formatExample}>
                        {'[{ "_id": "SONG_ID", "metadata": { "title": "..." } }]'}
                    </Text>

                    <TouchableOpacity
                        style={[styles.secondaryButton, isReadingFile && styles.disabled]}
                        onPress={handleChooseFile}
                        disabled={isReadingFile}
                    >
                        {isReadingFile ? (
                            <ActivityIndicator color={PINK} />
                        ) : (
                            <Text style={styles.secondaryButtonText}>
                                Choose JSON file
                            </Text>
                        )}
                    </TouchableOpacity>

                    {!!importSource && (
                        <Text style={styles.fileName}>File: {importSource}</Text>
                    )}

                    <TextInput
                        style={styles.importInput}
                        value={importText}
                        onChangeText={text => {
                            setImportText(text);
                            setImportSource("");
                            setImportResult(null);
                        }}
                        placeholder="Paste the JSON array here..."
                        placeholderTextColor="#555"
                        multiline
                        autoCapitalize="none"
                        autoCorrect={false}
                        textAlignVertical="top"
                    />

                    <TouchableOpacity
                        style={[
                            styles.primaryButton,
                            (!importText.trim() || isImporting) && styles.disabled,
                        ]}
                        onPress={handleImport}
                        disabled={!importText.trim() || isImporting}
                    >
                        {isImporting ? (
                            <ActivityIndicator color="#000" />
                        ) : (
                            <Text style={styles.primaryButtonText}>Save metadata</Text>
                        )}
                    </TouchableOpacity>

                    {importResult && (
                        <View style={styles.summary}>
                            <Text style={styles.summaryText}>
                                Items: {importResult.total ?? 0} · Matched: {importResult.matched ?? 0} · Modified: {importResult.modified ?? 0}
                            </Text>
                            {(importResult.skipped?.length ?? 0) > 0 && (
                                <Text style={styles.skippedText}>
                                    Skipped IDs: {importResult.skipped.join(", ")}
                                </Text>
                            )}
                        </View>
                    )}
                </View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: "#000",
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        paddingTop: 52,
        paddingHorizontal: 16,
        paddingBottom: 16,
        borderBottomWidth: 1,
        borderBottomColor: "#181818",
    },
    backButton: {
        marginRight: 12,
        paddingVertical: 4,
    },
    backText: {
        color: PINK,
        fontSize: 16,
    },
    title: {
        color: "#fff",
        fontSize: 22,
        fontWeight: "700",
    },
    content: {
        padding: 16,
        paddingBottom: 110,
        gap: 18,
    },
    section: {
        backgroundColor: "#101010",
        borderColor: "#222",
        borderWidth: 1,
        borderRadius: 12,
        padding: 16,
    },
    sectionTitle: {
        color: PINK,
        fontSize: 18,
        fontWeight: "700",
        marginBottom: 8,
    },
    description: {
        color: "#999",
        fontSize: 13,
        lineHeight: 19,
        marginBottom: 16,
    },
    row: {
        flexDirection: "row",
        gap: 10,
    },
    numberField: {
        flex: 1,
    },
    label: {
        color: "#bbb",
        fontSize: 12,
        marginBottom: 6,
    },
    input: {
        backgroundColor: "#1b1b1b",
        borderColor: "#333",
        borderWidth: 1,
        borderRadius: 8,
        color: "#fff",
        paddingHorizontal: 12,
        paddingVertical: 10,
        marginBottom: 12,
    },
    primaryButton: {
        minHeight: 44,
        borderRadius: 8,
        backgroundColor: PINK,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 12,
        paddingVertical: 11,
        marginBottom: 12,
    },
    primaryButtonText: {
        color: "#000",
        fontWeight: "700",
    },
    secondaryButton: {
        minHeight: 44,
        borderRadius: 8,
        borderColor: "#51394c",
        borderWidth: 1,
        backgroundColor: "#21151e",
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 12,
        paddingVertical: 11,
        marginBottom: 12,
    },
    secondaryButtonText: {
        color: PINK,
        fontWeight: "600",
        textAlign: "center",
    },
    halfButton: {
        flex: 1,
    },
    disabled: {
        opacity: 0.45,
    },
    summary: {
        backgroundColor: "#171717",
        borderRadius: 8,
        padding: 12,
        marginBottom: 12,
        gap: 4,
    },
    summaryText: {
        color: "#ccc",
        fontSize: 13,
        lineHeight: 19,
    },
    preview: {
        height: 180,
        backgroundColor: "#080808",
        borderColor: "#292929",
        borderWidth: 1,
        borderRadius: 8,
        color: "#bbb",
        fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
        fontSize: 11,
        padding: 12,
        marginBottom: 12,
    },
    formatExample: {
        color: "#777",
        backgroundColor: "#080808",
        borderRadius: 6,
        fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
        fontSize: 11,
        padding: 10,
        marginBottom: 12,
    },
    fileName: {
        color: "#aaa",
        fontSize: 12,
        marginBottom: 10,
    },
    importInput: {
        height: 200,
        backgroundColor: "#080808",
        borderColor: "#333",
        borderWidth: 1,
        borderRadius: 8,
        color: "#fff",
        fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
        fontSize: 12,
        padding: 12,
        marginBottom: 12,
    },
    skippedText: {
        color: "#f0a500",
        fontSize: 12,
        lineHeight: 18,
    },
    accessContainer: {
        flex: 1,
        backgroundColor: "#000",
        alignItems: "center",
        justifyContent: "center",
        gap: 20,
    },
    accessTitle: {
        color: "#fff",
        fontSize: 18,
    },
});

export default SongMetadata;
