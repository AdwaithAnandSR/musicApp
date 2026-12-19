import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import test from "node:test";

import { loadPlayerModule } from "./helpers/loadPlayerModule.mjs";

const require = createRequire(import.meta.url);
const babel = require("../../node_modules/@babel/core/lib/index.js");
const syntaxJsx = require.resolve("../../node_modules/@babel/plugin-syntax-jsx/lib/index.js");
const transformJsx = require.resolve("../../node_modules/@babel/plugin-transform-react-jsx/lib/index.js");

const testDir = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(testDir, "../../src");

const layoutPath = path.join(srcDir, "components/fullView/fullViewLayout.js");
const toastPath = path.join(srcDir, "services/Toast.js");
const optionsContainerPath = path.join(
  srcDir,
  "components/fullView/OptionsContainer.jsx",
);
const recommendedSectionPath = path.join(
  srcDir,
  "components/fullView/RecommendedNextSection.jsx",
);
const navBarPath = path.join(srcDir, "components/fullView/NavBar.jsx");
const footerPath = path.join(srcDir, "components/fullView/Footer.jsx");
const fullViewPath = path.join(
  srcDir,
  "app/secure/(trackFullView)/TrackControllerFullView.jsx",
);

test("fullViewLayout fits all sections cleanly inside compact viewports", async () => {
  const vh = 740;
  const vw = 360;
  const layout = await loadPlayerModule(layoutPath, {
    "react-native": {
      Dimensions: { get: () => ({ width: vw, height: vh }) },
    },
  });

  const navBarHeight = Math.max(vh * 0.1, layout.RECOMMENDED_BAR_HEIGHT);
  const artworkTotal = layout.ARTWORK_SIZE + layout.ARTWORK_MARGIN_Y * 2;
  const sliderTotal = layout.SLIDER_HIT_HEIGHT + layout.SLIDER_MARGIN_Y * 2;
  const controlsTotal = layout.CONTROLS_HEIGHT + layout.CONTROLS_MARGIN_Y * 2;
  const footerTotal = layout.FOOTER_MARGIN_TOP + layout.FOOTER_BUTTON_SIZE + 8;

  const totalHeight =
    navBarHeight +
    layout.TITLE_WRAPPER_HEIGHT +
    layout.OPTIONS_CONTAINER_HEIGHT +
    artworkTotal +
    sliderTotal +
    controlsTotal +
    footerTotal;

  assert.ok(
    totalHeight <= vh,
    `Expected Full View vertical stack (${totalHeight}px) <= viewport (${vh}px)`,
  );
});

test("buildTrackExcludeIds and pickHighlightedRecommendation prioritize unqueued recommendations and advance on Play Next", async () => {
  const layout = await loadPlayerModule(layoutPath, {
    "react-native": {
      Dimensions: { get: () => ({ width: 390, height: 844 }) },
    },
  });

  const exclude = layout.buildTrackExcludeIds("curr-1", [
    { _id: "pn-1" },
    { id: "pn-2" },
    { _id: "curr-1" },
  ]);
  assert.deepEqual(Array.from(exclude), ["curr-1", "pn-1", "pn-2"]);

  const recs = [
    { _id: "r1", title: "Rec One", metadata: { artists: ["Artist A", "Artist B"] } },
    { _id: "r2", title: "Rec Two", artist: "Artist C" },
  ];

  // Empty recommendations hide bar cleanly
  const empty = layout.pickHighlightedRecommendation([], []);
  assert.equal(empty.highlightedTrack, null);

  // Initial state highlights first recommendation
  const initial = layout.pickHighlightedRecommendation(recs, []);
  assert.equal(initial.highlightedTrack._id, "r1");
  assert.equal(initial.isHighlightedQueued, false);
  assert.equal(
    layout.formatRecommendedArtist(initial.highlightedTrack),
    "Artist A, Artist B",
  );

  // Once r1 is added to playNextQueue, highlighted card advances to r2
  const afterFirst = layout.pickHighlightedRecommendation(recs, [{ _id: "r1" }]);
  assert.equal(afterFirst.highlightedTrack._id, "r2");
  assert.equal(afterFirst.isHighlightedQueued, false);
  assert.equal(
    layout.formatRecommendedArtist(afterFirst.highlightedTrack),
    "Artist C",
  );

  // Once all suggestions are queued, bar marks Queued cleanly
  const allQueued = layout.pickHighlightedRecommendation(recs, [
    { _id: "r1" },
    { _id: "r2" },
  ]);
  assert.equal(allQueued.highlightedTrack._id, "r1");
  assert.equal(allQueued.isHighlightedQueued, true);
});

