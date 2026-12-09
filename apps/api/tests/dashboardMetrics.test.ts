import { beforeEach, describe, expect, it } from "vitest";
import { setStoreForTesting } from "../src/db/index.js";
import { SqliteNovaStore } from "../src/db/sqliteStore.js";
import { buildScoringInput, getDashboardData } from "../src/services/profileService.js";

describe("Stage 8B — Dashboard & Career Readiness Metric Consistency", () => {
  let store: SqliteNovaStore;

  beforeEach(() => {
    store = new SqliteNovaStore(":memory:");
    setStoreForTesting(store);
  });

  it("keeps Dashboard and Career Readiness Rubric identical while excluding GitHub repo counts and contest ratings", async () => {
    const user = await store.createOrGetLocalUser("fixture-candidate@example.com", "Alex Candidate");
    await store.ensureUserScaffold(user.id, user.email, "Alex Candidate");

    // Seed GitHub stats (33 repos, 41 stars) and LeetCode URL with rating only (no solved count)
    await store.upsertCodingStat(user.id, {
      provider: "github",
      handle: "alex-dev",
      metrics: { publicRepos: 33, nonForkRepos: 30, totalStars: 41, followers: 12, solvedProblems: 41 },
      sourceUrl: "https://github.com/alex-dev",
    });
    await store.upsertCodingStat(user.id, {
      provider: "leetcode",
      handle: "https://leetcode.com/u/alex_dev",
      metrics: { rating: 1480, unavailableFields: ["totalSolved"] },
      sourceUrl: "https://leetcode.com/u/alex_dev",
    });

    const [dashboardMissing, scoringMissing] = await Promise.all([
      getDashboardData(user.id),
      buildScoringInput(user.id),
    ]);

    expect(dashboardMissing.snapshot.githubRepositories).toBe(33);
    expect(dashboardMissing.snapshot.codingProblemsLabel).toBe("LEETCODE");
    expect(dashboardMissing.snapshot.codingProblemsSolved).toBeNull();
    expect(dashboardMissing.snapshot.codingProblemsAvailable).toBe(false);
    expect(scoringMissing.codingSolvedCount).toBe(0);

    const activityDimMissing = dashboardMissing.readiness.dimensions.find(
      (d) => d.key === "experience_activity",
    );
    expect(activityDimMissing?.explanation).toContain("0 verified coding problem(s)");

    // Add verified LeetCode + Codeforces solved counts
    await store.upsertCodingStat(user.id, {
      provider: "leetcode",
      handle: "https://leetcode.com/u/alex_dev",
      metrics: { solvedProblems: 125, rating: 1480, sourceMethod: "user_confirmed", selfReported: true },
      sourceUrl: "https://leetcode.com/u/alex_dev",
    });
    await store.upsertCodingStat(user.id, {
      provider: "codeforces",
      handle: "alex_cf",
      metrics: { solvedProblems: 50, rating: 1380 },
      sourceUrl: "https://codeforces.com/profile/alex_cf",
    });

    const [dashboardVerified, scoringVerified] = await Promise.all([
      getDashboardData(user.id),
      buildScoringInput(user.id),
    ]);

    expect(dashboardVerified.snapshot.githubRepositories).toBe(33);
    expect(dashboardVerified.snapshot.codingProblemsAvailable).toBe(true);
    expect(dashboardVerified.snapshot.codingProblemsSolved).toBe(175);
    expect(scoringVerified.codingSolvedCount).toBe(175);

    const activityDimVerified = dashboardVerified.readiness.dimensions.find(
      (d) => d.key === "experience_activity",
    );
    expect(activityDimVerified?.explanation).toContain("175 verified coding problem(s)");
  });
});
