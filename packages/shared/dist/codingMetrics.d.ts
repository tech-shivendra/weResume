export declare const CODING_PROBLEM_PROVIDERS: readonly ["leetcode", "codeforces", "codechef", "geeksforgeeks", "hackerrank", "unstop"];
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
    perPlatform: Array<{
        provider: string;
        solvedProblems: number | null;
    }>;
}
/**
 * Extracts verified coding problem-solving count for a single platform record.
 * Excludes non-coding-problem providers (GitHub/LinkedIn), repository counts,
 * ratings/rankings, and unverified records.
 */
export declare function extractVerifiedCodingSolvedCount(stat: CodingStatMetricSource): number | null;
/**
 * Aggregates solved problem counts across distinct coding platforms so
 * Dashboard and Career Readiness always share one exact definition without double-counting.
 */
export declare function summarizeCodingProblemMetrics(codingStats: ReadonlyArray<CodingStatMetricSource>): CodingMetricsSummary;
export type GitHubRepositoriesSource = "synced_repositories" | "cached_coding_stats" | "approved_projects" | "none";
export type GitHubRepositoriesFreshness = "fresh" | "stale" | "unavailable";
export interface DashboardSnapshotSummaryInput {
    codingStats: ReadonlyArray<CodingStatMetricSource & {
        fetchedAt?: string | null;
    }>;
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
export declare function summarizeDashboardSnapshot(input: DashboardSnapshotSummaryInput): DashboardSnapshotSummary;
//# sourceMappingURL=codingMetrics.d.ts.map