test("Toast formatToastContent preserves full multi-word notifications while keeping two-word layout", async () => {
  const toastSource = fs.readFileSync(toastPath, "utf8");
  const { code: compiledToast } = babel.transformSync(toastSource, {
    filename: toastPath,
    plugins: [[transformJsx, { runtime: "classic" }]],
    configFile: false,
    babelrc: false,
  });

  const context = vm.createContext({ console });
  const stubs = {
    react: {
      default: { useRef: () => ({}), createElement: () => null },
      useState: () => [],
      useEffect: () => {},
    },
    "react-native": { Text: () => null, StyleSheet: { create: (s) => s } },
    "react-native-reanimated": {
      default: { View: () => null },
      useSharedValue: () => ({ value: 0 }),
      useAnimatedStyle: () => ({}),
      withTiming: (v) => v,
    },
    "expo-status-bar": {
      setStatusBarHidden: () => {},
    },
  };
  const toastModule = new vm.SourceTextModule(compiledToast, {
    context,
    identifier: pathToFileURL(toastPath).href,
  });
  await toastModule.link((specifier) => {
    const exports = stubs[specifier];
    return new vm.SyntheticModule(
      Object.keys(exports),
      function initialize() {
        for (const [k, v] of Object.entries(exports)) {
          this.setExport(k, v);
        }
      },
      { context, identifier: `stub:${specifier}` },
    );
  });
  await toastModule.evaluate();
  const toastMod = toastModule.namespace;

  // 3+ word Full View notifications are never truncated
  const enabledToast = toastMod.formatToastContent("Smart Queue enabled", "success");
  assert.equal(enabledToast.useTwoColumnSplit, false);
  assert.equal(enabledToast.cleanDisplay, "Smart Queue enabled");
  assert.equal(enabledToast.finalColor, "#22c55e");

  const disabledToast = toastMod.formatToastContent("Smart Queue disabled", "info");
  assert.equal(disabledToast.useTwoColumnSplit, false);
  assert.equal(disabledToast.cleanDisplay, "Smart Queue disabled");

  const playNextToast = toastMod.formatToastContent("Playing next: Uyire", "success");
  assert.equal(playNextToast.useTwoColumnSplit, false);
  assert.equal(playNextToast.cleanDisplay, "Playing next: Uyire");

  // Legacy 2-word & prefixed toasts continue working identically
  const sleepToast = toastMod.formatToastContent("Sleep 15-min", "success");
  assert.equal(sleepToast.useTwoColumnSplit, true);
  assert.equal(sleepToast.left, "Sleep");
  assert.equal(sleepToast.right, "15 min");

  const prefixedToast = toastMod.formatToastContent("green=>Songs Added");
  assert.equal(prefixedToast.useTwoColumnSplit, true);
  assert.equal(prefixedToast.finalColor, "#22c55e");
  assert.equal(prefixedToast.left, "Songs");
  assert.equal(prefixedToast.right, "Added");
});

