export const CODING_PROBLEM_PROVIDERS = [
    "leetcode",
    "codeforces",
    "codechef",
    "geeksforgeeks",
    "hackerrank",
    "unstop",
];
const CODING_PROVIDER_SET = new Set(CODING_PROBLEM_PROVIDERS);
function toNonNegativeInt(value) {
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
export function extractVerifiedCodingSolvedCount(stat) {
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
export function summarizeCodingProblemMetrics(codingStats) {
    const deduped = new Map();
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
