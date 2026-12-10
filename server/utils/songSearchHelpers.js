export const SONG_EXCLUDE_PROJECTION = {
  lyrics: 0,
  lyricsAsText: 0,
};

export const LANGUAGE_DEFS = [
  {
    name: "Malayalam",
    code: "ml",
    aliases: ["malayalam", "mollywood", "mallu"],
  },
  {
    name: "Tamil",
    code: "ta",
    aliases: ["tamil", "kollywood"],
  },
  {
    name: "Hindi",
    code: "hi",
    aliases: ["hindi", "bollywood"],
  },
  {
    name: "Telugu",
    code: "te",
    aliases: ["telugu", "tollywood"],
  },
  {
    name: "Kannada",
    code: "kn",
    aliases: ["kannada", "sandalwood"],
  },
  {
    name: "Punjabi",
    code: "pa",
    aliases: ["punjabi"],
  },
  {
    name: "Bengali",
    code: "bn",
    aliases: ["bengali", "bangla"],
  },
  {
    name: "English",
    code: "en",
    aliases: ["english"],
  },
  {
    name: "Spanish",
    code: "es",
    aliases: ["spanish", "latin"],
  },
  {
    name: "Korean",
    code: "ko",
    aliases: ["korean", "kpop", "k-pop"],
  },
  {
    name: "Arabic",
    code: "ar",
    aliases: ["arabic"],
  },
];

const LANGUAGE_BY_KEY = new Map();
for (const def of LANGUAGE_DEFS) {
  LANGUAGE_BY_KEY.set(def.name.toLowerCase(), def);
  LANGUAGE_BY_KEY.set(def.code.toLowerCase(), def);
  for (const alias of def.aliases) {
    LANGUAGE_BY_KEY.set(alias.toLowerCase(), def);
  }
}

export function escapeRegex(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function toTitleCase(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .replace(/(^|[\s\-_/])\w/g, (char) => char.toUpperCase());
}

export function slugify(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Builds a regex string matching flexible separators between words (spaces, dots, hyphens).
 */
export function buildFlexibleSpaceRegex(phrase) {
  const words = String(phrase || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "";
  return words.map(escapeRegex).join("[\\s.\\-_,|]+");
}

/**
 * Builds a regex pattern that also matches dotted/spaced initials like "AR Rahman" <-> "A.R. Rahman".
 */
export function buildEntityRegexPattern(phrase) {
  const clean = String(phrase || "").trim();
  if (!clean) return "";

  const baseFlex = buildFlexibleSpaceRegex(clean);
  const words = clean.split(/\s+/).filter(Boolean);
  const variants = [baseFlex];

  // Handle compact initials like "AR Rahman" -> "A.R. Rahman" / "A R Rahman"
  if (words.length >= 2) {
    const firstClean = words[0].replace(/\./g, "");
    if (firstClean.length >= 2 && firstClean.length <= 3 && /^[a-zA-Z]+$/.test(firstClean)) {
      const initialPattern = firstClean.split("").map(escapeRegex).join("[.\\s]*");
      const restPattern = words.slice(1).map(escapeRegex).join("[\\s.\\-_]+");
      variants.push(`${initialPattern}[.\\s]+${restPattern}`);
    }
  }

  // Handle dotted initials like "A.R. Rahman" -> "AR Rahman"
  const dotStripped = clean.replace(/\./g, " ").replace(/\s+/g, " ").trim();
  if (dotStripped !== clean) {
    const compact = clean.replace(/\./g, "").replace(/\s+/g, " ").trim();
    if (compact) variants.push(buildFlexibleSpaceRegex(compact));
    variants.push(buildFlexibleSpaceRegex(dotStripped));
  }

  const unique = Array.from(new Set(variants.filter(Boolean)));
  return unique.length === 1 ? unique[0] : `(?:${unique.join("|")})`;
}

export function resolveLanguageDef(value) {
  if (!value || typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  if (!key || key === "unknown") return null;
  return LANGUAGE_BY_KEY.get(key) || null;
}

export function getSongLanguageMatchers(song) {
  const rawLangName = song?.metadata?.language;
  const rawLangCode = song?.lang;

  const def = resolveLanguageDef(rawLangName) || resolveLanguageDef(rawLangCode);
  if (def) {
    return {
      names: [def.name],
      codes: [def.code],
      nameRegex: new RegExp(`^${escapeRegex(def.name)}$`, "i"),
      regionRegex: new RegExp(
        def.aliases.map(escapeRegex).join("|"),
        "i",
      ),
    };
  }

  if (rawLangName && rawLangName.trim() && rawLangName.trim().toLowerCase() !== "unknown") {
    const trimmed = rawLangName.trim();
    return {
      names: [trimmed],
      codes: rawLangCode ? [rawLangCode.trim().toLowerCase()] : [],
      nameRegex: new RegExp(`^${escapeRegex(trimmed)}$`, "i"),
      regionRegex: null,
    };
  }

  if (rawLangCode && rawLangCode.trim()) {
    return {
      names: [],
      codes: [rawLangCode.trim().toLowerCase()],
      nameRegex: null,
      regionRegex: null,
    };
  }

  return null;
}

/**
 * Ensures an aggregation field is treated as an array even if legacy/dirty data stored a scalar string.
 */
export function safeArrayExpr(fieldPath) {
  return {
    $cond: [
      { $isArray: fieldPath },
      fieldPath,
      {
        $cond: [
          {
            $and: [
              { $ne: [fieldPath, null] },
              { $eq: [{ $type: fieldPath }, "string"] },
            ],
          },
          [fieldPath],
          [],
        ],
      },
    ],
  };
}

export function safeStringExpr(expr) {
  return {
    $cond: [
      { $eq: [{ $type: expr }, "string"] },
      expr,
      {
        $convert: {
          input: expr,
          to: "string",
          onError: "",
          onNull: "",
        },
      },
    ],
  };
}

export function safeRegexMatchExpr(expr, regexPattern) {
  return {
    $regexMatch: {
      input: safeStringExpr(expr),
      regex: regexPattern,
      options: "i",
    },
  };
}

export function arrayMatchCountExpr(fieldPath, regexPattern) {
  if (!regexPattern) return 0;
  return {
    $size: {
      $filter: {
        input: safeArrayExpr(fieldPath),
        as: "item",
        cond: {
          $regexMatch: {
            input: { $trim: { input: safeStringExpr("$$item") } },
            regex: regexPattern,
            options: "i",
          },
        },
      },
    },
  };
}

export function isNumberInRangeExpr(fieldPath, min, max) {
  const checks = [{ $isNumber: fieldPath }];
  if (min !== undefined && min !== null) {
    checks.push({ $gte: [fieldPath, min] });
  }
  if (max !== undefined && max !== null) {
    checks.push({ $lte: [fieldPath, max] });
  }
  return { $and: checks };
}