test("All edited Full View & Toast JSX files parse cleanly, isolate recommendations, and wire required actions", () => {
  const cardPreviewPath = path.join(srcDir, "components/fullView/CardPreview.jsx");
  for (const filePath of [
    toastPath,
    layoutPath,
    cardPreviewPath,
    optionsContainerPath,
    recommendedSectionPath,
    navBarPath,
    footerPath,
    fullViewPath,
  ]) {
    const source = fs.readFileSync(filePath, "utf8");
    const ast = babel.parseSync(source, {
      filename: filePath,
      plugins: [syntaxJsx],
      configFile: false,
      babelrc: false,
    });
    assert.ok(ast, `Expected Babel AST for ${path.basename(filePath)}`);
  }

  const optionsSrc = fs.readFileSync(optionsContainerPath, "utf8");
  const recommendedSrc = fs.readFileSync(recommendedSectionPath, "utf8");
  const fullViewSrc = fs.readFileSync(fullViewPath, "utf8");
  const navBarSrc = fs.readFileSync(navBarPath, "utf8");
  const footerSrc = fs.readFileSync(footerPath, "utf8");

  assert.ok(optionsSrc.includes("state.smartQueueEnabled"));
  assert.ok(optionsSrc.includes("toggleSmartQueue()"));
  assert.ok(optionsSrc.includes('"Smart Queue enabled"'));
  assert.ok(optionsSrc.includes('"Smart Queue disabled"'));

  // Recommendation fetching/state lives exclusively in RecommendedNextSection leaf component
  assert.equal(fullViewSrc.includes("fetchSuggestedNext"), false);
  assert.equal(fullViewSrc.includes("recommendationsCacheRef"), false);
  assert.equal(footerSrc.includes("playNextQueue"), false);
  assert.equal(footerSrc.includes("fetchSuggestedNext"), false);
  assert.ok(navBarSrc.includes("<RecommendedNextSection"));

  assert.ok(recommendedSrc.includes("refreshSmartSuggestions()"));
  assert.ok(recommendedSrc.includes("smartNextTrack"));
  assert.ok(recommendedSrc.includes("buildRecommendedSheetRows"));
  assert.ok(recommendedSrc.includes("<FlashList"));
  assert.equal(recommendedSrc.includes("ScrollView"), false);
  assert.ok(recommendedSrc.includes("RECOMMENDED NEXT"));
  assert.ok(recommendedSrc.includes("SMART NEXT"));
  assert.ok(recommendedSrc.includes("Recommended Next"));
  assert.ok(recommendedSrc.includes("Auto Next"));
  assert.ok(recommendedSrc.includes("addToPlayNext(track)"));
  assert.ok(recommendedSrc.includes("Playing next: ${title}"));

  // Full View accessibility, queue management, safe-area NavBar, and narrow CoverArtwork selectors
  assert.ok(navBarSrc.includes("useSafeAreaInsets"));
  assert.ok(navBarSrc.includes("Up Next & Queue"));
  assert.ok(recommendedSrc.includes("removeFromPlayNext"));
  assert.ok(recommendedSrc.includes("clearPlayNextQueue"));
  assert.ok(recommendedSrc.includes('name="chevron-down"'));

  const coverArtworkSrc = fs.readFileSync(
    path.join(srcDir, "components/fullView/CoverArtwork.jsx"),
    "utf8",
  );
  assert.equal(
    coverArtworkSrc.includes("usePlayer(state => state.currentTrack)"),
    false,
  );
  const controllersSrc = fs.readFileSync(
    path.join(srcDir, "components/fullView/ControllersContainer.jsx"),
    "utf8",
  );
  assert.ok(controllersSrc.includes('accessibilityLabel="Previous track"'));
  assert.ok(controllersSrc.includes('accessibilityLabel="Next track"'));
  assert.ok(footerSrc.includes('accessibilityLabel="Sleep timer"'));
  assert.ok(optionsSrc.includes("accessibilityState={{ selected:"));
});

test("buildRecommendedSheetRows puts Best Pick Next at top of sheet when Smart Queue is active without duplicating it", async () => {
  const layout = await loadPlayerModule(layoutPath, {
    "react-native": {
      Dimensions: { get: () => ({ width: 390, height: 844 }) },
    },
  });

  const s1 = { _id: "s1", title: "Best Pick Song" };
  const s2 = { _id: "s2", title: "Suggestion Two" };
  const pn1 = { _id: "pn1", title: "Manual Queued" };
  const q1 = { _id: "q1", title: "Playlist Song" };

  const rows = layout.buildRecommendedSheetRows({
    smartQueueEnabled: true,
    smartNextTrack: s1,
    playNextQueue: [pn1],
    recommendations: [s1, s2],
    queuedIdSet: new Set(["pn1"]),
    queue: [{ _id: "curr" }, q1],
    currentTrackIndex: 0,
  });

  assert.equal(rows[0].type, "header");
  assert.ok(rows[0].title.includes("Best Pick Next"));
  assert.equal(rows[1].type, "smartPick");
  assert.equal(rows[1].item._id, "s1");

  // s1 is not repeated in More Suggestions
  const suggestionIds = rows
    .filter((r) => r.type === "suggestion")
    .map((r) => r.item._id);
  assert.deepEqual(Array.from(suggestionIds), ["s2"]);
  assert.equal(
    rows.some((r) => r.type === "queue" && r.item._id === "q1"),
    true,
  );
});
