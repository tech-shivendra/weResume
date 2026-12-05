import { env } from "../../config/env.js";
import { normalizeProviderJob } from "../services/jobNormalizer.js";
import type { NormalizedJobListing, ProviderFetchResult } from "../types.js";

interface GreenhouseRawJob {
  id?: number | string;
  title?: string;
  absolute_url?: string;
  updated_at?: string;
  first_published?: string;
  content?: string;
  location?: { name?: string };
  departments?: Array<{ name?: string }>;
  company_name?: string;
}

interface GreenhouseBoardResponse {
  jobs?: GreenhouseRawJob[];
}

export interface GreenhouseFetchOptions {
  boards?: string[];
  perBoardLimit?: number;
  fetchFn?: typeof fetch;
}

const ENGINEERING_TITLE_RE =
  /\b(engineer|developer|software|frontend|backend|full[- ]stack|mobile|android|ios|data|ml|ai|devops|sre|security|cloud|platform|intern|qa|test)\b/i;

function formatBoardCompanyName(token: string): string {
  return token
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export async function fetchGreenhouseJobs(options: GreenhouseFetchOptions = {}): Promise<ProviderFetchResult> {
  const fetchedAt = new Date().toISOString();
  const boards = (options.boards ?? env.greenhouseBoards).map((b) => b.trim()).filter(Boolean);

  if (boards.length === 0) {
    return {
      provider: "greenhouse",
      configured: false,
      ok: false,
      jobs: [],
      fetchedCount: 0,
      error: "GREENHOUSE_BOARDS is empty.",
      fetchedAt,
    };
  }

  const perBoardLimit = Math.max(1, options.perBoardLimit ?? 15);
  const fetchImpl = options.fetchFn ?? fetch;

  const boardResults = await Promise.allSettled(
    boards.map(async (boardToken) => {
      const endpoint = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs?content=true`;
      const res = await fetchImpl(endpoint, {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": "weResume-JobAggregator/2.0" },
        signal: AbortSignal.timeout(18_000),
      });
      if (!res.ok) {
        throw new Error(`Greenhouse board ${boardToken} returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as GreenhouseBoardResponse;
      const rawJobs = Array.isArray(data.jobs) ? data.jobs : [];
      const filtered = rawJobs.filter((item) => item.title && ENGINEERING_TITLE_RE.test(item.title));
      const picked = (filtered.length > 0 ? filtered : rawJobs).slice(0, perBoardLimit);

      const companyFallback = formatBoardCompanyName(boardToken);
      const boardJobs: NormalizedJobListing[] = [];

      for (const item of picked) {
        if (!item.id || !item.title || !item.absolute_url) continue;
        const normalized = normalizeProviderJob(
          {
            externalId: `gh-${boardToken}-${String(item.id)}`,
            title: item.title,
            company: item.company_name || companyFallback,
            location: item.location?.name || "See listing",
            rawDescription: item.content || item.title,
            explicitTags: (item.departments ?? []).map((d) => d.name || "").filter(Boolean),
            postedAt: item.first_published || item.updated_at || fetchedAt,
            source: "greenhouse",
            sourceUrl: item.absolute_url,
            applyUrl: item.absolute_url,
            isVerified: true,
          },
          fetchedAt,
        );
        if (normalized) boardJobs.push(normalized);
      }
      return boardJobs;
    }),
  );

  const jobs: NormalizedJobListing[] = [];
  const errors: string[] = [];
  let succeededBoards = 0;

  for (const result of boardResults) {
    if (result.status === "fulfilled") {
      succeededBoards += 1;
      jobs.push(...result.value);
    } else {
      errors.push(result.reason instanceof Error ? result.reason.message : "Greenhouse board fetch error");
    }
  }

  return {
    provider: "greenhouse",
    configured: true,
    ok: succeededBoards > 0,
    jobs,
    fetchedCount: jobs.length,
    error: errors.length > 0 ? errors.slice(0, 3).join("; ") : null,
    fetchedAt,
  };
}
