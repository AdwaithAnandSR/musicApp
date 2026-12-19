import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import test from "node:test";

import { loadPlayerModule } from "../player/helpers/loadPlayerModule.mjs";

const require = createRequire(import.meta.url);
const babel = require("../../node_modules/@babel/core/lib/index.js");
const reactCompilerPlugin = require.resolve("../../node_modules/babel-plugin-react-compiler/dist/index.js");
const transformJsx = require.resolve("../../node_modules/@babel/plugin-transform-react-jsx/lib/index.js");

const testDir = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(testDir, "../..");
const srcDir = path.join(clientDir, "src");

const loadCompiledModule = async (filePath, stubs) => {
  const source = fs.readFileSync(filePath, "utf8");
  const { code } = babel.transformSync(source, {
    filename: filePath,
    plugins: [reactCompilerPlugin, [transformJsx, { runtime: "automatic" }]],
    configFile: false,
    babelrc: false,
  });

  const context = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
  });
  const mod = new vm.SourceTextModule(code, {
    context,
    identifier: pathToFileURL(filePath).href,
  });

  await mod.link((specifier) => {
    const exports = stubs[specifier];
    if (!exports) {
      throw new Error(`Missing stub for ${specifier} in ${path.basename(filePath)}`);
    }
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

  await mod.evaluate();
  return mod.namespace;
};

const createReactHookHarness = () => {
  const refs = [];
  const effects = [];
  const memos = [];
  const memoCaches = [];
  let refIdx = 0;
  let effectIdx = 0;
  let memoIdx = 0;
  let memoCacheIdx = 0;
  let handleRefTarget = null;
  let handleFactory = null;
  let handleDeps = null;

  const depsChanged = (prev, next) => {
    if (!prev || !next || prev.length !== next.length) return true;
    return prev.some((v, i) => !Object.is(v, next[i]));
  };

  const SENTINEL = Symbol.for("react.memo_cache_sentinel");

  const compilerRuntime = {
    c(size) {
      const i = memoCacheIdx++;
      if (!(i in memoCaches)) {
        memoCaches[i] = new Array(size).fill(SENTINEL);
      }
      return memoCaches[i];
    },
  };

  const reactRuntime = {
    useRef(initial) {
      const i = refIdx++;
      if (!(i in refs)) {
        refs[i] = { current: initial };
      }
      return refs[i];
    },
    useEffect(fn, deps) {
      const i = effectIdx++;
      const prev = effects[i];
      if (!prev || !deps || depsChanged(prev.deps, deps)) {
        effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: true };
      }
    },
    useMemo(fn, deps) {
      const i = memoIdx++;
      const prev = memos[i];
      if (!prev || depsChanged(prev.deps, deps)) {
        memos[i] = { value: fn(), deps };
      }
      return memos[i].value;
    },
    useImperativeHandle(targetRef, factory, deps) {
      handleRefTarget = targetRef;
      if (!handleFactory || depsChanged(handleDeps, deps)) {
        handleFactory = factory;
        handleDeps = deps;
      }
    },
  };

  const render = (Component, props, onCommit) => {
    refIdx = 0;
    effectIdx = 0;
    memoIdx = 0;
    memoCacheIdx = 0;
    const element = Component(props);
    if (handleRefTarget && handleFactory) {
      handleRefTarget.current = handleFactory();
    }
    if (onCommit) {
      onCommit(element);
    }
    for (const effect of effects) {
      if (effect?.pending) {
        effect.pending = false;
        if (typeof effect.cleanup === "function") {
          effect.cleanup();
        }
        effect.cleanup = effect.fn();
      }
    }
    return element;
  };

  const unmount = () => {
    for (const effect of effects) {
      if (typeof effect?.cleanup === "function") {
        effect.cleanup();
        effect.cleanup = null;
      }
    }
  };

  return { reactRuntime, compilerRuntime, render, unmount };
};

