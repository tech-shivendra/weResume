import { getStore } from "../db/index.js";
import type { JobListingFilterInput, JobListingRecord } from "../db/types.js";
import {
  ensureLiveJobsPopulated,
  getLastJobAggregationSummary,
  runJobAggregation,
} from "../jobs/services/jobAggregator.js";
import {
  filterActiveJobs,
  isEntryLevelJob,
  scoreAndExplainJob,
  sortScoredJobs,
} from "../jobs/services/jobSearch.js";
import type { JobAggregatorRunSummary } from "../jobs/types.js";
import { buildScoringInput } from "./profileService.js";

export interface JobSearchQuery extends JobListingFilterInput {
  entryLevelOnly?: boolean;
  savedOnly?: boolean;
  forceRefresh?: boolean;
}

function summarizeProviderAvailability(summary: JobAggregatorRunSummary | null) {
  if (!summary) return [];
  return summary.providers.map((p) => ({
    provider: p.provider,
    configured: p.configured,
    ok: p.ok,
    fetchedCount: p.fetchedCount,
    error: p.error,
    fetchedAt: p.fetchedAt,
  }));
}

export async function listMatchedJobs(userId: string, filters?: JobSearchQuery) {
  const store = getStore();
  let jobs = filterActiveJobs(await store.listJobs(userId, filters));

  if (filters?.forceRefresh) {
    await runJobAggregation({ query: filters.q, forceRefresh: true });
    jobs = filterActiveJobs(await store.listJobs(userId, filters));
  } else if (jobs.length === 0) {
    await ensureLiveJobsPopulated();
    jobs = filterActiveJobs(await store.listJobs(userId, filters));
  }

  const [scoringInput, projects, preferences, savedIdsList] = await Promise.all([
    buildScoringInput(userId),
    store.listProjects(userId),
    store.getPreferences(userId),
    store.listSavedJobIds(userId),
  ]);

  const savedIds = new Set(savedIdsList);

  let scored = jobs.map((job) =>
    scoreAndExplainJob(
      {
        scoringInput,
        projects,
        preferences,
        savedIds,
      },
      job,
    ),
  );

  if (filters?.entryLevelOnly) {
    scored = scored.filter((job) => isEntryLevelJob(job));
  }
  if (filters?.savedOnly) {
    scored = scored.filter((job) => job.isSaved);
  }

  const sorted = sortScoredJobs(scored);
  const lastSummary = getLastJobAggregationSummary();
  const activeProviders = summarizeProviderAvailability(lastSummary);
  const anyProviderFailed = activeProviders.some((p) => p.configured && !p.ok);

  return {
    jobs: sorted,
    meta: {
      total: sorted.length,
      sources: [...new Set(sorted.map((j) => j.source))],
      providers: activeProviders,
      lastSyncedAt: lastSummary?.completedAt ?? null,
      emptyReason:
        sorted.length === 0
          ? anyProviderFailed
            ? "One or more configured job providers could not be reached right now."
            : "No active job openings matched your current filters."
          : null,
    },
  };
}

export async function getMatchedJobById(userId: string, jobId: string) {
  const store = getStore();
  const job = await store.getJob(userId, jobId);
  if (!job || filterActiveJobs([job]).length === 0) return null;

  const [scoringInput, projects, preferences, savedIdsList] = await Promise.all([
    buildScoringInput(userId),
    store.listProjects(userId),
    store.getPreferences(userId),
    store.listSavedJobIds(userId),
  ]);

  return scoreAndExplainJob(
    {
      scoringInput,
      projects,
      preferences,
      savedIds: new Set(savedIdsList),
    },
    job,
  );
}

export async function validateJobAvailability(job: JobListingRecord): Promise<{
  available: boolean;
  statusCode: number | null;
  checkedAt: string;
  applyUrl: string | null;
  reason: string | null;
}> {
  const checkedAt = new Date().toISOString();
  const targetUrl = job.applyUrl || job.sourceUrl;
  if (!targetUrl) {
    return { available: false, statusCode: null, checkedAt, applyUrl: null, reason: "Missing application URL" };
  }
  if (filterActiveJobs([job]).length === 0) {
    return { available: false, statusCode: null, checkedAt, applyUrl: targetUrl, reason: "Listing has expired" };
  }

  try {
    const res = await fetch(targetUrl, {
      method: "HEAD",
      redirect: "follow",
      signal: AbortSignal.timeout(5000),
    });
    const ok = res.ok || res.status === 405; // Some ATS portals disallow HEAD and return 405 while alive.
    return {
      available: ok,
      statusCode: res.status,
      checkedAt,
      applyUrl: targetUrl,
      reason: ok ? null : `Employer URL returned HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      available: false,
      statusCode: null,
      checkedAt,
      applyUrl: targetUrl,
      reason: err instanceof Error ? err.message : "Unable to reach employer URL",
    };
  }
}
