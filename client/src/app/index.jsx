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

import login from "@controllers/auth/login.js";
import register from "@controllers/auth/register.js";

const PINK = "#f9c1e9";

const Auth = () => {
    const [mode, setMode] = useState("login"); // "login" | "register" | "pending"
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const passwordRef = useRef(null);
    const confirmPasswordRef = useRef(null);

    const clearError = () => setError("");

    const handleLogin = async () => {
        if (!username.trim() || !password)
            return setError("Please fill in all fields");

        await login({
            username,
            password,
            setAuthError: setError,
            setLoading
        });
    };

    const handleRegister = async () => {
        if (!username.trim() || !password || !confirmPassword)
            return setError("Please fill in all fields");
        if (password !== confirmPassword)
            return setError("Passwords do not match");
        if (password.length < 6)
            return setError("Password must be at least 6 characters");

        await register({
            username,
            password,
            setAuthError: setError,
            setLoading,
            onSuccess: () => {
                setMode("pending");
                setUsername("");
                setPassword("");
                setConfirmPassword("");
                setError("");
            }
        });
    };

    const switchMode = next => {
        setMode(next);
        setError("");
        setPassword("");
        setConfirmPassword("");
    };

    // ── Pending verification screen ──────────────────────
    if (mode === "pending") {
        return (
            <SafeAreaView style={styles.safeArea}>
                <View style={styles.centeredBox}>
                    <View style={styles.iconBadge}>
                        <Ionicons
                            name="hourglass-outline"
                            size={36}
                            color={PINK}
                        />
                    </View>
                    <Text style={styles.title}>Awaiting Verification</Text>
                    <Text style={styles.subtitle}>
                        Your account has been created.{"\n"}
                        An admin will verify it shortly.
                    </Text>
                    <TouchableOpacity
                        style={[styles.button, styles.pendingButton]}
                        onPress={() => switchMode("login")}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel="Back to Sign In"
                    >
                        <Text style={styles.buttonText}>Back to Sign In</Text>
                    </TouchableOpacity>
                </View>
            </SafeAreaView>
        );
    }

    const handleSubmit = mode === "login" ? handleLogin : handleRegister;

    // ── Login / Register form ────────────────────────────
    return (
        <SafeAreaView style={styles.safeArea}>
            <KeyboardAvoidingView
                style={styles.flex}
                behavior={Platform.OS === "ios" ? "padding" : "height"}
            >
                <ScrollView
                    contentContainerStyle={styles.scrollContent}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    {/* Header */}
                    <View style={styles.header}>
                        <View style={styles.iconBadge}>
                            <Ionicons
                                name="musical-notes"
                                size={36}
                                color={PINK}
                            />
                        </View>
                        <Text style={styles.title}>
                            {mode === "login"
                                ? "Welcome back"
                                : "Create account"}
                        </Text>
                        <Text style={styles.subtitle}>
                            {mode === "login"
                                ? "Sign in to continue"
                                : "Register to request access"}
                        </Text>
                    </View>

                    {/* Form */}
                    <View style={styles.form}>
                        <Text style={styles.label}>Username</Text>
                        <TextInput
                            style={styles.input}
                            placeholder="Enter username"
                            placeholderTextColor="#6b6b6b"
                            value={username}
                            onChangeText={v => {
                                setUsername(v);
                                clearError();
                            }}
                            autoCapitalize="none"
                            autoCorrect={false}
                            autoComplete="username"
                            textContentType="username"
                            returnKeyType="next"
                            submitBehavior="submit"
                            onSubmitEditing={() => passwordRef.current?.focus()}
                            editable={!loading}
                            accessibilityLabel="Username"
                        />

                        <Text style={styles.label}>Password</Text>
                        <View style={styles.passwordRow}>
                            <TextInput
                                ref={passwordRef}
                                style={[styles.input, styles.passwordInput]}
                                placeholder="Enter password"
                                placeholderTextColor="#6b6b6b"
                                value={password}
                                onChangeText={v => {
                                    setPassword(v);
                                    clearError();
                                }}
                                secureTextEntry={!showPassword}
                                autoCapitalize="none"
                                autoComplete={
                                    mode === "register"
                                        ? "new-password"
                                        : "password"
                                }
                                textContentType={
                                    mode === "register"
                                        ? "newPassword"
                                        : "password"
                                }
                                returnKeyType={
                                    mode === "register" ? "next" : "done"
                                }
                                submitBehavior={
                                    mode === "register"
                                        ? "submit"
                                        : "blurAndSubmit"
                                }
                                onSubmitEditing={() => {
                                    if (mode === "register") {
                                        confirmPasswordRef.current?.focus();
                                    } else {
                                        handleLogin();
                                    }
                                }}
                                editable={!loading}
                                accessibilityLabel="Password"
                            />
                            <TouchableOpacity
                                style={styles.eyeBtn}
                                onPress={() => setShowPassword(p => !p)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                activeOpacity={0.75}
                                accessibilityRole="button"
                                accessibilityLabel={
                                    showPassword
                                        ? "Hide password"
                                        : "Show password"
                                }
                            >
                                <Ionicons
                                    name={
                                        showPassword
                                            ? "eye-off-outline"
                                            : "eye-outline"
                                    }
                                    size={20}
                                    color="#b3b3b3"
                                />
                            </TouchableOpacity>
                        </View>

                        {mode === "register" && (
                            <>
                                <Text style={styles.label}>
                                    Confirm Password
                                </Text>
                                <TextInput
                                    ref={confirmPasswordRef}
                                    style={styles.input}
                                    placeholder="Re-enter password"
                                    placeholderTextColor="#6b6b6b"
                                    value={confirmPassword}
                                    onChangeText={v => {
                                        setConfirmPassword(v);
                                        clearError();
                                    }}
                                    secureTextEntry={!showPassword}
                                    autoCapitalize="none"
                                    autoComplete="new-password"
                                    textContentType="newPassword"
                                    returnKeyType="done"
                                    onSubmitEditing={handleRegister}
                                    editable={!loading}
                                    accessibilityLabel="Confirm password"
                                />
                            </>
                        )}

                        {!!error && (
                            <View
                                style={styles.errorBox}
                                accessibilityRole="alert"
                                accessibilityLiveRegion="polite"
                            >
                                <Ionicons
                                    name="alert-circle-outline"
                                    size={16}
                                    color="#ff6b6b"
                                />
                                <Text style={styles.errorText}>{error}</Text>
                            </View>
                        )}

                        <TouchableOpacity
                            style={[
                                styles.button,
                                loading && styles.buttonDisabled
                            ]}
                            onPress={handleSubmit}
                            disabled={loading}
                            activeOpacity={0.85}
                            accessibilityRole="button"
                            accessibilityLabel={
                                mode === "login" ? "Sign In" : "Register"
                            }
                        >
                            {loading ? (
                                <ActivityIndicator color="black" />
                            ) : (
                                <Text style={styles.buttonText}>
                                    {mode === "login" ? "Sign In" : "Register"}
                                </Text>
                            )}
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.switchBtn}
                            onPress={() =>
                                switchMode(
                                    mode === "login" ? "register" : "login"
                                )
                            }
                            activeOpacity={0.75}
                            accessibilityRole="button"
                            accessibilityLabel={
                                mode === "login"
                                    ? "Switch to register"
                                    : "Switch to sign in"
                            }
                        >
                            <Text style={styles.switchText}>
                                {mode === "login"
                                    ? "Don't have an account? Register"
                                    : "Already have an account? Sign In"}
                            </Text>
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
        backgroundColor: "black"
    },
    flex: {
        flex: 1
    },
    scrollContent: {
        flexGrow: 1,
        justifyContent: "center",
        paddingHorizontal: 24,
        paddingVertical: 24
    },
    centeredBox: {
        flex: 1,
        justifyContent: "center",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 28
    },
    header: {
        alignItems: "center",
        marginBottom: 32
    },
    iconBadge: {
        width: 76,
        height: 76,
        borderRadius: 38,
        backgroundColor: "rgba(249, 193, 233, 0.1)",
        borderWidth: 1,
        borderColor: "rgba(249, 193, 233, 0.25)",
        alignItems: "center",
        justifyContent: "center",
        marginBottom: 16
    },
    title: {
        color: PINK,
        fontSize: 26,
        fontWeight: "bold",
        marginBottom: 6
    },
    subtitle: {
        color: "#888",
        fontSize: 14,
        textAlign: "center",
        lineHeight: 20
    },
    form: {
        gap: 4
    },
    label: {
        color: "#888",
        fontSize: 12,
        fontWeight: "600",
        textTransform: "uppercase",
        letterSpacing: 0.8,
        marginTop: 16,
        marginBottom: 6
    },
    input: {
        backgroundColor: "#0f0f0f",
        borderWidth: 1,
        borderColor: "#222",
        borderRadius: 12,
        color: "white",
        paddingHorizontal: 16,
        paddingVertical: 14,
        fontSize: 15
    },
    passwordRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8
    },
    passwordInput: {
        flex: 1
    },
    eyeBtn: {
        backgroundColor: "#0f0f0f",
        borderWidth: 1,
        borderColor: "#222",
        borderRadius: 12,
        minWidth: 50,
        alignSelf: "stretch",
        alignItems: "center",
        justifyContent: "center"
    },
    errorBox: {
        backgroundColor: "#1a0a0a",
        borderWidth: 1,
        borderColor: "#4a1010",
        borderRadius: 10,
        paddingHorizontal: 14,
        paddingVertical: 10,
        marginTop: 12,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8
    },
    errorText: {
        color: "#ff6b6b",
        fontSize: 13,
        textAlign: "center",
        flexShrink: 1
    },
    button: {
        backgroundColor: PINK,
        paddingVertical: 16,
        borderRadius: 14,
        alignItems: "center",
        marginTop: 24
    },
    pendingButton: {
        width: "100%"
    },
    buttonDisabled: {
        opacity: 0.55
    },
    buttonText: {
        color: "black",
        fontWeight: "700",
        fontSize: 16,
        paddingHorizontal: 8
    },
    switchBtn: {
        alignItems: "center",
        paddingVertical: 16
    },
    switchText: {
        color: "#888",
        fontSize: 13
    }
});

export default Auth;
