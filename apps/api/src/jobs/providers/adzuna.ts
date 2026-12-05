import { env } from "../../config/env.js";
import { normalizeProviderJob } from "../services/jobNormalizer.js";
import type { NormalizedJobListing, ProviderFetchResult } from "../types.js";

interface AdzunaRawResult {
  id?: string | number;
  title?: string;
  description?: string;
  created?: string;
  redirect_url?: string;
  salary_min?: number;
  salary_max?: number;
  contract_type?: string;
  contract_time?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  category?: { label?: string; tag?: string };
}

interface AdzunaApiResponse {
  results?: AdzunaRawResult[];
}

const ADZUNA_CURRENCY_BY_COUNTRY: Record<string, string> = {
  in: "INR",
  us: "USD",
  gb: "GBP",
  ca: "CAD",
  au: "AUD",
  de: "EUR",
  fr: "EUR",
  nl: "EUR",
  sg: "SGD",
};

export interface AdzunaFetchOptions {
  query?: string;
  country?: string;
  resultsPerPage?: number;
  fetchFn?: typeof fetch;
}

export async function fetchAdzunaJobs(options: AdzunaFetchOptions = {}): Promise<ProviderFetchResult> {
  const fetchedAt = new Date().toISOString();
  const appId = env.adzunaAppId;
  const appKey = env.adzunaAppKey;

  if (!appId || !appKey) {
    return {
      provider: "adzuna",
      configured: false,
      ok: false,
      jobs: [],
      fetchedCount: 0,
      error: "ADZUNA_APP_ID and ADZUNA_APP_KEY are not configured.",
      fetchedAt,
    };
  }

  const country = (options.country || env.adzunaCountry || "in").toLowerCase();
  const currency = ADZUNA_CURRENCY_BY_COUNTRY[country] ?? "USD";
  const what = options.query?.trim() || "software developer engineer";
  const resultsPerPage = Math.min(50, Math.max(5, options.resultsPerPage ?? 25));

  const url = new URL(`https://api.adzuna.com/v1/api/jobs/${encodeURIComponent(country)}/search/1`);
  url.searchParams.set("app_id", appId);
  url.searchParams.set("app_key", appKey);
  url.searchParams.set("results_per_page", String(resultsPerPage));
  url.searchParams.set("what", what);
  url.searchParams.set("content-type", "application/json");

  const fetchImpl = options.fetchFn ?? fetch;
  try {
    const res = await fetchImpl(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": "weResume-JobAggregator/2.0" },
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      return {
        provider: "adzuna",
        configured: true,
        ok: false,
        jobs: [],
        fetchedCount: 0,
        error: `Adzuna API returned HTTP ${res.status}`,
        fetchedAt,
      };
    }

    const payload = (await res.json()) as AdzunaApiResponse;
    const rawItems = Array.isArray(payload.results) ? payload.results : [];
    const jobs: NormalizedJobListing[] = [];

    for (const item of rawItems) {
      if (!item.id || !item.title || !item.redirect_url) continue;
      const normalized = normalizeProviderJob(
        {
          externalId: `adzuna-${country}-${String(item.id)}`,
          title: item.title,
          company: item.company?.display_name || "Employer via Adzuna",
          location: item.location?.display_name || item.location?.area?.join(", ") || country.toUpperCase(),
          rawEmploymentType: [item.contract_time, item.contract_type].filter(Boolean).join(" "),
          rawDescription: item.description || item.title,
          explicitTags: item.category?.label ? [item.category.label] : [],
          salaryMin: typeof item.salary_min === "number" ? item.salary_min : null,
          salaryMax: typeof item.salary_max === "number" ? item.salary_max : null,
          currency,
          postedAt: item.created ?? fetchedAt,
          source: "adzuna",
          sourceUrl: item.redirect_url,
          applyUrl: item.redirect_url,
          isVerified: true,
        },
        fetchedAt,
      );
      if (normalized) jobs.push(normalized);
    }

    return {
      provider: "adzuna",
      configured: true,
      ok: true,
      jobs,
      fetchedCount: jobs.length,
      error: null,
      fetchedAt,
    };
  } catch (err) {
    return {
      provider: "adzuna",
      configured: true,
      ok: false,
      jobs: [],
      fetchedCount: 0,
      error: err instanceof Error ? err.message : "Adzuna fetch failed",
      fetchedAt,
    };
  }
}