test("ExpoBottomSheet bridges declarative visible state, native close animation, and deferred actions", async () => {
  const sheetPath = path.join(srcDir, "components/ExpoBottomSheet.jsx");
  const harness = createReactHookHarness();
  const sheetCalls = [];
  let capturedBottomSheetProps = null;

  const reactStub = {
    ...harness.reactRuntime,
    default: harness.reactRuntime,
  };

  const jsxRuntimeStub = {
    jsx: (type, props) => ({ type, props }),
    jsxs: (type, props) => ({ type, props }),
    Fragment: Symbol("Fragment"),
  };

  const BottomSheetStub = {
    __isStub: true,
  };

  const mod = await loadCompiledModule(sheetPath, {
    react: reactStub,
    "react/compiler-runtime": harness.compilerRuntime,
    "react/jsx-runtime": jsxRuntimeStub,
    "@expo/ui/community/bottom-sheet": {
      BottomSheet: BottomSheetStub,
      default: BottomSheetStub,
    },
  });

  const ExpoBottomSheet = mod.default;

  const attachChildBottomSheetRef = (rendered) => {
    assert.equal(rendered.type, BottomSheetStub);
    capturedBottomSheetProps = rendered.props;
    capturedBottomSheetProps.ref.current = {
      present: () => sheetCalls.push("present"),
      close: () => sheetCalls.push("close"),
    };
  };

  const outerRef = { current: null };
  let closeCount = 0;
  let deferredRan = 0;

  // 1. Mount closed: should not present
  harness.render(
    ExpoBottomSheet,
    {
      ref: outerRef,
      visible: false,
      onClose: () => {
        closeCount += 1;
      },
      backgroundColor: "#111115",
      children: "content",
    },
    attachChildBottomSheetRef,
  );
  assert.deepEqual(sheetCalls, []);

  // 2. Open via visible: true -> should present once
  harness.render(
    ExpoBottomSheet,
    {
      ref: outerRef,
      visible: true,
      onClose: () => {
        closeCount += 1;
      },
      backgroundColor: "#111115",
      showDragHandle: false,
      children: "content",
    },
    attachChildBottomSheetRef,
  );

  assert.deepEqual(sheetCalls, ["present"]);
  assert.equal(capturedBottomSheetProps.index, -1);
  assert.equal(capturedBottomSheetProps.enablePanDownToClose, true);
  assert.equal(capturedBottomSheetProps.handleComponent, null);
  assert.equal(
    capturedBottomSheetProps.backgroundStyle.backgroundColor,
    "#111115",
  );

  // 3. Programmatic close with deferred action waits for native onClose before running action
  outerRef.current.close(() => {
    deferredRan += 1;
  });
  outerRef.current.close(() => {
    deferredRan += 99; // duplicate close while closing must be ignored
  });
  assert.deepEqual(sheetCalls, ["present", "close"]);
  assert.equal(closeCount, 0);
  assert.equal(deferredRan, 0);

  // Native sheet finishes hide animation and invokes onClose -> parent sets visible: false
  capturedBottomSheetProps.onClose();
  assert.equal(closeCount, 1);
  assert.equal(deferredRan, 1);
  harness.render(
    ExpoBottomSheet,
    {
      ref: outerRef,
      visible: false,
      onClose: () => {
        closeCount += 1;
      },
      children: "content",
    },
    attachChildBottomSheetRef,
  );
  assert.deepEqual(sheetCalls, ["present", "close"]);

  // 4. Re-open with default backgroundColor and test user swipe-down dismissal followed by visible: false sync
  harness.render(
    ExpoBottomSheet,
    {
      ref: outerRef,
      visible: true,
      onClose: () => {
        closeCount += 1;
      },
      children: "content",
    },
    attachChildBottomSheetRef,
  );
  assert.deepEqual(sheetCalls, ["present", "close", "present"]);
  assert.equal(
    capturedBottomSheetProps.backgroundStyle.backgroundColor,
    "rgba(0, 0, 0, 0.8)",
  );

  capturedBottomSheetProps.onClose();
  assert.equal(closeCount, 2);

  // Parent syncs visible: false after user swipe-down -> must not call close() again
  harness.render(
    ExpoBottomSheet,
    {
      ref: outerRef,
      visible: false,
      onClose: () => {
        closeCount += 1;
      },
      children: "content",
    },
    attachChildBottomSheetRef,
  );
  assert.deepEqual(sheetCalls, ["present", "close", "present"]);

  // 5. Re-open and test external visible: true -> false prop transition calls native close()
  harness.render(
    ExpoBottomSheet,
    {
      ref: outerRef,
      visible: true,
      onClose: () => {
        closeCount += 1;
      },
      children: "content",
    },
    attachChildBottomSheetRef,
  );
  harness.render(
    ExpoBottomSheet,
    {
      ref: outerRef,
      visible: false,
      onClose: () => {
        closeCount += 1;
      },
      children: "content",
    },
    attachChildBottomSheetRef,
  );
  assert.deepEqual(sheetCalls, ["present", "close", "present", "present", "close"]);
  capturedBottomSheetProps.onClose();
  assert.equal(closeCount, 3);

  harness.unmount();
});

