export const CODING_PROBLEM_PROVIDERS = [
  "leetcode",
  "codeforces",
  "codechef",
  "geeksforgeeks",
  "hackerrank",
  "unstop",
] as const;

export type CodingProblemProvider = (typeof CODING_PROBLEM_PROVIDERS)[number];

export interface CodingStatMetricSource {
  provider: string;
  metrics?: Record<string, unknown> | null;
  verificationStatus?: string | null;
}

export interface CodingMetricsSummary {
  totalSolved: number;
  hasVerifiedSolvedCount: boolean;
  verifiedPlatformCount: number;
  primaryProvider: string;
  primarySolved: number | null;
  perPlatform: Array<{ provider: string; solvedProblems: number | null }>;
}

const CODING_PROVIDER_SET = new Set<string>(CODING_PROBLEM_PROVIDERS);

function toNonNegativeInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.floor(value);
}

/**
 * Extracts verified coding problem-solving count for a single platform record.
 * Excludes non-coding-problem providers (GitHub/LinkedIn), repository counts,
 * ratings/rankings, and unverified records.
 */
export function extractVerifiedCodingSolvedCount(stat: CodingStatMetricSource): number | null {
  const provider = stat.provider.trim().toLowerCase();
  if (!CODING_PROVIDER_SET.has(provider)) {
    return null;
  }

  if (stat.verificationStatus === "unavailable" || stat.verificationStatus === "needs_review") {
    return null;
  }

  const metrics = stat.metrics;
  if (!metrics || typeof metrics !== "object") {
    return null;
  }

  if (metrics.verified === false || metrics.sourceMethod === "unverified") {
    return null;
  }

  const directSolvedProblems = toNonNegativeInt(metrics.solvedProblems);
  if (directSolvedProblems !== null) {
    return directSolvedProblems;
  }

  const directSolvedCount = toNonNegativeInt(metrics.solvedCount);
  if (directSolvedCount !== null) {
    return directSolvedCount;
  }

  const easy = toNonNegativeInt(metrics.easySolved);
  const medium = toNonNegativeInt(metrics.mediumSolved);
  const hard = toNonNegativeInt(metrics.hardSolved);
  if (easy !== null || medium !== null || hard !== null) {
    return (easy ?? 0) + (medium ?? 0) + (hard ?? 0);
  }

  return null;
}

/**
 * Aggregates solved problem counts across distinct coding platforms so
 * Dashboard and Career Readiness always share one exact definition without double-counting.
 */
export function summarizeCodingProblemMetrics(
  codingStats: ReadonlyArray<CodingStatMetricSource>,
): CodingMetricsSummary {
  const deduped = new Map<string, { provider: string; solvedProblems: number | null }>();

  for (const stat of codingStats) {
    const provider = stat.provider.trim().toLowerCase();
    if (!CODING_PROVIDER_SET.has(provider)) {
      continue;
    }

    const solvedProblems = extractVerifiedCodingSolvedCount(stat);
    const existing = deduped.get(provider);
    if (!existing) {
      deduped.set(provider, { provider, solvedProblems });
      continue;
    }

    // Prefer an entry that actually carries a verified count, or replace with latest non-null entry.
    if (solvedProblems !== null || existing.solvedProblems === null) {
      deduped.set(provider, { provider, solvedProblems });
    }
  }

  const perPlatform = Array.from(deduped.values());
  let totalSolved = 0;
  let verifiedPlatformCount = 0;

  for (const entry of perPlatform) {
    if (entry.solvedProblems !== null) {
      totalSolved += entry.solvedProblems;
      verifiedPlatformCount += 1;
    }
  }

  const primary = perPlatform[0];

  return {
    totalSolved,
    hasVerifiedSolvedCount: verifiedPlatformCount > 0,
    verifiedPlatformCount,
    primaryProvider: primary ? primary.provider.toUpperCase() : "CODING",
    primarySolved: primary ? primary.solvedProblems : null,
    perPlatform,
  };
}

export type GitHubRepositoriesSource =
  | "synced_repositories"
  | "cached_coding_stats"
  | "approved_projects"
  | "none";

export type GitHubRepositoriesFreshness = "fresh" | "stale" | "unavailable";

export interface DashboardSnapshotSummaryInput {
  codingStats: ReadonlyArray<
    CodingStatMetricSource & {
      fetchedAt?: string | null;
    }
  >;
  /**
   * Authoritative count of persisted non-fork rows in github_repositories.
   * Pass null when the persisted repository store could not be queried.
   */
  persistedGithubRepoCount: number | null;
  githubAccount?: {
    status?: string | null;
    syncState?: string | null;
    lastSyncedAt?: string | null;
  } | null;
  projects?: ReadonlyArray<{
    provenance?: string | null;
  }>;
  projectsCount?: number;
}

