import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { loadPlayerModule } from "../player/helpers/loadPlayerModule.mjs";
import {
    formatHeaderTotalLabel,
    formatTrackDuration,
    formatTrackSubtitle,
} from "../../src/utils/playlistUtils.js";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(testDir, "../../src");

test("formatTrackSubtitle, formatTrackDuration, and formatHeaderTotalLabel format track & header metadata safely", () => {
    assert.equal(
        formatTrackSubtitle({
            artist: "Hariharan",
            metadata: {
                artists: ["Hariharan", "K.S. Chithra"],
                album_or_movie: "Bombay",
            },
        }),
        "Hariharan, K.S. Chithra · Bombay",
    );

    // Avoid repeating identical artist/album
    assert.equal(
        formatTrackSubtitle({
            artist: "Arijit Singh",
            metadata: { album_or_movie: "Arijit Singh" },
        }),
        "Arijit Singh",
    );

    assert.equal(formatTrackSubtitle({ artist: "unknown" }), "");
    assert.equal(formatTrackSubtitle(null), "");

    assert.equal(formatTrackDuration(215), "3:35");
    assert.equal(formatTrackDuration(62), "1:02");
    assert.equal(formatTrackDuration(0), "");
    assert.equal(formatTrackDuration(null), "");

    assert.equal(formatHeaderTotalLabel(42), "42 songs");
    assert.equal(formatHeaderTotalLabel(1), "1 song");
    assert.equal(formatHeaderTotalLabel(0), null);
    assert.equal(formatHeaderTotalLabel("Space used: 148 MB"), "Space used: 148 MB");
    assert.equal(formatHeaderTotalLabel("   "), null);
});

test("TrackControllerMinView isolates progress/controls/playNextQueue into leaf components", () => {
    const minViewSrc = fs.readFileSync(
        path.join(srcDir, "components/TrackControllerMinView.jsx"),
        "utf8",
    );
    assert.ok(minViewSrc.includes("const MiniProgressBar ="));
    assert.ok(minViewSrc.includes("const MiniPlayNextBadge ="));
    assert.ok(minViewSrc.includes("const MiniTransportControls ="));
    assert.ok(minViewSrc.includes("useSafeAreaInsets"));
    // Outer TrackControllerMinView body does not subscribe directly to progress or playNextQueue
    const outerStart = minViewSrc.indexOf("const TrackControllerMinView =");
    const outerBody = minViewSrc.slice(outerStart);
    assert.equal(outerBody.includes("useProgress"), false);
    assert.equal(outerBody.includes("playNextQueue"), false);
});

test("MiniPlayerSpacer isolates mini-player clearance across scrollable screens", () => {
    const spacerSrc = fs.readFileSync(
        path.join(srcDir, "components/MiniPlayerSpacer.jsx"),
        "utf8",
    );
    assert.ok(spacerSrc.includes("useSafeAreaInsets"));
    assert.ok(spacerSrc.includes("hasMiniPlayer"));
    assert.ok(spacerSrc.includes("usePlayer("));

    const screens = [
        "app/secure/(tabs)/Home.jsx",
        "app/secure/(tabs)/search/Search.jsx",
        "app/secure/(tabs)/playlists/Playlists.jsx",
        "app/secure/(tabs)/playlists/DownloadedPlaylists.jsx",
        "app/secure/(tabs)/playlists/ArtistsPlaylists.jsx",
        "app/secure/(tabs)/playlists/DownloadedPlaylistSongs.jsx",
        "components/playlists/PlaylistSongsScreen.jsx",
    ];
    for (const relPath of screens) {
        const src = fs.readFileSync(path.join(srcDir, relPath), "utf8");
        assert.ok(
            src.includes("MiniPlayerSpacer"),
            `${relPath} should render MiniPlayerSpacer for bottom clearance`,
        );
    }
});

test("Card overlays use LinearGradient scrims and crisp green-button contrast", () => {
    const smartCarouselSrc = fs.readFileSync(
        path.join(srcDir, "components/search/SmartPlaylistCarousel.jsx"),
        "utf8",
    );
    assert.ok(smartCarouselSrc.includes("LinearGradient"));

    const playlistCardSrc = fs.readFileSync(
        path.join(srcDir, "components/playlists/ListItem.jsx"),
        "utf8",
    );
    assert.ok(playlistCardSrc.includes("LinearGradient"));
    assert.ok(playlistCardSrc.includes('color="#000000"'));
    assert.ok(playlistCardSrc.includes('color: "#000000"'));
});

