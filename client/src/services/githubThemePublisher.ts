import {
  DEFAULT_SEASONAL_THEME,
  parseSeasonalTheme,
} from "@constants/seasonalThemeSchema";
import type { SeasonalThemeConfig } from "@constants/seasonalThemeSchema";

export const DEFAULT_DISPATCH_EVENT_TYPE = "deploy_seasonal_theme";

export interface GitHubPublishParams {
  owner: string;
  repo: string;
  /** Ephemeral GitHub PAT (`repo` or fine-grained `contents`/`actions:write`). */
  token: string;
  /** Repository dispatch `event_type` (defaults to `deploy_seasonal_theme`). */
  eventType?: string;
  /** Optional release note included inside `client_payload`. */
  notes?: string;
  /** Draft seasonal theme config to validate & dispatch. */
  theme: SeasonalThemeConfig;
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

function mapGitHubErrorStatus(status: number, bodyMessage: string): string {
  if (status === 401) {
    return "Unauthorized (401): Check that your GitHub token is valid and not expired.";
  }
  if (status === 403) {
    return "Forbidden (403): Token lacks permission to trigger repository_dispatch events.";
  }
  if (status === 404) {
    return "Not found (404): Verify repository owner/name and that the token has access.";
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

export async function publishThemeToGitHub({
  owner,
  repo,
  token,
  eventType = DEFAULT_DISPATCH_EVENT_TYPE,
  notes = "",
  theme,
  signal,
}: GitHubPublishParams): Promise<GitHubPublishResult> {
  const cleanOwner = owner.trim();
  const cleanRepo = repo.trim();
  const cleanToken = token.trim();
  const cleanEventType = (eventType || DEFAULT_DISPATCH_EVENT_TYPE).trim();

  if (!cleanOwner || !SLUG_REGEX.test(cleanOwner)) {
    return {
      ok: false,
      status: 0,
      message: "Enter a valid GitHub repository owner.",
    };
  }
  if (!cleanRepo || !SLUG_REGEX.test(cleanRepo)) {
    return {
      ok: false,
      status: 0,
      message: "Enter a valid GitHub repository name.",
    };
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

  const parsed = parseSeasonalTheme(theme, DEFAULT_SEASONAL_THEME);
  if (parsed.usedFallback) {
    return {
      ok: false,
      status: 0,
      message:
        parsed.warnings[0] ?? "Theme configuration failed schema validation.",
    };
  }

  const publishedAt = new Date().toISOString();
  const endpoint = `https://api.github.com/repos/${encodeURIComponent(
    cleanOwner,
  )}/${encodeURIComponent(cleanRepo)}/dispatches`;

  const payload = {
    event_type: cleanEventType,
    client_payload: {
      theme_config: parsed.config,
      theme_name: parsed.config.themeName,
      version: parsed.config.version,
      published_at: publishedAt,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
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
        message: `Dispatched "${parsed.config.themeName}" v${parsed.config.version} to ${cleanOwner}/${cleanRepo}.`,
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
