import React, { useState } from "react";
import {
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";

const DownloadOptionsModal = ({ visible, onClose, onSelect }) => {
    const [custom, setCustom] = useState("");
    const [concurrency, setConcurrency] = useState(1);
    const [downloadVideo, setDownloadVideo] = useState(false);
    const options = [15, 30, 50, 100];

    const handleSelect = (num) => {
        onSelect(num, concurrency, downloadVideo);
        onClose();
    };

    const handleCustomSubmit = () => {
        const num = parseInt(custom, 10);
        if (!Number.isNaN(num) && num > 0) {
            handleSelect(num);
        }
    };

    const customValid = Number.parseInt(custom, 10) > 0;

    return (
        <Modal
            visible={visible}
            transparent
            animationType="slide"
            onRequestClose={onClose}
        >
            <KeyboardAvoidingView
                behavior={Platform.OS === "ios" ? "padding" : "height"}
                style={styles.keyboardWrap}
            >
                <Pressable style={styles.overlay} onPress={onClose}>
                    <Pressable
                        style={styles.modalContent}
                        onPress={(e) => e.stopPropagation()}
                    >
                        <View style={styles.header}>
                            <Text style={styles.title}>Download Songs</Text>
                            <TouchableOpacity
                                onPress={onClose}
                                hitSlop={{
                                    top: 8,
                                    bottom: 8,
                                    left: 8,
                                    right: 8,
                                }}
                                accessibilityRole="button"
                                accessibilityLabel="Close download options"
                                style={styles.closeBtn}
                            >
                                <Ionicons
                                    name="close"
                                    size={18}
                                    color="#cbd5e1"
                                />
                            </TouchableOpacity>
                        </View>

                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                        >
                            <Text style={styles.subtitle}>
                                Parallel Downloads
                            </Text>
                            <View style={styles.concurrencyContainer}>
                                <TouchableOpacity
                                    style={styles.concurrencyBtn}
                                    onPress={() =>
                                        setConcurrency((prev) =>
                                            Math.max(1, prev - 1),
                                        )
                                    }
                                    accessibilityRole="button"
                                    accessibilityLabel="Decrease parallel downloads"
                                >
                                    <Ionicons
                                        name="remove"
                                        size={18}
                                        color="white"
                                    />
                                </TouchableOpacity>
                                <Text style={styles.concurrencyText}>
                                    {concurrency}
                                </Text>
                                <TouchableOpacity
                                    style={styles.concurrencyBtn}
                                    onPress={() =>
                                        setConcurrency((prev) => prev + 1)
                                    }
                                    accessibilityRole="button"
                                    accessibilityLabel="Increase parallel downloads"
                                >
                                    <Ionicons
                                        name="add"
                                        size={18}
                                        color="white"
                                    />
                                </TouchableOpacity>
                            </View>

                            <View style={styles.switchContainer}>
                                <Text style={styles.switchLabel}>
                                    Download video too
                                </Text>
                                <Switch
                                    value={downloadVideo}
                                    onValueChange={setDownloadVideo}
                                    trackColor={{
                                        false: "#52525b",
                                        true: "#22f97e",
                                    }}
                                    thumbColor={
                                        downloadVideo ? "#ffffff" : "#f4f3f4"
                                    }
                                    accessibilityLabel="Download video too"
                                />
                            </View>

                            <Text style={styles.subtitle}>
                                Quick batch size
                            </Text>
                            <View style={styles.optionsContainer}>
                                {options.map((opt) => (
                                    <TouchableOpacity
                                        key={opt}
                                        style={styles.optionBtn}
                                        onPress={() => handleSelect(opt)}
                                        activeOpacity={0.75}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Download ${opt} songs`}
                                    >
                                        <Text style={styles.optionText}>
                                            {opt} Songs
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>

                            <Text style={styles.subtitle}>Custom count</Text>
                            <View style={styles.customContainer}>
                                <TextInput
                                    style={styles.input}
                                    placeholder="Custom number"
                                    placeholderTextColor="#8e8e93"
                                    keyboardType="numeric"
                                    returnKeyType="done"
                                    onSubmitEditing={handleCustomSubmit}
                                    value={custom}
                                    onChangeText={setCustom}
                                    accessibilityLabel="Custom download count"
                                />
                                <TouchableOpacity
                                    style={[
                                        styles.customBtn,
                                        !customValid && styles.customBtnDisabled,
                                    ]}
                                    disabled={!customValid}
                                    onPress={handleCustomSubmit}
                                    activeOpacity={0.85}
                                    accessibilityRole="button"
                                    accessibilityLabel="Download custom count"
                                >
                                    <Text style={styles.customBtnText}>
                                        Download
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </ScrollView>
                    </Pressable>
                </Pressable>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const styles = StyleSheet.create({
    keyboardWrap: {
        flex: 1,
    },
    overlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.68)",
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: 20,
    },
    modalContent: {
        width: "100%",
        maxWidth: 380,
        maxHeight: "82%",
        backgroundColor: "#141418",
        borderRadius: 20,
        padding: 20,
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.12)",
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 14,
    },
    title: {
        color: "white",
        fontSize: 19,
        fontWeight: "800",
    },
    closeBtn: {
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: "rgba(255,255,255,0.08)",
        alignItems: "center",
        justifyContent: "center",
    },
    subtitle: {
        color: "#a1a1aa",
        fontSize: 12.5,
        fontWeight: "700",
        marginBottom: 8,
    },
    optionsContainer: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 10,
        marginBottom: 16,
    },
    optionBtn: {
        backgroundColor: "#27272a",
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 10,
        width: "48%",
        alignItems: "center",
    },
    optionText: {
        color: "white",
        fontWeight: "700",
    },
    customContainer: {
        flexDirection: "row",
        gap: 10,
    },
    input: {
        flex: 1,
        backgroundColor: "#27272a",
        color: "white",
        borderRadius: 10,
        paddingHorizontal: 14,
        height: 45,
    },
    customBtn: {
        backgroundColor: "#22f97e",
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: 18,
        borderRadius: 10,
        height: 45,
    },
    customBtnDisabled: {
        opacity: 0.45,
    },
    customBtnText: {
        color: "black",
        fontWeight: "800",
    },
    concurrencyContainer: {
        flexDirection: "row",
        alignItems: "center",
        gap: 16,
        marginBottom: 16,
        backgroundColor: "#27272a",
        alignSelf: "flex-start",
        borderRadius: 10,
        padding: 5,
    },
    switchContainer: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 16,
    },
    switchLabel: {
        color: "#d4d4d8",
        fontSize: 13.5,
        fontWeight: "600",
    },
    concurrencyBtn: {
        backgroundColor: "#3f3f46",
        width: 34,
        height: 34,
        justifyContent: "center",
        alignItems: "center",
        borderRadius: 8,
    },
    concurrencyText: {
        color: "white",
        fontSize: 17,
        fontWeight: "bold",
        minWidth: 22,
        textAlign: "center",
    },
});

export default DownloadOptionsModal;
