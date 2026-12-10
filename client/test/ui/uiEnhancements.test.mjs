import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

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
