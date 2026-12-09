import { AppError } from "../middleware/validate.js";

/**
 * Error thrown when GitHub returns primary (403 x-ratelimit-remaining=0)
 * or secondary/explicit (403/429) rate-limit responses.
 */
export class GitHubRateLimitError extends AppError {
  readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(429, message, "GITHUB_RATE_LIMITED");
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function parseRetryAfterSeconds(headerValue: string | null, resetEpochSec: string | null): number {
  if (headerValue) {
    const trimmed = headerValue.trim();
    if (/^\d+$/.test(trimmed)) {
      return Math.max(1, Number.parseInt(trimmed, 10));
    }
    const parsedDate = Date.parse(trimmed);
    if (!Number.isNaN(parsedDate)) {
      return Math.max(1, Math.ceil((parsedDate - Date.now()) / 1000));
    }
  }

  if (resetEpochSec && /^\d+$/.test(resetEpochSec.trim())) {
    const resetSec = Number.parseInt(resetEpochSec.trim(), 10);
    const delta = resetSec - Math.floor(Date.now() / 1000);
    if (delta > 0) return delta;
  }

  return 60;
}

async function readGitHubErrorMessage(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return "";
    try {
      const parsed = JSON.parse(text) as { message?: unknown };
      if (typeof parsed.message === "string" && parsed.message.trim()) {
        return parsed.message.trim();
      }
    } catch {
      // Non-JSON body
    }
    return text.slice(0, 240);
  } catch {
    return "";
  }
}

function isGitHubRateLimitBody(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("rate limit") ||
    lower.includes("secondary rate limit") ||
    lower.includes("abuse detection") ||
    lower.includes("temporarily blocked")
  );
}

/**
 * Shared read-only GitHub REST client enforcing accurate classification between:
 * - 401 authentication failure (PROVIDER_AUTH_EXPIRED)
 * - 403 insufficient permissions (PROVIDER_PERMISSION_DENIED)
 * - 403 primary/secondary rate limit and 429 rate limit (GITHUB_RATE_LIMITED)
 */
export async function githubRestGet<T>(
  url: string,
  accessToken?: string,
): Promise<{ data: T; etag?: string }> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "weResume-Career-Intelligence",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const res = await fetch(url, { headers });

  if (res.status === 401) {
    throw new AppError(
      401,
      "GitHub authentication expired or revoked. Please reconnect GitHub.",
      "PROVIDER_AUTH_EXPIRED",
    );
  }

  if (res.status === 429) {
    const retryAfterHeader = res.headers.get("retry-after");
    const resetHeader = res.headers.get("x-ratelimit-reset");
    const retryAfterSeconds = parseRetryAfterSeconds(retryAfterHeader, resetHeader);
    const resetAt =
      resetHeader && /^\d+$/.test(resetHeader.trim())
        ? ` Resets at ${new Date(Number.parseInt(resetHeader.trim(), 10) * 1000).toISOString()}.`
        : ` Retry after ${retryAfterSeconds}s.`;
    throw new GitHubRateLimitError(`GitHub API rate limit reached.${resetAt}`, retryAfterSeconds);
  }

  if (res.status === 403) {
    const remaining = res.headers.get("x-ratelimit-remaining");
    const retryAfterHeader = res.headers.get("retry-after");
    const resetHeader = res.headers.get("x-ratelimit-reset");
    const bodyMessage = await readGitHubErrorMessage(res);

    const isPrimaryRateLimit = remaining === "0";
    const isSecondaryRateLimit = Boolean(retryAfterHeader) || isGitHubRateLimitBody(bodyMessage);

    if (isPrimaryRateLimit || isSecondaryRateLimit) {
      const retryAfterSeconds = parseRetryAfterSeconds(retryAfterHeader, resetHeader);
      const resetAt =
        resetHeader && /^\d+$/.test(resetHeader.trim())
          ? ` Resets at ${new Date(Number.parseInt(resetHeader.trim(), 10) * 1000).toISOString()}.`
          : ` Retry after ${retryAfterSeconds}s.`;
      throw new GitHubRateLimitError(
        isPrimaryRateLimit
          ? `GitHub API rate limit reached.${resetAt}`
          : `GitHub API secondary rate limit reached.${resetAt}`,
        retryAfterSeconds,
      );
    }

    throw new AppError(
      403,
      bodyMessage
        ? `GitHub permission denied: ${bodyMessage}`
        : "GitHub permission denied for this resource. Check repository access or OAuth scopes.",
      "PROVIDER_PERMISSION_DENIED",
    );
  }

  if (res.status === 404) {
    throw new AppError(
      404,
      "GitHub account or repository was not found or is inaccessible with current permissions.",
      "PROVIDER_NOT_FOUND",
    );
  }

  if (!res.ok) {
    throw new AppError(502, `GitHub API returned status ${res.status}.`, "PROVIDER_ERROR");
  }

  return {
    data: (await res.json()) as T,
    etag: res.headers.get("etag") ?? undefined,
  };
}
