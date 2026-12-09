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
//# sourceMappingURL=codingMetrics.d.ts.map