import assert from "node:assert/strict";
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
