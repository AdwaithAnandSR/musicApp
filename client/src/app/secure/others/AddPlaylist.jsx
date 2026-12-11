import React, { useRef, useState } from "react";
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { router } from "expo-router";

import handleCreatePlaylist from "@controllers/playlists/handleCreatePlaylist.js";

const ACCENT = "#f60787";

const AddPlaylist = () => {
    const [name, setName] = useState("");
    const [desc, setDesc] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const descRef = useRef(null);

    const handleSubmit = async () => {
        if (submitting) return;
        setSubmitting(true);
        try {
            await handleCreatePlaylist(name, desc);
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <SafeAreaView style={styles.safeArea}>
            <KeyboardAvoidingView
                style={styles.flex}
                behavior={Platform.OS === "ios" ? "padding" : "height"}
            >
                <View style={styles.nav}>
                    <TouchableOpacity
                        onPress={() => router.back()}
                        activeOpacity={0.7}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        accessibilityRole="button"
                        accessibilityLabel="Go back"
                        style={styles.backBtn}
                    >
                        <Ionicons name="chevron-back" size={24} color="#fff" />
                    </TouchableOpacity>
                    <Text style={styles.headerText}>New Playlist</Text>
                </View>

                <ScrollView
                    contentContainerStyle={styles.scrollContent}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    <View style={styles.heroIconWrap}>
                        <Ionicons
                            name="musical-notes"
                            size={34}
                            color={ACCENT}
                        />
                    </View>

                    <Text style={styles.heroTitle}>Create a playlist</Text>
                    <Text style={styles.heroSubtitle}>
                        Give your playlist a name and optional description.
                    </Text>

                    <View style={styles.form}>
                        <Text style={styles.label}>Playlist Name</Text>
                        <TextInput
                            placeholder="e.g. Late Night Drives"
                            placeholderTextColor="#6b6b6b"
                            style={styles.input}
                            value={name}
                            onChangeText={setName}
                            autoFocus={true}
                            returnKeyType="next"
                            submitBehavior="submit"
                            onSubmitEditing={() => descRef.current?.focus()}
                            editable={!submitting}
                            accessibilityLabel="Playlist name"
                        />

                        <Text style={styles.label}>Description (Optional)</Text>
                        <TextInput
                            ref={descRef}
                            placeholder="Mood, genre, or vibe notes..."
                            placeholderTextColor="#6b6b6b"
                            style={[styles.input, styles.descInput]}
                            value={desc}
                            onChangeText={setDesc}
                            returnKeyType="done"
                            onSubmitEditing={handleSubmit}
                            editable={!submitting}
                            accessibilityLabel="Playlist description"
                        />

                        <TouchableOpacity
                            onPress={handleSubmit}
                            disabled={submitting || !name.trim()}
                            activeOpacity={0.85}
                            accessibilityRole="button"
                            accessibilityLabel="Create playlist"
                            style={[
                                styles.btn,
                                (submitting || !name.trim()) &&
                                    styles.btnDisabled,
                            ]}
                        >
                            {submitting ? (
                                <ActivityIndicator color="#ffffff" />
                            ) : (
                                <Text style={styles.btnText}>
                                    Create Playlist
                                </Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    safeArea: {
        flex: 1,
        backgroundColor: "#000000",
    },
    flex: {
        flex: 1,
    },
    nav: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 16,
        paddingVertical: 12,
        gap: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: "#1a1a1a",
    },
    backBtn: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: "rgba(255,255,255,0.08)",
        alignItems: "center",
        justifyContent: "center",
    },
    headerText: {
        color: "#ffffff",
        fontWeight: "700",
        fontSize: 18,
    },
    scrollContent: {
        flexGrow: 1,
        paddingHorizontal: 24,
        paddingTop: 32,
        paddingBottom: 24,
    },
    heroIconWrap: {
        width: 72,
        height: 72,
        borderRadius: 36,
        backgroundColor: "rgba(246, 7, 135, 0.14)",
        borderWidth: 1,
        borderColor: "rgba(246, 7, 135, 0.35)",
        alignItems: "center",
        justifyContent: "center",
        alignSelf: "center",
        marginBottom: 16,
    },
    heroTitle: {
        color: "#ffffff",
        fontSize: 22,
        fontWeight: "800",
        textAlign: "center",
    },
    heroSubtitle: {
        color: "#8e8e93",
        fontSize: 13.5,
        textAlign: "center",
        marginTop: 6,
        marginBottom: 28,
    },
    form: {
        gap: 6,
    },
    label: {
        color: "#9ca3af",
        fontSize: 12,
        fontWeight: "700",
        textTransform: "uppercase",
        letterSpacing: 0.7,
        marginTop: 14,
        marginBottom: 4,
    },
    input: {
        backgroundColor: "#0f0f0f",
        borderWidth: 1,
        borderColor: "#262626",
        borderRadius: 12,
        paddingHorizontal: 16,
        paddingVertical: 14,
        color: "#ffffff",
        fontSize: 15,
    },
    descInput: {
        minHeight: 52,
    },
    btn: {
        height: 52,
        borderRadius: 14,
        backgroundColor: ACCENT,
        justifyContent: "center",
        alignItems: "center",
        marginTop: 28,
    },
    btnDisabled: {
        opacity: 0.5,
    },
    btnText: {
        color: "#ffffff",
        fontSize: 16,
        fontWeight: "700",
    },
});

export default AddPlaylist;