test("useFullViewGestures opens PlaylistBottomSheet on upward swipe/flick and blocks horizontal/vertical swipes while open", async () => {
  const gesturesPath = path.join(srcDir, "hooks/fullView/useFullViewGestures.js");
  const panConfigs = [];
  let openCalls = 0;
  let goBackCalls = 0;
  let hapticsCalls = 0;

  const makeSharedValue = (initial) => {
    let val = initial;
    return {
      get: () => val,
      set: (next) => {
        val = next;
      },
    };
  };

  const translateY = makeSharedValue(0);
  const isPlaylistOpenSV = makeSharedValue(false);
  const cardSizeSV = makeSharedValue({ width: 390, height: 844 });
  const cardAngle = makeSharedValue(0);
  const isCommittingSwipe = makeSharedValue(false);
  const isDraggingHorizontalSV = makeSharedValue(false);
  const isSpeedActiveSV = makeSharedValue(false);
  const heartScale = makeSharedValue(0);
  const heartOpacity = makeSharedValue(0);

  const mod = await loadPlayerModule(gesturesPath, {
    react: {
      useCallback: (fn) => fn,
      useEffect: () => {},
      useRef: (initial) => ({ current: initial }),
    },
    "react-native-gesture-handler": {
      usePanGesture: (cfg) => {
        panConfigs.push(cfg);
        return cfg;
      },
      useTapGesture: (cfg) => cfg,
      useLongPressGesture: (cfg) => cfg,
      useCompetingGestures: (a, b) => [a, b],
      useSimultaneousGestures: (a, b) => [a, b],
    },
    "expo-haptics": {
      ImpactFeedbackStyle: { Heavy: "Heavy", Light: "Light" },
      impactAsync: () => {
        hapticsCalls += 1;
      },
    },
    "react-native-reanimated": {
      Easing: { out: (x) => x, cubic: (x) => x },
      useSharedValue: makeSharedValue,
      withDelay: (_d, v) => v,
      withSequence: (...vals) => vals[vals.length - 1],
      withSpring: (v) => v,
      withTiming: (v, _opts, cb) => {
        if (cb) cb(true);
        return v;
      },
    },
    "react-native-worklets": {
      scheduleOnRN: (fn, ...args) => fn(...args),
    },
    "@components/fullView/cardSwipeMotion.js": { MAX_DRAG_ANGLE: 24 },
    "@components/fullView/fullViewLayout.js": {
      VIEWPORT_HEIGHT: 844,
      VIEWPORT_WIDTH: 390,
    },
    "@controllers/playlists/handleToggleFavourite.js": { default: async () => true },
    "@services/trackColorsService.js": { getTrackId: (t) => t?._id || null },
    "@store/player": {
      usePlayer: Object.assign(() => true, {
        getState: () => ({ currentTrack: { _id: "t1" }, next: () => {}, prev: () => {} }),
        setState: () => {},
      }),
    },
    "@utils/playlistUtils.js": {
      getAdjacentTracks: () => ({ canGoNext: true, canGoPrev: true, nextTrack: null, prevTrack: null }),
    },
    "../../player/favouriteState.js": { updateCurrentTrackFavourite: () => {} },
  });

  mod.useFullViewGestures({
    trackId: "t1",
    videoUrl: null,
    showLyrics: false,
    translateY,
    isPlaylistOpenSV,
    onOpenPlaylistSheet: () => {
      openCalls += 1;
    },
    cardSizeSV,
    cardAngle,
    isCommittingSwipe,
    isDraggingHorizontalSV,
    isSpeedActiveSV,
    heartScale,
    heartOpacity,
    onToggleVideo: () => {},
    onGoBack: () => {
      goBackCalls += 1;
    },
    commitPreviewRef: { current: null },
    resetPreviewRef: { current: null },
    setSkipCoverTransition: () => {},
  });

  assert.equal(panConfigs.length, 2);
  const [verticalPan, horizontalPan] = panConfigs;

  // 1. Upward drag crossing threshold triggers onOpenPlaylistSheet once
  verticalPan.onActivate();
  verticalPan.onUpdate({ translationY: -40 });
  assert.equal(openCalls, 0);
  verticalPan.onUpdate({ translationY: -80 });
  verticalPan.onUpdate({ translationY: -120 });
  assert.equal(openCalls, 1);
  assert.equal(hapticsCalls, 1);
  verticalPan.onDeactivate({ canceled: false, translationY: -120, velocityY: -700 });
  assert.equal(openCalls, 1);

  // 2. Fast upward flick below distance threshold triggers onOpenPlaylistSheet on release
  verticalPan.onActivate();
  verticalPan.onUpdate({ translationY: -30 });
  assert.equal(openCalls, 1);
  verticalPan.onDeactivate({ canceled: false, translationY: -30, velocityY: -620 });
  assert.equal(openCalls, 2);

  // 3. While sheet is open, vertical and horizontal gestures are blocked
  isPlaylistOpenSV.set(true);
  verticalPan.onActivate();
  verticalPan.onUpdate({ translationY: -100 });
  assert.equal(openCalls, 2);
  horizontalPan.onActivate();
  horizontalPan.onUpdate({ translationX: -120 });
  assert.equal(cardAngle.get(), 0);
  assert.equal(isDraggingHorizontalSV.get(), false);

  // 4. Once closed, downward swipe dismisses Full View
  isPlaylistOpenSV.set(false);
  verticalPan.onActivate();
  verticalPan.onUpdate({ translationY: 160 });
  verticalPan.onDeactivate({ canceled: false, translationY: 160, velocityY: 400 });
  assert.equal(goBackCalls, 1);
});

