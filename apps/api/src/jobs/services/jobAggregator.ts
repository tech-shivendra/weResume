import { env } from "../../config/env.js";
import { getStore } from "../../db/index.js";
import { logger } from "../../lib/logger.js";
import { fetchAdzunaJobs } from "../providers/adzuna.js";
import { fetchGreenhouseJobs } from "../providers/greenhouse.js";
import { fetchLeverJobs } from "../providers/lever.js";
import { fetchRemotiveJobs } from "../providers/remotive.js";
import type { JobAggregatorRunSummary, ProviderFetchResult } from "../types.js";
import { deduplicateNormalizedJobs } from "./jobDeduplicator.js";
import { filterActiveNormalizedJobs } from "./jobExpiration.js";

let startupTimer: NodeJS.Timeout | null = null;
let syncTimer: NodeJS.Timeout | null = null;
let inFlightAggregation: Promise<JobAggregatorRunSummary> | null = null;
let lastSummary: JobAggregatorRunSummary | null = null;

export function getLastJobAggregationSummary(): JobAggregatorRunSummary | null {
  return lastSummary;
}

export async function runJobAggregation(options: {
  query?: string;
  forceRefresh?: boolean;
  fetchFn?: typeof fetch;
} = {}): Promise<JobAggregatorRunSummary> {
  if (inFlightAggregation) {
    return inFlightAggregation;
  }

  inFlightAggregation = (async () => {
    const startedAt = new Date().toISOString();
    const providerPromises = [
      fetchAdzunaJobs({ query: options.query, fetchFn: options.fetchFn }),
      fetchGreenhouseJobs({ fetchFn: options.fetchFn }),
      fetchLeverJobs({ fetchFn: options.fetchFn }),
      fetchRemotiveJobs({ search: options.query, forceRefresh: options.forceRefresh, fetchFn: options.fetchFn }),
    ];

    const settled = await Promise.allSettled(providerPromises);
    const providers: ProviderFetchResult[] = settled.map((entry, index) => {
      if (entry.status === "fulfilled") return entry.value;
      const names = ["adzuna", "greenhouse", "lever", "remotive"] as const;
      return {
        provider: names[index] ?? "adzuna",
        configured: true,
        ok: false,
        jobs: [],
        fetchedCount: 0,
        error: entry.reason instanceof Error ? entry.reason.message : "Provider error",
        fetchedAt: new Date().toISOString(),
      };
    });

    const combined = providers.flatMap((p) => p.jobs);
    const active = filterActiveNormalizedJobs(combined);
    const unique = deduplicateNormalizedJobs(active);

    const store = getStore();
    const persistedCount =
      unique.length > 0
        ? await store.upsertAggregatedJobs(unique.map((job) => ({ ...job, sourceType: "authorized_api" as const })))
        : 0;
    const purgedExpiredCount = await store.purgeExpiredJobs();

    const summary: JobAggregatorRunSummary = {
      startedAt,
      completedAt: new Date().toISOString(),
      persistedCount,
      purgedExpiredCount,
      totalUniqueJobs: unique.length,
      providers: providers.map((p) => ({
        ...p,
        // Keep summary lightweight while retaining exact count & status.
        jobs: p.jobs,
      })),
    };
    lastSummary = summary;

    logger.info("Real job aggregation cycle completed", {
      persistedCount,
      purgedExpiredCount,
      totalUniqueJobs: unique.length,
      providers: providers.map((p) => ({
        provider: p.provider,
        configured: p.configured,
        ok: p.ok,
        fetchedCount: p.fetchedCount,
        error: p.error,
      })),
    });

    return summary;
  })();

  try {
    return await inFlightAggregation;
  } finally {
    inFlightAggregation = null;
  }
}

export async function ensureLiveJobsPopulated(options: { forceIfEmpty?: boolean } = {}): Promise<void> {
  // Never fire unmocked external HTTP calls during automated Vitest suites unless forced.
  if (process.env.VITEST && !options.forceIfEmpty) {
    return;
  }

  const lastRunMs = lastSummary ? Date.parse(lastSummary.completedAt) : 0;
  if (Date.now() - lastRunMs < 10 * 60 * 1000) {
    return;
  }

  await runJobAggregation({ forceRefresh: false });
}

export function isJobSyncSchedulerActive(): boolean {
  return Boolean(startupTimer || syncTimer);
}

export function startJobSyncScheduler(): void {
  if (!env.enableBackgroundPollers) {
    logger.info("Background job sync scheduler disabled for request-driven runtime");
    return;
  }
  if (syncTimer || startupTimer) return;
  const intervalMs = Math.max(15, env.jobSyncIntervalMinutes) * 60 * 1000;

  // Trigger initial background hydration shortly after startup without blocking boot.
  startupTimer = setTimeout(() => {
    startupTimer = null;
    void runJobAggregation().catch((err) => {
      logger.warn("Initial background job sync failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, 2000);

  syncTimer = setInterval(() => {
    void runJobAggregation().catch((err) => {
      logger.warn("Scheduled job sync failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, intervalMs);
}

export function stopJobSyncScheduler(): void {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}