test("Auth screen provides KeyboardAvoidingView, ScrollView, focus chaining, vector icons, and accessibility labels", () => {
    const authSrc = fs.readFileSync(
        path.join(srcDir, "app/index.jsx"),
        "utf8",
    );
    assert.ok(authSrc.includes("KeyboardAvoidingView"));
    assert.ok(authSrc.includes("ScrollView"));
    assert.ok(authSrc.includes('keyboardShouldPersistTaps="handled"'));
    assert.ok(authSrc.includes("SafeAreaView"));
    assert.ok(authSrc.includes("Ionicons"));
    assert.ok(authSrc.includes("passwordRef.current?.focus()"));
    assert.ok(authSrc.includes("confirmPasswordRef.current?.focus()"));
    assert.ok(authSrc.includes('accessibilityLabel="Username"'));
    assert.ok(authSrc.includes('accessibilityLabel="Password"'));
    assert.ok(authSrc.includes('accessibilityLabel="Confirm password"'));
    assert.equal(authSrc.includes("⏳"), false);
    assert.equal(authSrc.includes("♪"), false);
    assert.equal(authSrc.includes("👁️"), false);
    assert.equal(authSrc.includes("🙈"), false);
});

test("AddPlaylist route renders playlist form and Home exposes AccountMenuButton + complete logout", () => {
    const addPlaylistSrc = fs.readFileSync(
        path.join(srcDir, "app/secure/others/AddPlaylist.jsx"),
        "utf8",
    );
    assert.ok(addPlaylistSrc.includes("handleCreatePlaylist"));
    assert.ok(addPlaylistSrc.includes("KeyboardAvoidingView"));
    assert.ok(addPlaylistSrc.includes("SafeAreaView"));
    assert.equal(addPlaylistSrc.includes("WidgetPreview"), false);

    const accountBtnSrc = fs.readFileSync(
        path.join(srcDir, "components/AccountMenuButton.jsx"),
        "utf8",
    );
    assert.ok(accountBtnSrc.includes("logout"));
    assert.ok(accountBtnSrc.includes("useSafeAreaInsets"));
    assert.ok(accountBtnSrc.includes("Sign Out"));

    const homeSrc = fs.readFileSync(
        path.join(srcDir, "app/secure/(tabs)/Home.jsx"),
        "utf8",
    );
    assert.ok(homeSrc.includes("showAccountButton={true}"));

    const logoutSrc = fs.readFileSync(
        path.join(srcDir, "controllers/auth/logout.js"),
        "utf8",
    );
    assert.ok(logoutSrc.includes("clearPlayer"));
    assert.ok(logoutSrc.includes("removeUser"));
    assert.ok(logoutSrc.includes("queryClient.clear"));
});

test("Recent search storage helpers deduplicate, cap at 8, remove, and clear cleanly", async () => {
    const store = new Map();
    class MMKV {
        get size() {
            return 0;
        }
        getString(k) {
            return store.get(k);
        }
        getNumber(k) {
            return store.get(k);
        }
        getBoolean(k) {
            return store.get(k);
        }
        set(k, v) {
            store.set(k, v);
        }
        delete(k) {
            store.delete(k);
        }
        trim() {}
    }

    const storageMod = await loadPlayerModule(
        path.join(srcDir, "services/storage.js"),
        { "react-native-mmkv": { MMKV } },
    );

    assert.deepEqual(Array.from(storageMod.getRecentSearches()), []);
    // Ignore 1-char noise
    assert.deepEqual(Array.from(storageMod.saveRecentSearch("a")), []);

    for (let i = 1; i <= 10; i += 1) {
        storageMod.saveRecentSearch(`query ${i}`);
    }
    // Deduplicates case-insensitively to front and caps at 8
    const latest = storageMod.saveRecentSearch("Query 2");
    assert.equal(latest.length, 8);
    assert.equal(latest[0], "Query 2");

    const afterRemove = storageMod.removeRecentSearch("query 10");
    assert.equal(afterRemove.includes("query 10"), false);
    assert.equal(afterRemove.length, 7);

    assert.deepEqual(Array.from(storageMod.clearRecentSearches()), []);
    assert.deepEqual(Array.from(storageMod.getRecentSearches()), []);
});

