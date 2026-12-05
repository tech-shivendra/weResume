import { normalizeProviderJob } from "../services/jobNormalizer.js";
import type { NormalizedJobListing, ProviderFetchResult } from "../types.js";

interface RemotiveRawJob {
  id?: number | string;
  url?: string;
  title?: string;
  company_name?: string;
  category?: string;
  tags?: string[];
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
}

interface RemotiveApiResponse {
  jobs?: RemotiveRawJob[];
}

export interface RemotiveFetchOptions {
  category?: string;
  search?: string;
  limit?: number;
  forceRefresh?: boolean;
  fetchFn?: typeof fetch;
}

let cachedResult: ProviderFetchResult | null = null;
const REMOTIVE_MIN_CACHE_MS = 15 * 60 * 1000;

export function parseSalaryRangeFromString(raw?: string | null): {
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
} {
  if (!raw) return { salaryMin: null, salaryMax: null, currency: null };
  const currency = raw.includes("€")
    ? "EUR"
    : raw.includes("£")
      ? "GBP"
      : raw.includes("₹")
        ? "INR"
        : raw.includes("$")
          ? "USD"
          : null;

  const numbers = [...raw.matchAll(/(\d[\d,]*)(k)?/gi)]
    .map((m) => {
      if (!m[1]) return null;
      const base = Number(m[1].replace(/,/g, ""));
      if (!Number.isFinite(base)) return null;
      return m[2] ? base * 1000 : base;
    })
    .filter((n): n is number => n !== null && n >= 5000);

  const first = numbers[0];
  const second = numbers[1];
  if (first === undefined) return { salaryMin: null, salaryMax: null, currency };
  if (second === undefined) return { salaryMin: first, salaryMax: first, currency };
  return {
    salaryMin: Math.min(first, second),
    salaryMax: Math.max(first, second),
    currency,
  };
}

export async function fetchRemotiveJobs(options: RemotiveFetchOptions = {}): Promise<ProviderFetchResult> {
  const fetchedAt = new Date().toISOString();

  // Respect Remotive public feed rate guidelines unless bypassed for explicit search/tests.
  if (
    !options.forceRefresh &&
    !options.search &&
    !options.fetchFn &&
    cachedResult &&
    Date.now() - Date.parse(cachedResult.fetchedAt) < REMOTIVE_MIN_CACHE_MS
  ) {
    return cachedResult;
  }

  const url = new URL("https://remotive.com/api/remote-jobs");
  url.searchParams.set("category", options.category || "software-dev");
  url.searchParams.set("limit", String(Math.min(100, Math.max(10, options.limit ?? 50))));
  if (options.search?.trim()) {
    url.searchParams.set("search", options.search.trim());
  }

  const fetchImpl = options.fetchFn ?? fetch;
  try {
    const res = await fetchImpl(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": "weResume-JobAggregator/2.0" },
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      return {
        provider: "remotive",
        configured: true,
        ok: false,
        jobs: [],
        fetchedCount: 0,
        error: `Remotive API returned HTTP ${res.status}`,
        fetchedAt,
      };
    }

    const data = (await res.json()) as RemotiveApiResponse;
    const rawJobs = Array.isArray(data.jobs) ? data.jobs : [];
    const jobs: NormalizedJobListing[] = [];

    for (const item of rawJobs) {
      if (!item.id || !item.title || !item.url) continue;
      const salary = parseSalaryRangeFromString(item.salary);
      const normalized = normalizeProviderJob(
        {
          externalId: `remotive-${String(item.id)}`,
          title: item.title,
          company: item.company_name || "Remote Company via Remotive",
          location: item.candidate_required_location || "Remote",
          rawRemoteHint: "remote",
          rawEmploymentType: item.job_type ?? "full_time",
          rawDescription: item.description || item.title,
          explicitTags: Array.isArray(item.tags) ? item.tags : [],
          salaryMin: salary.salaryMin,
          salaryMax: salary.salaryMax,
          currency: salary.currency,
          postedAt: item.publication_date ?? fetchedAt,
          source: "remotive",
          sourceUrl: item.url,
          applyUrl: item.url,
          isVerified: true,
        },
        fetchedAt,
      );
      if (normalized) jobs.push(normalized);
    }

    const result: ProviderFetchResult = {
      provider: "remotive",
      configured: true,
      ok: true,
      jobs,
      fetchedCount: jobs.length,
      error: null,
      fetchedAt,
    };

    if (!options.search && !options.fetchFn) {
      cachedResult = result;
    }

    return result;
  } catch (err) {
    return {
      provider: "remotive",
      configured: true,
      ok: false,
      jobs: [],
      fetchedCount: 0,
      error: err instanceof Error ? err.message : "Remotive fetch failed",
      fetchedAt,
    };
  }
}

export function resetRemotiveCacheForTests(): void {
  cachedResult = null;
}