test("All 4 bottom sheets use @expo/ui/community/bottom-sheet via ExpoBottomSheet and compile cleanly", () => {
  const sheetFiles = [
    "components/ExpoBottomSheet.jsx",
    "components/playlists/LongPressOptions.jsx",
    "components/popup/PopUpOptionsSheet.jsx",
    "components/fullView/RecommendedNextSection.jsx",
    "components/fullView/PlaylistBottomSheet.jsx",
    "components/fullView/SideSpeedZone.jsx",
    "app/secure/(trackFullView)/TrackControllerFullView.jsx",
  ];

  for (const relPath of sheetFiles) {
    const filePath = path.join(srcDir, relPath);
    const source = fs.readFileSync(filePath, "utf8");
    const transformed = babel.transformSync(source, {
      filename: filePath,
      presets: [require.resolve("../../node_modules/babel-preset-expo")],
      configFile: false,
      babelrc: false,
    });
    assert.ok(transformed?.code, `Expected Babel+ReactCompiler output for ${relPath}`);
  }

  for (const relPath of [
    "components/playlists/LongPressOptions.jsx",
    "components/popup/PopUpOptionsSheet.jsx",
    "components/fullView/RecommendedNextSection.jsx",
    "components/fullView/PlaylistBottomSheet.jsx",
  ]) {
    const src = fs.readFileSync(path.join(srcDir, relPath), "utf8");
    assert.ok(src.includes("ExpoBottomSheet"), `${relPath} should render ExpoBottomSheet`);
    assert.ok(
      src.includes("@expo/ui/community/bottom-sheet"),
      `${relPath} should import from @expo/ui/community/bottom-sheet`,
    );
    assert.ok(src.includes("BottomSheetView"), `${relPath} should wrap content in BottomSheetView`);
    assert.equal(/\bModal\b/.test(src), false, `${relPath} should not use RN Modal`);
  }

  const playlistSheetSrc = fs.readFileSync(
    path.join(srcDir, "components/fullView/PlaylistBottomSheet.jsx"),
    "utf8",
  );
  assert.ok(playlistSheetSrc.includes("BottomSheetScrollView"));
  assert.equal(playlistSheetSrc.includes("playlistTranslateY"), false);

  const fullViewSrc = fs.readFileSync(
    path.join(srcDir, "app/secure/(trackFullView)/TrackControllerFullView.jsx"),
    "utf8",
  );
  assert.equal(fullViewSrc.includes("playlistTranslateY"), false);
  assert.ok(fullViewSrc.includes("isPlaylistOpenSV"));
});
