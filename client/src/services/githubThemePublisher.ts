import {
  SEASONAL_PARTICLES,
  type RGBTuple,
  type SeasonalParticleConfig,
} from "@constants/seasonalParticles";

export const DEFAULT_DISPATCH_EVENT_TYPE = "deploy_seasonal_particles";

export const PARTICLE_LIMITS = {
  count: { min: 0, max: 250, step: 1 },
  speed: { min: 0, max: 3, step: 0.05 },
  swayFrequency: { min: 0, max: 3, step: 0.02 },
  haloBlur: { min: 0, max: 16, step: 0.1 },
  crystalBlur: { min: 0, max: 8, step: 0.05 },
  baseScale: { min: 0.05, max: 0.8, step: 0.01 },
  scaleRange: { min: 0, max: 0.8, step: 0.01 },
  baseSpeedPx: { min: -120, max: 160, step: 2 },
  driftXPx: { min: -80, max: 80, step: 1 },
  baseAlpha: { min: 0, max: 1, step: 0.02 },
  alphaRange: { min: 0, max: 1, step: 0.02 },
  accentMix: { min: 0, max: 1, step: 0.02 },
  rotateFactor: { min: 0, max: 3, step: 0.05 },
} as const;

export const HEADER_GRADIENT_LIMITS = {
  minStops: 2,
  maxStops: 8,
} as const;

export const SPRITE_LIMITS = {
  maxCells: 12,
  maxNameLength: 40,
  maxCodeLength: 8000,
  maxTotalCodeLength: 32000,
} as const;

export interface SpriteCellPayload {
  name: string;
  code: string;
}

export interface GitHubPublishParams {
  owner: string;
  repo: string;
  /** Ephemeral GitHub PAT (`repo` or fine-grained `contents`/`actions:write`). Never stored. */
  token: string;
  eventType?: string;
  label?: string;
  notes?: string;
  config: SeasonalParticleConfig;
  headerGradient: readonly string[];
  /** Optional enabled sprite cells to also update `client/src/constants/particleSprites.tsx`. */
  spriteCells?: readonly SpriteCellPayload[];
  signal?: AbortSignal;
}

export interface GitHubPublishResult {
  ok: boolean;
  status: number;
  message: string;
  publishedAt?: string;
  endpoint?: string;
}

const SLUG_REGEX = /^[a-zA-Z0-9._-]+$/;
const EVENT_TYPE_REGEX = /^[a-zA-Z0-9._:-]{1,100}$/;
const HEX6_REGEX = /^#[0-9a-fA-F]{6}$/;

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

export function sanitizeParticleConfig(
  input: Partial<SeasonalParticleConfig>,
): SeasonalParticleConfig {
  return {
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
    sanitized.push({ name: cleanName, code: cleanCode });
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

  return `export type RGBTuple = readonly [number, number, number];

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
}

/**
 * Constants for the active seasonal particle effect.
 * Edit values here or publish updates via Admin -> Theme Studio.
 */
export const SEASONAL_PARTICLES = {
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
  rotateFactor: ${c.rotateFactor},
} as const;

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
    return "Forbidden (403): Token lacks permission to trigger repository_dispatch events.";
  }
  if (status === 404) {
    return "Not found (404): Verify repository owner/name and token access.";
  }
  if (status === 422) {
    return bodyMessage
      ? `Validation error (422): ${bodyMessage}`
      : "Validation error (422): GitHub rejected the dispatch payload.";
  }
  return bodyMessage
    ? `GitHub API error (${status}): ${bodyMessage}`
    : `GitHub API error (${status}).`;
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
  signal,
}: GitHubPublishParams): Promise<GitHubPublishResult> {
  const cleanOwner = owner.trim();
  const cleanRepo = repo.trim();
  const cleanToken = token.trim();
  const cleanEventType = (eventType || DEFAULT_DISPATCH_EVENT_TYPE).trim();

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

  const cleanLabel = label.trim().slice(0, 60) || "Seasonal Particles";
  const publishedAt = new Date().toISOString();
  const endpoint = `https://api.github.com/repos/${encodeURIComponent(
    cleanOwner,
  )}/${encodeURIComponent(cleanRepo)}/dispatches`;

  const payload = {
    event_type: cleanEventType,
    client_payload: {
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
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${cleanToken}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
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
      };
    }

    let bodyMessage = "";
    try {
      const text = await response.text();
      if (text) {
        const json = JSON.parse(text) as { message?: unknown };
        if (typeof json.message === "string") {
          bodyMessage = json.message;
        }
      }
    } catch {
      // Ignore unparseable error response bodies.
    }

    return {
      ok: false,
      status: response.status,
      message: mapGitHubErrorStatus(response.status, bodyMessage),
      endpoint,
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
    };
  }
}
