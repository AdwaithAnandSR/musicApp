const {
  AndroidConfig,
  CodeGenerator,
  createRunOncePlugin,
  withAndroidManifest,
  withMainActivity,
} = require("expo/config-plugins");

const PLUGIN_NAME = "with-media-search-intent";
const PLUGIN_VERSION = "1.0.0";

const MEDIA_PLAY_FROM_SEARCH_ACTION =
  "android.media.action.MEDIA_PLAY_FROM_SEARCH";
const DEFAULT_CATEGORY = "android.intent.category.DEFAULT";

const REQUIRED_IMPORTS = [
  "import android.app.SearchManager",
  "import android.content.Intent",
  "import android.net.Uri",
  "import android.provider.MediaStore",
];

function getAppScheme(config) {
  const rawScheme = Array.isArray(config.scheme)
    ? config.scheme[0]
    : config.scheme;
  if (typeof rawScheme === "string" && rawScheme.trim()) {
    return rawScheme.trim();
  }
  return "music";
}

function escapeKotlinString(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function addMediaSearchIntentFilter(mainActivity) {
  if (!mainActivity.$) {
    mainActivity.$ = {};
  }
  mainActivity.$["android:launchMode"] = "singleTask";

  if (!Array.isArray(mainActivity["intent-filter"])) {
    mainActivity["intent-filter"] = [];
  }

  const existingFilter = mainActivity["intent-filter"].find((filter) =>
    filter?.action?.some(
      (action) =>
        action?.$?.["android:name"] === MEDIA_PLAY_FROM_SEARCH_ACTION,
    ),
  );

  if (existingFilter) {
    if (!Array.isArray(existingFilter.category)) {
      existingFilter.category = [];
    }
    const hasDefaultCategory = existingFilter.category.some(
      (category) => category?.$?.["android:name"] === DEFAULT_CATEGORY,
    );
    if (!hasDefaultCategory) {
      existingFilter.category.push({
        $: { "android:name": DEFAULT_CATEGORY },
      });
    }
    return;
  }

  mainActivity["intent-filter"].push({
    action: [
      {
        $: { "android:name": MEDIA_PLAY_FROM_SEARCH_ACTION },
      },
    ],
    category: [
      {
        $: { "android:name": DEFAULT_CATEGORY },
      },
    ],
  });
}

function modifyMainActivityKotlin(contents, appScheme) {
  const safeScheme = escapeKotlinString(appScheme);

  let nextContents = contents;

  // Strip our previous import block first so we avoid duplicate import warnings
  const sanitizedForImports = CodeGenerator.removeGeneratedContents(
    nextContents,
    "media-search-imports",
  );
  const baseForImports = sanitizedForImports ?? nextContents;
  const missingImports = REQUIRED_IMPORTS.filter(
    (imp) => !baseForImports.includes(imp),
  );

  if (missingImports.length > 0) {
    const importMerge = CodeGenerator.mergeContents({
      src: nextContents,
      newSrc: missingImports.join("\n"),
      tag: "media-search-imports",
      anchor: /^package\s+.+$/m,
      offset: 1,
      comment: "//",
    });
    nextContents = importMerge.contents;
  } else if (sanitizedForImports !== null) {
    nextContents = sanitizedForImports;
  }

  const onCreateMerge = CodeGenerator.mergeContents({
    src: nextContents,
    newSrc: "    rewriteMediaSearchIntent(intent)",
    tag: "media-search-on-create",
    anchor: /super\.onCreate\(/,
    offset: 0,
    comment: "//",
  });
  nextContents = onCreateMerge.contents;

  const helperMethods = [
    "  override fun onNewIntent(intent: Intent) {",
    "    rewriteMediaSearchIntent(intent)",
    "    setIntent(intent)",
    "    super.onNewIntent(intent)",
    "  }",
    "",
    "  private fun rewriteMediaSearchIntent(incomingIntent: Intent?) {",
    "    if (incomingIntent == null) return",
    "    if (incomingIntent.action != MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH) return",
    "",
    '    val query = incomingIntent.getStringExtra(SearchManager.QUERY)?.trim() ?: ""',
    '    val focus = incomingIntent.getStringExtra(MediaStore.EXTRA_MEDIA_FOCUS)?.trim() ?: ""',
    '    val title = incomingIntent.getStringExtra(MediaStore.EXTRA_MEDIA_TITLE)?.trim() ?: ""',
    '    val artist = incomingIntent.getStringExtra(MediaStore.EXTRA_MEDIA_ARTIST)?.trim() ?: ""',
    '    val playlist = incomingIntent.getStringExtra(MediaStore.EXTRA_MEDIA_PLAYLIST)?.trim() ?: ""',
    '    val genre = incomingIntent.getStringExtra(MediaStore.EXTRA_MEDIA_GENRE)?.trim() ?: ""',
    "",
    "    val effectiveQuery = if (query.isNotEmpty()) {",
    "      query",
    "    } else {",
    '      listOf(title, artist, playlist, genre).firstOrNull { it.isNotEmpty() } ?: ""',
    "    }",
    "",
    "    val deepLink = Uri.parse(",
    `      "${safeScheme}://play" +`,
    '        "?q=${Uri.encode(effectiveQuery)}" +',
    '        "&focus=${Uri.encode(focus)}" +',
    '        "&playlist=${Uri.encode(playlist)}" +',
    '        "&artist=${Uri.encode(artist)}" +',
    '        "&genre=${Uri.encode(genre)}" +',
    '        "&title=${Uri.encode(title)}"',
    "    )",
    "",
    "    incomingIntent.action = Intent.ACTION_VIEW",
    "    incomingIntent.data = deepLink",
    "  }",
  ].join("\n");

  const methodsMerge = CodeGenerator.mergeContents({
    src: nextContents,
    newSrc: helperMethods,
    tag: "media-search-methods",
    anchor: /override fun getMainComponentName\(/,
    offset: 0,
    comment: "//",
  });

  return methodsMerge.contents;
}

const withMediaSearchIntent = (config) => {
  const appScheme = getAppScheme(config);

  config = withAndroidManifest(config, (modConfig) => {
    const mainActivity = AndroidConfig.Manifest.getMainActivityOrThrow(
      modConfig.modResults,
    );
    addMediaSearchIntentFilter(mainActivity);
    return modConfig;
  });

  config = withMainActivity(config, (modConfig) => {
    if (modConfig.modResults.language !== "kt") {
      throw new Error(
        `withMediaSearchIntent only supports Kotlin MainActivity (found "${modConfig.modResults.language}").`,
      );
    }
    modConfig.modResults.contents = modifyMainActivityKotlin(
      modConfig.modResults.contents,
      appScheme,
    );
    return modConfig;
  });

  return config;
};

module.exports = createRunOncePlugin(
  withMediaSearchIntent,
  PLUGIN_NAME,
  PLUGIN_VERSION,
);
