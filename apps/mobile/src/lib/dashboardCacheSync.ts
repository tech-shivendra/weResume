import type { QueryClient } from "@tanstack/react-query";

/**
 * Authoritative query keys affected whenever GitHub account state,
 * repository discovery, or repository analysis/selection changes.
 */
export const GITHUB_SYNC_INVALIDATION_KEYS = [
  ["github-repositories"],
  ["dashboard"],
  ["integrations"],
  ["career-profile"],
  ["ai-context"],
  ["insights"],
  ["resumes"],
] as const;

const HOME_SECONDARY_STALE_KEYS = [
  ["github-repositories"],
  ["integrations"],
  ["career-profile"],
  ["ai-context"],
  ["insights"],
  ["resumes"],
] as const;

const GITHUB_SOURCE_RANK: Record<string, number> = {
  synced_repositories: 3,
  approved_projects: 2,
  cached_coding_stats: 1,
  none: 0,
};

export async function invalidateGitHubDashboardQueries(
  queryClient: Pick<QueryClient, "invalidateQueries">,
): Promise<void> {
  await Promise.all(
    GITHUB_SYNC_INVALIDATION_KEYS.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey: [...queryKey] }),
    ),
  );
}

/**
 * Triggers a single lightweight dashboard refresh when returning to Home
 * after another screen invalidated ["dashboard"].
 */
export function refreshDashboardIfInvalidated(
  queryClient: Pick<QueryClient, "getQueryState">,
  refetch: () => Promise<unknown> | unknown,
): boolean {
  const state = queryClient.getQueryState(["dashboard"]);
  if (state?.isInvalidated) {
    void refetch();
    return true;
  }
  return false;
}

/**
 * Guards cached dashboard metrics so an incomplete or degraded Supabase fallback
 * response never overwrites higher-authority primary API metrics already cached in memory.
 */
export function mergeDashboardWithFallbackGuard<T extends Record<string, any>>(
  previousDashboard: Record<string, any> | undefined | null,
  incomingDashboard: T,
): T {
  if (!previousDashboard || incomingDashboard?._dataSource !== "supabase_fallback") {
    return incomingDashboard;
  }

  const prevSnap = (previousDashboard.snapshot ?? {}) as Record<string, any>;
  const nextSnap = (incomingDashboard.snapshot ?? {}) as Record<string, any>;
  const mergedSnap: Record<string, any> = { ...nextSnap };
  let preservedEvidenceForReadiness = false;

  const prevRepoAvailable =
    prevSnap.githubRepositoriesAvailable !== false &&
    typeof prevSnap.githubRepositories === "number" &&
    Number.isFinite(prevSnap.githubRepositories);
  const nextRepoAvailable =
    nextSnap.githubRepositoriesAvailable !== false &&
    typeof nextSnap.githubRepositories === "number" &&
    Number.isFinite(nextSnap.githubRepositories);
  const prevRank = GITHUB_SOURCE_RANK[String(prevSnap.githubRepositoriesSource ?? "none")] ?? 0;
  const nextRank = GITHUB_SOURCE_RANK[String(nextSnap.githubRepositoriesSource ?? "none")] ?? 0;

  if (prevRepoAvailable && (!nextRepoAvailable || nextRank < prevRank)) {
    mergedSnap.githubRepositories = prevSnap.githubRepositories;
    mergedSnap.githubRepositoriesAvailable = prevSnap.githubRepositoriesAvailable ?? true;
    mergedSnap.githubRepositoriesSource = prevSnap.githubRepositoriesSource;
    mergedSnap.githubRepositoriesFreshness = prevSnap.githubRepositoriesFreshness;
    mergedSnap.githubRepositoriesSyncedAt = prevSnap.githubRepositoriesSyncedAt ?? null;
    mergedSnap.githubRepositoriesPersistedCount = prevSnap.githubRepositoriesPersistedCount ?? null;
    preservedEvidenceForReadiness = true;
  }

  const prevCodingAvailable =
    prevSnap.codingProblemsAvailable === true &&
    typeof prevSnap.codingProblemsSolved === "number" &&
    Number.isFinite(prevSnap.codingProblemsSolved);
  const nextCodingAvailable =
    nextSnap.codingProblemsAvailable === true &&
    typeof nextSnap.codingProblemsSolved === "number" &&
    Number.isFinite(nextSnap.codingProblemsSolved);

  if (prevCodingAvailable && !nextCodingAvailable) {
    mergedSnap.codingProblemsLabel = prevSnap.codingProblemsLabel;
    mergedSnap.codingProblemsSolved = prevSnap.codingProblemsSolved;
    mergedSnap.codingProblemsAvailable = true;
    mergedSnap.codingProblemsVerifiedPlatforms = prevSnap.codingProblemsVerifiedPlatforms;
    preservedEvidenceForReadiness = true;
  }

  if (
    typeof prevSnap.projectsCount === "number" &&
    prevSnap.projectsCount > 0 &&
    (nextSnap.projectsCount ?? 0) === 0
  ) {
    mergedSnap.projectsCount = prevSnap.projectsCount;
    preservedEvidenceForReadiness = true;
  }

  return {
    ...incomingDashboard,
    snapshot: mergedSnap,
    ...(preservedEvidenceForReadiness && previousDashboard.readiness
      ? { readiness: previousDashboard.readiness }
      : {}),
  };
}

/**
 * Refreshes Home Dashboard on pull-to-refresh without triggering expensive provider syncs,
 * and deduplicates concurrent pulls via an in-flight ref lock.
 */
export function refreshHomeDashboardSafely(opts: {
  lockRef: { current: Promise<unknown> | null };
  queryClient: Pick<QueryClient, "invalidateQueries">;
  refetch: () => Promise<unknown>;
  onStateChange?: (refreshing: boolean) => void;
}): Promise<unknown> {
  if (opts.lockRef.current) {
    return opts.lockRef.current;
  }

  const promise = (async () => {
    opts.onStateChange?.(true);
    try {
      await Promise.all([
        opts.refetch(),
        ...HOME_SECONDARY_STALE_KEYS.map((queryKey) =>
          opts.queryClient.invalidateQueries({ queryKey: [...queryKey], refetchType: "none" }),
        ),
      ]);
    } finally {
      opts.onStateChange?.(false);
      opts.lockRef.current = null;
    }
  })();

  opts.lockRef.current = promise;
  return promise;
}

const LIVE_SYNC_PROVIDERS = new Set(["github", "codeforces"]);

export function hasStaleLiveConnectedAccount(
  accounts: ReadonlyArray<Record<string, any>> | undefined | null,
  staleMinutes = 10,
  nowMs = Date.now(),
): boolean {
  if (!Array.isArray(accounts) || accounts.length === 0) {
    return false;
  }
  const staleWindowMs = staleMinutes * 60_000;
  return accounts.some((acc) => {
    const provider = String(acc?.provider ?? "").toLowerCase();
    if (!LIVE_SYNC_PROVIDERS.has(provider) || acc?.status !== "connected") {
      return false;
    }
    if (acc?.syncState === "permission_required" || acc?.syncState === "failed") {
      return false;
    }
    if (!acc?.lastSyncedAt) {
      return true;
    }
    const parsed = Date.parse(String(acc.lastSyncedAt));
    return !Number.isFinite(parsed) || nowMs - parsed >= staleWindowMs;
  });
}
