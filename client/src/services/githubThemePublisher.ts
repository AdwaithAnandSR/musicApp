import {
  ALLOWED_SPRITE_SIZES,
  ATLAS_BLEND_MODES,
  ATLAS_TINT_MODES,
  DEFAULT_FADE_CONFIG,
  DEFAULT_MOTION_CONFIG,
  HEADER_GRADIENT_LIMITS,
  MOTION_MODES,
  PARTICLE_LIMITS,
  SPRITE_LIMITS,
  TWINKLE_CURVES,
  type AllowedSpriteSize,
  type AtlasBlendMode,
  type AtlasTintMode,
  type MotionMode,
  type TwinkleCurve,
} from "@constants/particleSchema";
import {
  SEASONAL_PARTICLES,
  type ParticleFadeConfig,
  type ParticleMotionConfig,
  type RGBTuple,
  type SeasonalParticleConfig,
} from "@constants/seasonalParticles";

export { HEADER_GRADIENT_LIMITS, PARTICLE_LIMITS, SPRITE_LIMITS };

export const DEFAULT_DISPATCH_EVENT_TYPE = "deploy_seasonal_particles";

export interface SpriteCellPayload {
  name: string;
  code: string;
  weight?: number;
  scaleMult?: number;
  rotateMult?: number;
}

export type PublishMode = "cells" | "raw_files";

export interface GitHubPublishParams {
  owner: string;
  repo: string;
  /** Ephemeral GitHub PAT (`repo` or fine-grained `contents:write`). Never stored. */
  token: string;
  eventType?: string;
  label?: string;
  notes?: string;
  config: SeasonalParticleConfig;
  headerGradient: readonly string[];
  /** Optional enabled sprite cells to also update `client/src/constants/particleSprites.tsx`. */
  spriteCells?: readonly SpriteCellPayload[];
  /** `"cells"` (default) updates via structured config/cells; `"raw_files"` rewrites full AI-generated files. */
  publishMode?: PublishMode;
  /** Full replacement content for `client/src/constants/seasonalParticles.ts` when `publishMode === "raw_files"`. */
  rawSeasonalParticlesTs?: string;
  /** Full replacement content for `client/src/constants/particleSprites.tsx` when `publishMode === "raw_files"`. */
  rawParticleSpritesTsx?: string;
  /** Open a Pull Request instead of pushing directly to `baseBranch`. */
  createPr?: boolean;
  /** Target branch (defaults to `"main"`). */
  baseBranch?: string;
  /** Bypass repository_dispatch and commit atomically via GitHub Git Data API. */
  useDirectGitApi?: boolean;
  signal?: AbortSignal;
}

export interface GitHubPublishResult {
  ok: boolean;
  status: number;
  message: string;
  publishedAt?: string;
  endpoint?: string;
  prUrl?: string;
  commitSha?: string;
  method?: "dispatch" | "git_api";
}

const SLUG_REGEX = /^[a-zA-Z0-9._-]+$/;
const BRANCH_REGEX = /^[a-zA-Z0-9._/-]{1,100}$/;
const EVENT_TYPE_REGEX = /^[a-zA-Z0-9._:-]{1,100}$/;
const HEX6_REGEX = /^#[0-9a-fA-F]{6}$/;

const PARTICLES_FILE_PATH = "client/src/constants/seasonalParticles.ts";
const SPRITES_FILE_PATH = "client/src/constants/particleSprites.tsx";

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const roundTo = (value: number, decimals: number) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

export function isValidHexColor(value: string): boolean {
  return HEX6_REGEX.test(value.trim());
}

export function hexToRgbTuple(hex: string): RGBTuple | null {
  const trimmed = hex.trim();
  if (!HEX6_REGEX.test(trimmed)) return null;
  const r = roundTo(Number.parseInt(trimmed.slice(1, 3), 16) / 255, 3);
  const g = roundTo(Number.parseInt(trimmed.slice(3, 5), 16) / 255, 3);
  const b = roundTo(Number.parseInt(trimmed.slice(5, 7), 16) / 255, 3);
  return [r, g, b];
}

