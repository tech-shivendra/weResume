export const REMOTE_COLD_START_TIMEOUT_MS = 75_000;

export function normalizeApiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (trimmed.endsWith("/api/v1")) return trimmed;
  return `${trimmed}/api/v1`;
}

export function isLocalhostOrPrivateUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/i.test(
    url.trim(),
  );
}

export function isSafeApiUrlForRuntime(url: string, isDevRuntime: boolean): boolean {
  const normalized = normalizeApiBaseUrl(url);
  if (!normalized) return false;
  if (isDevRuntime) {
    return /^https?:\/\/.+/i.test(normalized);
  }
  return normalized.startsWith("https://") && !isLocalhostOrPrivateUrl(normalized);
}

export function resolveApiTimeoutMs(url: string, localTimeoutMs: number, overrideTimeoutMs?: number): number {
  if (overrideTimeoutMs !== undefined) return overrideTimeoutMs;
  return isLocalhostOrPrivateUrl(url) ? localTimeoutMs : REMOTE_COLD_START_TIMEOUT_MS;
}
