import { describe, expect, it } from "vitest";
import { extractVerifiedCodingSolvedCount, summarizeCodingProblemMetrics } from "./codingMetrics.js";
describe("Unified codingMetrics contract", () => {
    it("extracts verified LeetCode and Codeforces solved problem counts cleanly", () => {
        expect(extractVerifiedCodingSolvedCount({
            provider: "leetcode",
            metrics: { easySolved: 90, mediumSolved: 110, hardSolved: 25, solvedProblems: 225, rating: 1740 },
        })).toBe(225);
        expect(extractVerifiedCodingSolvedCount({
            provider: "codeforces",
            metrics: { solvedProblems: 140, rating: 1520, maxRating: 1600, contestsCount: 18 },
        })).toBe(140);
        // Supports split difficulty counts when total was not precomputed
        expect(extractVerifiedCodingSolvedCount({
            provider: "leetcode",
            metrics: { easySolved: 10, mediumSolved: 15, hardSolved: 5 },
        })).toBe(30);
    });
    it("strictly excludes GitHub repository counts, LinkedIn, ratings, rankings, and missing metrics", () => {
        expect(extractVerifiedCodingSolvedCount({
            provider: "github",
            metrics: { publicRepos: 33, nonForkRepos: 30, totalStars: 41, followers: 12, solvedProblems: 41 },
        })).toBeNull();
        expect(extractVerifiedCodingSolvedCount({
            provider: "leetcode",
            metrics: { rating: 1480, ranking: 120000, unavailableFields: ["totalSolved", "easySolved"] },
        })).toBeNull();
        expect(extractVerifiedCodingSolvedCount({
            provider: "linkedin",
            metrics: { solvedCount: 99 },
        })).toBeNull();
    });
    it("excludes unverified or unavailable coding records from totals", () => {
        expect(extractVerifiedCodingSolvedCount({
            provider: "codechef",
            verificationStatus: "unavailable",
            metrics: { solvedProblems: 50 },
        })).toBeNull();
        expect(extractVerifiedCodingSolvedCount({
            provider: "hackerrank",
            metrics: { solvedCount: 80, verified: false },
        })).toBeNull();
        expect(extractVerifiedCodingSolvedCount({
            provider: "geeksforgeeks",
            metrics: { solvedCount: 60, sourceMethod: "unverified" },
        })).toBeNull();
    });
    it("summarizes across distinct coding platforms without double-counting and exposes honest availability", () => {
        const missingSummary = summarizeCodingProblemMetrics([
            { provider: "github", metrics: { publicRepos: 33, totalStars: 41 } },
            { provider: "leetcode", metrics: { rating: 1480, unavailableFields: ["totalSolved"] } },
        ]);
        expect(missingSummary).toEqual({
            totalSolved: 0,
            hasVerifiedSolvedCount: false,
            verifiedPlatformCount: 0,
            primaryProvider: "LEETCODE",
            primarySolved: null,
            perPlatform: [{ provider: "leetcode", solvedProblems: null }],
        });
        const multiSummary = summarizeCodingProblemMetrics([
            { provider: "github", metrics: { publicRepos: 33, solvedProblems: 999 } },
            { provider: "leetcode", metrics: { solvedProblems: 120, rating: 1650 } },
            // Duplicate leetcode entry must not double count
            { provider: "LeetCode", metrics: { solvedProblems: 120 } },
            { provider: "codeforces", metrics: { solvedProblems: 55, rating: 1350 } },
        ]);
        expect(multiSummary).toEqual({
            totalSolved: 175,
            hasVerifiedSolvedCount: true,
            verifiedPlatformCount: 2,
            primaryProvider: "LEETCODE",
            primarySolved: 120,
            perPlatform: [
                { provider: "leetcode", solvedProblems: 120 },
                { provider: "codeforces", solvedProblems: 55 },
            ],
        });
    });
});