test("Search renders recent searches, dismisses keyboard on scroll, and exposes batch Next/Playlist/Download", () => {
    const searchSrc = fs.readFileSync(
        path.join(srcDir, "app/secure/(tabs)/search/Search.jsx"),
        "utf8",
    );
    assert.ok(searchSrc.includes("Recent Searches"));
    assert.ok(searchSrc.includes("saveRecentSearch"));
    assert.ok(searchSrc.includes('keyboardDismissMode="on-drag"'));

    const searchBarSrc = fs.readFileSync(
        path.join(srcDir, "components/search/SearchSelectionBar.jsx"),
        "utf8",
    );
    assert.ok(searchBarSrc.includes("playSelectedSongsNext"));
    assert.ok(searchBarSrc.includes("BatchPlaylistPickerModal"));
    assert.ok(searchBarSrc.includes("DestinationPickerModal"));

    const selectionBarSrc = fs.readFileSync(
        path.join(srcDir, "components/listHeader/SelectionActionBar.jsx"),
        "utf8",
    );
    assert.ok(selectionBarSrc.includes("playSelectedSongsNext"));
    assert.ok(selectionBarSrc.includes("BatchPlaylistPickerModal"));
});

test("Subscreens expose HeaderBackButton and scrollable screens render ListFeedbackState with Retry", () => {
    const headerSrc = fs.readFileSync(
        path.join(srcDir, "components/ListHeader.jsx"),
        "utf8",
    );
    assert.ok(headerSrc.includes("HeaderBackButton"));
    assert.ok(headerSrc.includes("showBackButton"));

    for (const rel of [
        "app/secure/(tabs)/playlists/ArtistsPlaylists.jsx",
        "app/secure/(tabs)/playlists/DownloadedPlaylists.jsx",
        "app/secure/(tabs)/playlists/DownloadedPlaylistSongs.jsx",
        "components/playlists/PlaylistSongsScreen.jsx",
    ]) {
        const src = fs.readFileSync(path.join(srcDir, rel), "utf8");
        assert.ok(src.includes("showBackButton={true}"), `${rel} missing showBackButton`);
        assert.ok(src.includes("ListFeedbackState"), `${rel} missing ListFeedbackState`);
    }

    for (const rel of [
        "app/secure/(tabs)/Home.jsx",
        "app/secure/(tabs)/playlists/Playlists.jsx",
    ]) {
        const src = fs.readFileSync(path.join(srcDir, rel), "utf8");
        assert.ok(src.includes("ListFeedbackState"), `${rel} missing ListFeedbackState`);
        assert.ok(src.includes("onRetry="), `${rel} missing Retry handler`);
    }

    // Tab layout uses expo-router/ui custom glass bar with icon-only tabs
    const tabLayoutSrc = fs.readFileSync(
        path.join(srcDir, "app/secure/(tabs)/_layout.tsx"),
        "utf8",
    );
    assert.ok(tabLayoutSrc.includes("TabTrigger"));
});

test("Download modals wrap inputs safely, AdminPanel uses MiniPlayerSpacer + Ionicons, and Youtube uses safe insets", () => {
    for (const rel of [
        "components/playlists/DownloadOptionsModal.jsx",
        "components/playlists/DestinationPickerModal.jsx",
    ]) {
        const src = fs.readFileSync(path.join(srcDir, rel), "utf8");
        assert.ok(src.includes("KeyboardAvoidingView"), `${rel} missing KAV`);
        assert.ok(src.includes('keyboardShouldPersistTaps="handled"'), `${rel} missing persist taps`);
    }

    const destSrc = fs.readFileSync(
        path.join(srcDir, "components/playlists/DestinationPickerModal.jsx"),
        "utf8",
    );
    assert.ok(destSrc.includes("setPlaylistName(defaultName)"));

    const adminSrc = fs.readFileSync(
        path.join(srcDir, "app/secure/(tabs)/AdminPanel.jsx"),
        "utf8",
    );
    assert.ok(adminSrc.includes("MiniPlayerSpacer"));
    assert.ok(adminSrc.includes("ListFeedbackState"));
    assert.ok(adminSrc.includes("SafeAreaView"));
    assert.equal(adminSrc.includes("👤"), false);

    const userRowSrc = fs.readFileSync(
        path.join(srcDir, "components/admin/UserRowCard.jsx"),
        "utf8",
    );
    assert.ok(userRowSrc.includes("Ionicons"));
    assert.equal(userRowSrc.includes("✓ verified"), false);
    assert.equal(userRowSrc.includes("⏳ pending"), false);

    const youtubeSrc = fs.readFileSync(
        path.join(srcDir, "app/secure/others/Youtube.jsx"),
        "utf8",
    );
    assert.ok(youtubeSrc.includes("useSafeAreaInsets"));
    assert.ok(youtubeSrc.includes('keyboardShouldPersistTaps="handled"'));
});
