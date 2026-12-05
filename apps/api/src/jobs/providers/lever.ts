import { env } from "../../config/env.js";
import { normalizeProviderJob } from "../services/jobNormalizer.js";
import type { NormalizedJobListing, ProviderFetchResult } from "../types.js";

interface LeverRawPosting {
  id?: string;
  text?: string;
  hostedUrl?: string;
  applyUrl?: string;
  createdAt?: number;
  workplaceType?: string;
  descriptionPlain?: string;
  description?: string;
  additionalPlain?: string;
  lists?: Array<{ text?: string; content?: string }>;
  categories?: {
    commitment?: string;
    department?: string;
    location?: string;
    team?: string;
    allLocations?: string[];
  };
}

export interface LeverFetchOptions {
  companies?: string[];
  perCompanyLimit?: number;
  fetchFn?: typeof fetch;
}

const TECH_ROLE_RE =
  /\b(engineer|developer|software|frontend|backend|full[- ]stack|mobile|android|ios|data|ml|ai|devops|sre|security|cloud|platform|intern|architect)\b/i;

function formatCompanyName(slug: string): string {
  return slug
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export async function fetchLeverJobs(options: LeverFetchOptions = {}): Promise<ProviderFetchResult> {
  const fetchedAt = new Date().toISOString();
  const companies = (options.companies ?? env.leverCompanies).map((c) => c.trim()).filter(Boolean);

  if (companies.length === 0) {
    return {
      provider: "lever",
      configured: false,
      ok: false,
      jobs: [],
      fetchedCount: 0,
      error: "LEVER_COMPANIES is empty.",
      fetchedAt,
    };
  }

  const perCompanyLimit = Math.max(1, options.perCompanyLimit ?? 15);
  const fetchImpl = options.fetchFn ?? fetch;

  const companyResults = await Promise.allSettled(
    companies.map(async (companySlug) => {
      const endpoint = `https://api.lever.co/v0/postings/${encodeURIComponent(companySlug)}?mode=json`;
      const res = await fetchImpl(endpoint, {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": "weResume-JobAggregator/2.0" },
        signal: AbortSignal.timeout(18_000),
      });
      if (!res.ok) {
        throw new Error(`Lever company ${companySlug} returned HTTP ${res.status}`);
      }
      const rawItems = (await res.json()) as LeverRawPosting[];
      if (!Array.isArray(rawItems)) return [];

      const filtered = rawItems.filter((item) => item.text && TECH_ROLE_RE.test(item.text));
      const picked = (filtered.length > 0 ? filtered : rawItems).slice(0, perCompanyLimit);

      const companyName = formatCompanyName(companySlug);
      const jobs: NormalizedJobListing[] = [];

      for (const item of picked) {
        if (!item.id || !item.text) continue;
        const listSections = (item.lists ?? [])
          .map((l) => `${l.text ?? ""}\n${l.content ?? ""}`)
          .join("\n");
        const fullDesc = [item.descriptionPlain || item.description || "", listSections, item.additionalPlain || ""]
          .filter(Boolean)
          .join("\n\n");

        const location =
          item.categories?.location ||
          item.categories?.allLocations?.join(", ") ||
          "See listing";

        const normalized = normalizeProviderJob(
          {
            externalId: `lever-${companySlug}-${item.id}`,
            title: item.text,
            company: companyName,
            location,
            rawRemoteHint: item.workplaceType ?? null,
            rawEmploymentType: item.categories?.commitment ?? null,
            rawDescription: fullDesc || item.text,
            explicitTags: [item.categories?.team || "", item.categories?.department || ""].filter(Boolean),
            postedAt: item.createdAt ?? fetchedAt,
            source: "lever",
            sourceUrl: item.hostedUrl || item.applyUrl || null,
            applyUrl: item.applyUrl || item.hostedUrl || null,
            isVerified: true,
          },
          fetchedAt,
        );
        if (normalized) jobs.push(normalized);
      }
      return jobs;
    }),
  );

  const jobs: NormalizedJobListing[] = [];
  const errors: string[] = [];
  let succeeded = 0;

  for (const result of companyResults) {
    if (result.status === "fulfilled") {
      succeeded += 1;
      jobs.push(...result.value);
    } else {
      errors.push(result.reason instanceof Error ? result.reason.message : "Lever fetch failed");
    }
  }

  return {
    provider: "lever",
    configured: true,
    ok: succeeded > 0,
    jobs,
    fetchedCount: jobs.length,
    error: errors.length > 0 ? errors.slice(0, 3).join("; ") : null,
    fetchedAt,
  };
}