export function rgbTupleToHex(rgb: RGBTuple): string {
  const toByte = (ch: number) =>
    Math.round(clamp(ch, 0, 1) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toByte(rgb[0])}${toByte(rgb[1])}${toByte(rgb[2])}`.toUpperCase();
}

const sanitizeNumber = (
  value: unknown,
  fallback: number,
  { min, max }: { min: number; max: number },
  decimals = 2,
) => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return roundTo(clamp(fallback, min, max), decimals);
  }
  return roundTo(clamp(value, min, max), decimals);
};

const sanitizePair = (
  value: unknown,
  fallback: readonly [number, number],
  bounds: { min: number; max: number },
  decimals = 2,
): readonly [number, number] => {
  const a = sanitizeNumber(
    Array.isArray(value) ? value[0] : undefined,
    fallback[0],
    bounds,
    decimals,
  );
  const b = sanitizeNumber(
    Array.isArray(value) ? value[1] : undefined,
    fallback[1],
    bounds,
    decimals,
  );
  return a <= b ? [a, b] : [b, a];
};

const sanitizeRgb = (value: unknown, fallback: RGBTuple): RGBTuple => {
  if (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === "number" && Number.isFinite(n))
  ) {
    return [
      roundTo(clamp(value[0], 0, 1), 3),
      roundTo(clamp(value[1], 0, 1), 3),
      roundTo(clamp(value[2], 0, 1), 3),
    ];
  }
  return [fallback[0], fallback[1], fallback[2]];
};

const pickAllowed = <T extends string | number>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T => (allowed.includes(value as T) ? (value as T) : fallback);

export function sanitizeMotionConfig(
  input?: Partial<ParticleMotionConfig>,
): ParticleMotionConfig {
  const d = DEFAULT_MOTION_CONFIG;
  return {
    mode: pickAllowed<MotionMode>(input?.mode, MOTION_MODES, d.mode),
    swayAmpRange: sanitizePair(
      input?.swayAmpRange,
      d.swayAmpRange,
      PARTICLE_LIMITS.swayAmp,
      0,
    ),
    swayFreqRange: sanitizePair(
      input?.swayFreqRange,
      d.swayFreqRange,
      PARTICLE_LIMITS.swayFreq,
      2,
    ),
    secondarySwayFreqRatio: sanitizeNumber(
      input?.secondarySwayFreqRatio,
      d.secondarySwayFreqRatio,
      PARTICLE_LIMITS.secondarySwayFreqRatio,
    ),
    secondarySwayAmpRatio: sanitizeNumber(
      input?.secondarySwayAmpRatio,
      d.secondarySwayAmpRatio,
      PARTICLE_LIMITS.secondarySwayAmpRatio,
    ),
    depthRange: sanitizePair(
      input?.depthRange,
      d.depthRange,
      PARTICLE_LIMITS.depth,
      2,
    ),
    sizeFactorRange: sanitizePair(
      input?.sizeFactorRange,
      d.sizeFactorRange,
      PARTICLE_LIMITS.sizeFactor,
      2,
    ),
    rotSpeedRange: sanitizePair(
      input?.rotSpeedRange,
      d.rotSpeedRange,
      PARTICLE_LIMITS.rotSpeed,
      2,
    ),
    scalePulseAmp: sanitizeNumber(
      input?.scalePulseAmp,
      d.scalePulseAmp,
      PARTICLE_LIMITS.scalePulseAmp,
    ),
    scalePulseFreq: sanitizeNumber(
      input?.scalePulseFreq,
      d.scalePulseFreq,
      PARTICLE_LIMITS.scalePulseFreq,
    ),
    verticalBobAmp: Math.round(
      sanitizeNumber(
        input?.verticalBobAmp,
        d.verticalBobAmp,
        PARTICLE_LIMITS.verticalBobAmp,
        0,
      ),
    ),
    windGustAmp: Math.round(
      sanitizeNumber(
        input?.windGustAmp,
        d.windGustAmp,
        PARTICLE_LIMITS.windGustAmp,
        0,
      ),
    ),
    windGustFreq: sanitizeNumber(
      input?.windGustFreq,
      d.windGustFreq,
      PARTICLE_LIMITS.windGustFreq,
    ),
  };
}

export function sanitizeFadeConfig(
  input?: Partial<ParticleFadeConfig>,
): ParticleFadeConfig {
  const d = DEFAULT_FADE_CONFIG;
  return {
    top: sanitizePair(input?.top, d.top, PARTICLE_LIMITS.fadeEdge, 2),
    bottom: sanitizePair(input?.bottom, d.bottom, PARTICLE_LIMITS.fadeEdge, 2),
    horizontal: sanitizePair(
      input?.horizontal,
      d.horizontal,
      PARTICLE_LIMITS.fadeEdge,
      2,
    ),
    twinkleCurve: pickAllowed<TwinkleCurve>(
      input?.twinkleCurve,
      TWINKLE_CURVES,
      d.twinkleCurve,
    ),
    twinkleBase: sanitizeNumber(
      input?.twinkleBase,
      d.twinkleBase,
      PARTICLE_LIMITS.twinkleBase,
    ),
    twinkleAmp: sanitizeNumber(
      input?.twinkleAmp,
      d.twinkleAmp,
      PARTICLE_LIMITS.twinkleAmp,
    ),
    twinkleFreq: sanitizeNumber(
      input?.twinkleFreq,
      d.twinkleFreq,
      PARTICLE_LIMITS.twinkleFreq,
    ),
  };
}

export function sanitizeParticleConfig(
  input: Partial<SeasonalParticleConfig>,
): SeasonalParticleConfig {
  const base: SeasonalParticleConfig = {
    count: Math.round(
      sanitizeNumber(input.count, SEASONAL_PARTICLES.count, PARTICLE_LIMITS.count, 0),
    ),
    speed: sanitizeNumber(input.speed, SEASONAL_PARTICLES.speed, PARTICLE_LIMITS.speed),
    swayFrequency: sanitizeNumber(
      input.swayFrequency,
      SEASONAL_PARTICLES.swayFrequency,
      PARTICLE_LIMITS.swayFrequency,
    ),
    haloBlur: sanitizeNumber(
      input.haloBlur,
      SEASONAL_PARTICLES.haloBlur,
      PARTICLE_LIMITS.haloBlur,
    ),
    crystalBlur: sanitizeNumber(
      input.crystalBlur,
      SEASONAL_PARTICLES.crystalBlur,
      PARTICLE_LIMITS.crystalBlur,
    ),
    baseScale: sanitizeNumber(
      input.baseScale,
      SEASONAL_PARTICLES.baseScale,
      PARTICLE_LIMITS.baseScale,
    ),
    scaleRange: sanitizeNumber(
      input.scaleRange,
      SEASONAL_PARTICLES.scaleRange,
      PARTICLE_LIMITS.scaleRange,
    ),
    baseSpeedPx: Math.round(
      sanitizeNumber(
        input.baseSpeedPx,
        SEASONAL_PARTICLES.baseSpeedPx,
        PARTICLE_LIMITS.baseSpeedPx,
        0,
      ),
    ),
    driftXPx: Math.round(
      sanitizeNumber(
        input.driftXPx,
        SEASONAL_PARTICLES.driftXPx,
        PARTICLE_LIMITS.driftXPx,
        0,
      ),
    ),
    baseAlpha: sanitizeNumber(
      input.baseAlpha,
      SEASONAL_PARTICLES.baseAlpha,
      PARTICLE_LIMITS.baseAlpha,
    ),
    alphaRange: sanitizeNumber(
      input.alphaRange,
      SEASONAL_PARTICLES.alphaRange,
      PARTICLE_LIMITS.alphaRange,
    ),
    primaryColor: sanitizeRgb(input.primaryColor, SEASONAL_PARTICLES.primaryColor),
    secondaryColor: sanitizeRgb(
      input.secondaryColor,
      SEASONAL_PARTICLES.secondaryColor,
    ),
    accentColor: sanitizeRgb(input.accentColor, SEASONAL_PARTICLES.accentColor),
    accentMix: sanitizeNumber(
      input.accentMix,
      SEASONAL_PARTICLES.accentMix,
      PARTICLE_LIMITS.accentMix,
    ),
    rotateFactor: sanitizeNumber(
      input.rotateFactor,
      SEASONAL_PARTICLES.rotateFactor,
      PARTICLE_LIMITS.rotateFactor,
    ),
  };

  if (input.spriteSize !== undefined) {
    base.spriteSize = pickAllowed<AllowedSpriteSize>(
      input.spriteSize,
      ALLOWED_SPRITE_SIZES,
      64,
    );
  }
  if (input.particleMargin !== undefined) {
    base.particleMargin = Math.round(
      sanitizeNumber(input.particleMargin, 48, PARTICLE_LIMITS.particleMargin, 0),
    );
  }
  if (input.seed !== undefined) {
    base.seed = Math.round(
      sanitizeNumber(input.seed, 202612, PARTICLE_LIMITS.seed, 0),
    );
  }
  if (input.tintMode !== undefined) {
    base.tintMode = pickAllowed<AtlasTintMode>(
      input.tintMode,
      ATLAS_TINT_MODES,
      "modulate",
    );
  }
  if (input.blendMode !== undefined) {
    base.blendMode = pickAllowed<AtlasBlendMode>(
      input.blendMode,
      ATLAS_BLEND_MODES,
      "srcOver",
    );
  }
  if (input.motion !== undefined) {
    base.motion = sanitizeMotionConfig(input.motion);
  }
  if (input.fade !== undefined) {
    base.fade = sanitizeFadeConfig(input.fade);
  }

  return base;
}

export function sanitizeHeaderGradient(gradient: readonly string[]): string[] {
  const fallback = ["#C4B5FD", "#f9f8ff", "#d4c4ff"];
  const valid = gradient
    .filter((stop): stop is string => typeof stop === "string" && isValidHexColor(stop))
    .map((stop) => stop.trim())
    .slice(0, HEADER_GRADIENT_LIMITS.maxStops);

  return valid.length >= HEADER_GRADIENT_LIMITS.minStops ? valid : fallback;
}

export function sanitizeSpriteCells(
  cells: readonly SpriteCellPayload[],
): { cells: SpriteCellPayload[] } | { error: string } {
  if (!Array.isArray(cells) || cells.length === 0) {
    return { error: "Enable at least one sprite cell before publishing sprites." };
  }
  if (cells.length > SPRITE_LIMITS.maxCells) {
    return {
      error: `Too many sprite cells (max ${SPRITE_LIMITS.maxCells}).`,
    };
  }

  let totalLength = 0;
  const sanitized: SpriteCellPayload[] = [];
  for (let i = 0; i < cells.length; i += 1) {
    const raw = cells[i];
    const cleanName =
      (typeof raw?.name === "string" ? raw.name : "")
        .replace(/\*\/|[\r\n{}]/g, " ")
        .trim()
        .slice(0, SPRITE_LIMITS.maxNameLength) || `Sprite ${i + 1}`;
    const cleanCode = typeof raw?.code === "string" ? raw.code.trim() : "";

    if (!cleanCode) {
      return { error: `Sprite cell "${cleanName}" is empty.` };
    }
    if (cleanCode.length > SPRITE_LIMITS.maxCodeLength) {
      return {
        error: `Sprite cell "${cleanName}" exceeds ${SPRITE_LIMITS.maxCodeLength} characters.`,
      };
    }
    totalLength += cleanCode.length;
    if (totalLength > SPRITE_LIMITS.maxTotalCodeLength) {
      return {
        error: `Combined sprite code exceeds ${SPRITE_LIMITS.maxTotalCodeLength} characters.`,
      };
    }
    const weight =
      typeof raw?.weight === "number" && Number.isFinite(raw.weight) && raw.weight > 0
        ? roundTo(clamp(raw.weight, 0.05, 100), 2)
        : 1;
    const scaleMult =
      typeof raw?.scaleMult === "number" && Number.isFinite(raw.scaleMult) && raw.scaleMult > 0
        ? roundTo(clamp(raw.scaleMult, 0.1, 4), 2)
        : 1;
    const rotateMult =
      typeof raw?.rotateMult === "number" && Number.isFinite(raw.rotateMult)
        ? roundTo(clamp(raw.rotateMult, -5, 5), 2)
        : 1;
    sanitized.push({ name: cleanName, code: cleanCode, weight, scaleMult, rotateMult });
  }

  return { cells: sanitized };
}

export function formatSeasonalParticlesTs(
  rawConfig: SeasonalParticleConfig,
  rawGradient: readonly string[],
): string {
  const c = sanitizeParticleConfig(rawConfig);
  const g = sanitizeHeaderGradient(rawGradient);
  const fmtRgb = (t: RGBTuple) => `[${t[0]}, ${t[1]}, ${t[2]}]`;
  const fmtPair = (p: readonly [number, number]) => `[${p[0]}, ${p[1]}]`;

  const optionalLines: string[] = [];
  if (c.spriteSize !== undefined) optionalLines.push(`  spriteSize: ${c.spriteSize},`);
  if (c.particleMargin !== undefined) optionalLines.push(`  particleMargin: ${c.particleMargin},`);
  if (c.seed !== undefined) optionalLines.push(`  seed: ${c.seed},`);
  if (c.tintMode !== undefined) optionalLines.push(`  tintMode: "${c.tintMode}",`);
  if (c.blendMode !== undefined) optionalLines.push(`  blendMode: "${c.blendMode}",`);
  if (c.motion) {
    optionalLines.push(
      `  motion: {`,
      `    mode: "${c.motion.mode}",`,
      `    swayAmpRange: ${fmtPair(c.motion.swayAmpRange)},`,
      `    swayFreqRange: ${fmtPair(c.motion.swayFreqRange)},`,
      `    secondarySwayFreqRatio: ${c.motion.secondarySwayFreqRatio},`,
      `    secondarySwayAmpRatio: ${c.motion.secondarySwayAmpRatio},`,
      `    depthRange: ${fmtPair(c.motion.depthRange)},`,
      `    sizeFactorRange: ${fmtPair(c.motion.sizeFactorRange)},`,
      `    rotSpeedRange: ${fmtPair(c.motion.rotSpeedRange)},`,
      `    scalePulseAmp: ${c.motion.scalePulseAmp},`,
      `    scalePulseFreq: ${c.motion.scalePulseFreq},`,
      `    verticalBobAmp: ${c.motion.verticalBobAmp},`,
      `    windGustAmp: ${c.motion.windGustAmp},`,
      `    windGustFreq: ${c.motion.windGustFreq},`,
      `  },`,
    );
  }
  if (c.fade) {
    optionalLines.push(
      `  fade: {`,
      `    top: ${fmtPair(c.fade.top)},`,
      `    bottom: ${fmtPair(c.fade.bottom)},`,
      ...(c.fade.horizontal ? [`    horizontal: ${fmtPair(c.fade.horizontal)},`] : []),
      `    twinkleCurve: "${c.fade.twinkleCurve}",`,
      `    twinkleBase: ${c.fade.twinkleBase},`,
      `    twinkleAmp: ${c.fade.twinkleAmp},`,
      `    twinkleFreq: ${c.fade.twinkleFreq},`,
      `  },`,
    );
  }

  return `import type {
  AllowedSpriteSize,
  AtlasBlendMode,
  AtlasTintMode,
  MotionMode,
  TwinkleCurve,
} from "@constants/particleSchema";

export type RGBTuple = readonly [number, number, number];

export interface ParticleMotionConfig {
  mode: MotionMode;
  swayAmpRange: readonly [number, number];
  swayFreqRange: readonly [number, number];
  secondarySwayFreqRatio: number;
  secondarySwayAmpRatio: number;
  depthRange: readonly [number, number];
  sizeFactorRange: readonly [number, number];
  rotSpeedRange: readonly [number, number];
  scalePulseAmp: number;
  scalePulseFreq: number;
  verticalBobAmp: number;
  windGustAmp: number;
  windGustFreq: number;
}

export interface ParticleFadeConfig {
  top: readonly [number, number];
  bottom: readonly [number, number];
  horizontal?: readonly [number, number];
  twinkleCurve: TwinkleCurve;
  twinkleBase: number;
  twinkleAmp: number;
  twinkleFreq: number;
}

export interface SeasonalParticleConfig {
  count: number;
  speed: number;
  swayFrequency: number;
  haloBlur: number;
  crystalBlur: number;
  baseScale: number;
  scaleRange: number;
  baseSpeedPx: number;
  driftXPx: number;
  baseAlpha: number;
  alphaRange: number;
  primaryColor: RGBTuple;
  secondaryColor: RGBTuple;
  accentColor: RGBTuple;
  accentMix: number;
  rotateFactor: number;
  spriteSize?: AllowedSpriteSize;
  particleMargin?: number;
  seed?: number;
  tintMode?: AtlasTintMode;
  blendMode?: AtlasBlendMode;
  motion?: ParticleMotionConfig;
  fade?: ParticleFadeConfig;
}

/**
 * Constants for the active seasonal particle effect.
 * Edit values here or publish updates via Admin -> Theme Studio.
 */
export const SEASONAL_PARTICLES: SeasonalParticleConfig = {
  count: ${c.count},
  speed: ${c.speed},
  swayFrequency: ${c.swayFrequency},
  haloBlur: ${c.haloBlur},
  crystalBlur: ${c.crystalBlur},
  baseScale: ${c.baseScale},
  scaleRange: ${c.scaleRange},
  baseSpeedPx: ${c.baseSpeedPx},
  driftXPx: ${c.driftXPx},
  baseAlpha: ${c.baseAlpha},
  alphaRange: ${c.alphaRange},
  primaryColor: ${fmtRgb(c.primaryColor)},
  secondaryColor: ${fmtRgb(c.secondaryColor)},
  accentColor: ${fmtRgb(c.accentColor)},
  accentMix: ${c.accentMix},
  rotateFactor: ${c.rotateFactor},${optionalLines.length > 0 ? `\n${optionalLines.join("\n")}` : ""}
};

export const SEASONAL_THEMES = {
  gradient: [${g.map((color) => `"${color}"`).join(", ")}],
};
`;
}

function mapGitHubErrorStatus(status: number, bodyMessage: string): string {
  if (status === 401) {
    return "Unauthorized (401): Check that your GitHub token is valid and not expired.";
  }
  if (status === 403) {
    return "Forbidden (403): Token lacks permission (contents:write / actions:write).";
  }
  if (status === 404) {
    return "Not found (404): Verify repository owner/name, branch, and token access.";
  }
  if (status === 422) {
    return bodyMessage
      ? `Validation error (422): ${bodyMessage}`
      : "Validation error (422): GitHub rejected the request payload.";
  }
  return bodyMessage
    ? `GitHub API error (${status}): ${bodyMessage}`
    : `GitHub API error (${status}).`;
}

async function readGitHubError(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return "";
    const json = JSON.parse(text) as { message?: unknown };
    return typeof json.message === "string" ? json.message : "";
  } catch {
    return "";
  }
}

function githubHeaders(token: string) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

/**
 * Atomic multi-file commit via GitHub Git Data API.
 * Supports arbitrarily large AI-generated files (bypasses the ~65 KB
 * `repository_dispatch` payload limit) and optionally opens a Pull Request.
 */
async function publishFilesViaGitDataApi(params: {
  owner: string;
  repo: string;
  token: string;
  baseBranch: string;
  label: string;
  notes: string;
  createPr: boolean;
  files: Array<{ path: string; content: string }>;
  signal?: AbortSignal;
}): Promise<GitHubPublishResult> {
  const { owner, repo, token, baseBranch, label, notes, createPr, files, signal } =
    params;
  const baseUrl = `https://api.github.com/repos/${encodeURIComponent(
    owner,
  )}/${encodeURIComponent(repo)}`;
  const headers = githubHeaders(token);
  const publishedAt = new Date().toISOString();

  const ghFetch = async (url: string, init?: RequestInit) => {
    const res = await fetch(url, { ...init, headers, signal });
    if (!res.ok) {
      const msg = await readGitHubError(res);
      throw {
        status: res.status,
        message: mapGitHubErrorStatus(res.status, msg),
        endpoint: url,
      };
    }
    return res.json();
  };

  try {
    const refData = (await ghFetch(
      `${baseUrl}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
    )) as { object?: { sha?: string } };
    const headSha = refData.object?.sha;
    if (!headSha) {
      return {
        ok: false,
        status: 0,
        message: `Could not read HEAD commit for branch "${baseBranch}".`,
        method: "git_api",
      };
    }

    const commitData = (await ghFetch(
      `${baseUrl}/git/commits/${headSha}`,
    )) as { tree?: { sha?: string } };
    const baseTreeSha = commitData.tree?.sha;
    if (!baseTreeSha) {
      return {
        ok: false,
        status: 0,
        message: "Could not resolve base tree SHA.",
        method: "git_api",
      };
    }

    const treeEntries: Array<{
      path: string;
      mode: "100644";
      type: "blob";
      sha: string;
    }> = [];

    for (const file of files) {
      const blob = (await ghFetch(`${baseUrl}/git/blobs`, {
        method: "POST",
        body: JSON.stringify({ content: file.content, encoding: "utf-8" }),
      })) as { sha?: string };
      if (!blob.sha) {
        return {
          ok: false,
          status: 0,
          message: `Failed to create Git blob for ${file.path}.`,
          method: "git_api",
        };
      }
      treeEntries.push({
        path: file.path,
        mode: "100644",
        type: "blob",
        sha: blob.sha,
      });
    }

    const newTree = (await ghFetch(`${baseUrl}/git/trees`, {
      method: "POST",
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries }),
    })) as { sha?: string };

    const safeLabel = label.replace(/[^a-zA-Z0-9._ '\-]/g, "").trim() || "Seasonal Theme";
    const commitMsg = [
      `feat: update seasonal particles (${safeLabel})`,
      notes.trim() ? `\n${notes.trim().slice(0, 400)}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const newCommit = (await ghFetch(`${baseUrl}/git/commits`, {
      method: "POST",
      body: JSON.stringify({
        message: commitMsg,
        tree: newTree.sha,
        parents: [headSha],
      }),
    })) as { sha?: string };

    if (!newCommit.sha) {
      return {
        ok: false,
        status: 0,
        message: "GitHub did not return a commit SHA.",
        method: "git_api",
      };
    }

    if (createPr) {
      const slug = safeLabel
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 32) || "theme";
      const prBranch = `theme/${slug}-${Date.now().toString(36)}`;

      await ghFetch(`${baseUrl}/git/refs`, {
        method: "POST",
        body: JSON.stringify({
          ref: `refs/heads/${prBranch}`,
          sha: newCommit.sha,
        }),
      });

      const pr = (await ghFetch(`${baseUrl}/pulls`, {
        method: "POST",
        body: JSON.stringify({
          title: `feat: seasonal theme — ${safeLabel}`,
          head: prBranch,
          base: baseBranch,
          body: [
            `Published via **Admin → Theme Studio** (Full-File AI Rewrite).`,
            "",
            `Updated files:`,
            ...files.map((f) => `- \`${f.path}\``),
            notes.trim() ? `\nNotes: ${notes.trim().slice(0, 400)}` : "",
          ].join("\n"),
        }),
      })) as { html_url?: string };

      return {
        ok: true,
        status: 201,
        message: `Opened PR for "${safeLabel}" (${files.length} file${files.length === 1 ? "" : "s"}).`,
        publishedAt,
        prUrl: pr.html_url,
        commitSha: newCommit.sha,
        endpoint: `${baseUrl}/pulls`,
        method: "git_api",
      };
    }

    await ghFetch(
      `${baseUrl}/git/refs/heads/${encodeURIComponent(baseBranch)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ sha: newCommit.sha, force: false }),
      },
    );

    return {
      ok: true,
      status: 200,
      message: `Committed "${safeLabel}" directly to ${owner}/${repo}@${baseBranch} (${files.length} file${files.length === 1 ? "" : "s"}).`,
      publishedAt,
      commitSha: newCommit.sha,
      endpoint: `${baseUrl}/git/refs/heads/${baseBranch}`,
      method: "git_api",
    };
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "message" in error &&
      "status" in error
    ) {
      const typed = error as { status: number; message: string; endpoint?: string };
      return {
        ok: false,
        status: typed.status,
        message: typed.message,
        endpoint: typed.endpoint,
        method: "git_api",
      };
    }
    return {
      ok: false,
      status: 0,
      message:
        error instanceof Error
          ? `Network error: ${error.message}`
          : "Network error while contacting GitHub Git Data API.",
      method: "git_api",
    };
  }
}

export async function publishParticlesToGitHub({
  owner,
  repo,
  token,
  eventType = DEFAULT_DISPATCH_EVENT_TYPE,
  label = "Seasonal Particles",
  notes = "",
  config,
  headerGradient,
  spriteCells,
  publishMode = "cells",
  rawSeasonalParticlesTs,
  rawParticleSpritesTsx,
  createPr = false,
  baseBranch = "main",
  useDirectGitApi = false,
  signal,
}: GitHubPublishParams): Promise<GitHubPublishResult> {
  const cleanOwner = owner.trim();
  const cleanRepo = repo.trim();
  const cleanToken = token.trim();
  const cleanEventType = (eventType || DEFAULT_DISPATCH_EVENT_TYPE).trim();
  const cleanBranch = (baseBranch || "main").trim();

  if (!cleanOwner || !SLUG_REGEX.test(cleanOwner)) {
    return { ok: false, status: 0, message: "Enter a valid GitHub repository owner." };
  }
  if (!cleanRepo || !SLUG_REGEX.test(cleanRepo)) {
    return { ok: false, status: 0, message: "Enter a valid GitHub repository name." };
  }
  if (!cleanToken) {
    return {
      ok: false,
      status: 0,
      message: "Enter a GitHub personal access token to publish.",
    };
  }
  if (!BRANCH_REGEX.test(cleanBranch)) {
    return { ok: false, status: 0, message: "Enter a valid branch name." };
  }

  const cleanLabel = label.trim().slice(0, 60) || "Seasonal Particles";

  if (publishMode === "raw_files") {
    const files: Array<{ path: string; content: string }> = [];
    const rawParticles = rawSeasonalParticlesTs?.trim() ?? "";
    const rawSprites = rawParticleSpritesTsx?.trim() ?? "";

    if (!rawParticles && !rawSprites) {
      return {
        ok: false,
        status: 0,
        message: "Paste at least one file (seasonalParticles.ts or particleSprites.tsx).",
      };
    }
    if (rawParticles.length > SPRITE_LIMITS.maxRawFileLength) {
      return {
        ok: false,
        status: 0,
        message: `seasonalParticles.ts exceeds ${SPRITE_LIMITS.maxRawFileLength} chars.`,
      };
    }
    if (rawSprites.length > SPRITE_LIMITS.maxRawFileLength) {
      return {
        ok: false,
        status: 0,
        message: `particleSprites.tsx exceeds ${SPRITE_LIMITS.maxRawFileLength} chars.`,
      };
    }
    if (rawParticles) {
      files.push({
        path: PARTICLES_FILE_PATH,
        content: rawParticles.endsWith("\n") ? rawParticles : `${rawParticles}\n`,
      });
    }
    if (rawSprites) {
      files.push({
        path: SPRITES_FILE_PATH,
        content: rawSprites.endsWith("\n") ? rawSprites : `${rawSprites}\n`,
      });
    }

    const rawPayloadBody = JSON.stringify({
      event_type: cleanEventType,
      client_payload: {
        publish_mode: "raw_files",
        create_pr: createPr,
        base_branch: cleanBranch,
        label: cleanLabel,
        published_at: new Date().toISOString(),
        ...(notes.trim() ? { notes: notes.trim().slice(0, 200) } : {}),
        ...(rawParticles ? { raw_seasonal_particles_ts: `${rawParticles}\n` } : {}),
        ...(rawSprites ? { raw_particle_sprites_tsx: `${rawSprites}\n` } : {}),
      },
    });

    // Automatically route through Git Data API when requested or when dispatch payload is too large.
    if (
      useDirectGitApi ||
      rawPayloadBody.length > SPRITE_LIMITS.dispatchPayloadSoftLimitBytes
    ) {
      return publishFilesViaGitDataApi({
        owner: cleanOwner,
        repo: cleanRepo,
        token: cleanToken,
        baseBranch: cleanBranch,
        label: cleanLabel,
        notes,
        createPr,
        files,
        signal,
      });
    }

    if (!EVENT_TYPE_REGEX.test(cleanEventType)) {
      return {
        ok: false,
        status: 0,
        message:
          "Event type may only contain letters, numbers, '.', '_', '-', or ':' (max 100 chars).",
      };
    }

    const endpoint = `https://api.github.com/repos/${encodeURIComponent(
      cleanOwner,
    )}/${encodeURIComponent(cleanRepo)}/dispatches`;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: githubHeaders(cleanToken),
        body: rawPayloadBody,
        signal,
      });
      if (response.status === 204 || response.ok) {
        return {
          ok: true,
          status: response.status,
          message: createPr
            ? `Dispatched raw-file PR "${cleanLabel}" to ${cleanOwner}/${cleanRepo} (CI will validate & open PR).`
            : `Dispatched raw-file rewrite "${cleanLabel}" to ${cleanOwner}/${cleanRepo} (CI will validate & deploy).`,
          publishedAt: new Date().toISOString(),
          endpoint,
          method: "dispatch",
        };
      }
      const msg = await readGitHubError(response);
      return {
        ok: false,
        status: response.status,
        message: mapGitHubErrorStatus(response.status, msg),
        endpoint,
        method: "dispatch",
      };
    } catch (error) {
      return {
        ok: false,
        status: 0,
        message:
          error instanceof Error
            ? `Network error: ${error.message}`
            : "Network error while contacting GitHub API.",
        endpoint,
        method: "dispatch",
      };
    }
  }

  if (!EVENT_TYPE_REGEX.test(cleanEventType)) {
    return {
      ok: false,
      status: 0,
      message:
        "Event type may only contain letters, numbers, '.', '_', '-', or ':' (max 100 chars).",
    };
  }

  const sanitizedConfig = sanitizeParticleConfig(config);
  const sanitizedGradient = sanitizeHeaderGradient(headerGradient);

  let sanitizedSprites: SpriteCellPayload[] | undefined;
  if (spriteCells !== undefined) {
    const spriteResult = sanitizeSpriteCells(spriteCells);
    if ("error" in spriteResult) {
      return { ok: false, status: 0, message: spriteResult.error };
    }
    sanitizedSprites = spriteResult.cells;
  }

  const publishedAt = new Date().toISOString();
  const endpoint = `https://api.github.com/repos/${encodeURIComponent(
    cleanOwner,
  )}/${encodeURIComponent(cleanRepo)}/dispatches`;

  const payload = {
    event_type: cleanEventType,
    client_payload: {
      publish_mode: "cells",
      create_pr: createPr,
      base_branch: cleanBranch,
      particles_config: sanitizedConfig,
      header_gradient: sanitizedGradient,
      label: cleanLabel,
      published_at: publishedAt,
      ...(notes.trim() ? { notes: notes.trim().slice(0, 200) } : {}),
      ...(sanitizedSprites ? { sprites_cells: sanitizedSprites } : {}),
    },
  };

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: githubHeaders(cleanToken),
      body: JSON.stringify(payload),
      signal,
    });

    if (response.status === 204 || response.ok) {
      return {
        ok: true,
        status: response.status,
        message: `Dispatched "${cleanLabel}" to ${cleanOwner}/${cleanRepo}.`,
        publishedAt,
        endpoint,
        method: "dispatch",
      };
    }

    const bodyMessage = await readGitHubError(response);
    return {
      ok: false,
      status: response.status,
      message: mapGitHubErrorStatus(response.status, bodyMessage),
      endpoint,
      method: "dispatch",
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      message:
        error instanceof Error
          ? `Network error: ${error.message}`
          : "Network error while contacting GitHub API.",
      endpoint,
      method: "dispatch",
    };
  }
}
