import { beforeEach, describe, expect, it } from "vitest";
import { setStoreForTesting } from "../src/db/index.js";
import { SqliteWeResumeStore } from "../src/db/sqliteStore.js";
import { buildScoringInput, getDashboardData } from "../src/services/profileService.js";

describe("Stage 8B — Dashboard & Career Readiness Metric Consistency", () => {
  let store: SqliteWeResumeStore;

  beforeEach(() => {
    store = new SqliteWeResumeStore(":memory:");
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

  it("uses persisted github_repositories as authoritative Dashboard repository count separate from coding problems and projects", async () => {
    const user = await store.createOrGetLocalUser("fixture-repos@example.com", "Repo Candidate");
    await store.ensureUserScaffold(user.id, user.email, "Repo Candidate");

    await store.upsertConnectedAccount(user.id, {
      provider: "github",
      usernameOrUrl: "repo-dev",
      authMode: "oauth",
      status: "connected",
      syncState: "up_to_date",
      lastSyncedAt: new Date().toISOString(),
    });
    // Older coding_stats holds a lower public count while 5 non-fork public+private repos are persisted
    await store.upsertCodingStat(user.id, {
      provider: "github",
      handle: "repo-dev",
      metrics: { publicRepos: 3, nonForkRepos: 5, followers: 2, totalStars: 1 },
      sourceUrl: "https://github.com/repo-dev",
    });

    for (let i = 1; i <= 5; i += 1) {
      await store.upsertGitHubRepository(user.id, {
        externalId: `github:repo:${i}`,
        fullName: `repo-dev/project-${i}`,
        name: `project-${i}`,
        description: `Repo ${i}`,
        htmlUrl: `https://github.com/repo-dev/project-${i}`,
        homepage: null,
        visibility: i <= 4 ? "public" : "private",
        primaryLanguage: "TypeScript",
        topics: ["vitest"],
        stars: 0,
        forks: 0,
        userRole: "owner",
        commitCount: 0,
        prCount: 0,
        repoCreatedAt: null,
        repoUpdatedAt: null,
        lastAnalyzedAt: null,
        includedInProfile: true,
        includedInResume: true,
        analysisReport: null,
        fileTreeSummary: [],
        evidenceUrls: [],
        userApproved: true,
      });
    }
    // Only 2 explicit career projects saved separately
    for (let j = 1; j <= 2; j += 1) {
      await store.createProject(user.id, {
        title: `Selected Project ${j}`,
        description: "Selected career project",
        techStack: ["TypeScript"],
        repoUrl: `https://github.com/repo-dev/project-${j}`,
        liveUrl: null,
        stars: 0,
        externalId: `github:repo:${j}`,
        provenance: "provider",
        userApproved: true,
      });
    }

    const dash = await getDashboardData(user.id);
    expect(dash.snapshot.githubRepositories).toBe(5);
    expect(dash.snapshot.githubRepositoriesSource).toBe("synced_repositories");
    expect(dash.snapshot.githubRepositoriesFreshness).toBe("fresh");
    expect(dash.snapshot.githubRepositoriesPersistedCount).toBe(5);
    expect(dash.snapshot.projectsCount).toBe(2);
    expect(dash.snapshot.codingProblemsSolved).toBeNull();
    expect(dash.snapshot.codingProblemsAvailable).toBe(false);
  });
});