export interface DashboardSnapshotSummary {
  githubRepositories: number | null;
  githubRepositoriesAvailable: boolean;
  githubRepositoriesSource: GitHubRepositoriesSource;
  githubRepositoriesFreshness: GitHubRepositoriesFreshness;
  githubRepositoriesSyncedAt: string | null;
  githubRepositoriesPersistedCount: number | null;
  codingProblemsLabel: string;
  codingProblemsSolved: number | null;
  codingProblemsAvailable: boolean;
  codingProblemsVerifiedPlatforms: number;
  projectsCount: number;
}

/**
 * Reconciles GitHub repository counts, freshness/availability state, and verified coding problem
 * totals so primary API responses and Supabase fallback responses share identical source-of-truth rules.
 */
export function summarizeDashboardSnapshot(
  input: DashboardSnapshotSummaryInput,
): DashboardSnapshotSummary {
  const persistedAvailable =
    typeof input.persistedGithubRepoCount === "number" &&
    Number.isFinite(input.persistedGithubRepoCount) &&
    input.persistedGithubRepoCount >= 0;
  const persistedRepoCount = persistedAvailable
    ? Math.floor(input.persistedGithubRepoCount as number)
    : null;

  const githubStat = input.codingStats.find(
    (stat) => stat.provider.trim().toLowerCase() === "github",
  );
  const rawCachedPublicRepos =
    githubStat?.metrics &&
    typeof (githubStat.metrics as Record<string, unknown>).publicRepos === "number"
      ? Number((githubStat.metrics as Record<string, unknown>).publicRepos)
      : null;
  const cachedStatRepos =
    rawCachedPublicRepos !== null &&
    Number.isFinite(rawCachedPublicRepos) &&
    rawCachedPublicRepos >= 0
      ? Math.floor(rawCachedPublicRepos)
      : null;

  const projectsList = input.projects ?? [];
  const providerProjectCount = projectsList.filter((p) => p.provenance === "provider").length;
  const projectsCount =
    typeof input.projectsCount === "number" ? input.projectsCount : projectsList.length;

  const githubAccount = input.githubAccount ?? null;
  const hasSyncAttention =
    githubAccount?.syncState === "failed" ||
    githubAccount?.syncState === "permission_required" ||
    githubAccount?.status === "needs_attention";

  const verifiedZeroReposSynced =
    persistedRepoCount === 0 &&
    githubAccount?.status === "connected" &&
    Boolean(githubAccount.lastSyncedAt) &&
    !hasSyncAttention;

  let githubRepositories: number | null = null;
  let githubRepositoriesAvailable = false;
  let githubRepositoriesSource: GitHubRepositoriesSource = "none";
  let githubRepositoriesFreshness: GitHubRepositoriesFreshness = "unavailable";

  if (persistedRepoCount !== null && persistedRepoCount > 0) {
    githubRepositories = persistedRepoCount;
    githubRepositoriesAvailable = true;
    githubRepositoriesSource = "synced_repositories";
    githubRepositoriesFreshness = hasSyncAttention ? "stale" : "fresh";
  } else if (cachedStatRepos !== null) {
    githubRepositories = cachedStatRepos;
    githubRepositoriesAvailable = true;
    githubRepositoriesSource = "cached_coding_stats";
    githubRepositoriesFreshness = "stale";
  } else if (providerProjectCount > 0) {
    githubRepositories = providerProjectCount;
    githubRepositoriesAvailable = true;
    githubRepositoriesSource = "approved_projects";
    githubRepositoriesFreshness = hasSyncAttention ? "stale" : "fresh";
  } else if (verifiedZeroReposSynced) {
    githubRepositories = 0;
    githubRepositoriesAvailable = true;
    githubRepositoriesSource = "synced_repositories";
    githubRepositoriesFreshness = "fresh";
  }

  const codingSummary = summarizeCodingProblemMetrics(input.codingStats);

  return {
    githubRepositories,
    githubRepositoriesAvailable,
    githubRepositoriesSource,
    githubRepositoriesFreshness,
    githubRepositoriesSyncedAt:
      githubAccount?.lastSyncedAt ??
      (typeof githubStat?.fetchedAt === "string" ? githubStat.fetchedAt : null),
    githubRepositoriesPersistedCount: persistedRepoCount,
    codingProblemsLabel: codingSummary.primaryProvider,
    codingProblemsSolved: codingSummary.hasVerifiedSolvedCount ? codingSummary.totalSolved : null,
    codingProblemsAvailable: codingSummary.hasVerifiedSolvedCount,
    codingProblemsVerifiedPlatforms: codingSummary.verifiedPlatformCount,
    projectsCount,
  };
}
