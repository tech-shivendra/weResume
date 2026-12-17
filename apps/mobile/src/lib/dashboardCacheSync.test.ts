import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  GITHUB_SYNC_INVALIDATION_KEYS,
  hasStaleLiveConnectedAccount,
  invalidateGitHubDashboardQueries,
  mergeDashboardWithFallbackGuard,
  refreshDashboardIfInvalidated,
  refreshHomeDashboardSafely,
} from "./dashboardCacheSync";
import { formatGitHubSnapshotDisplay } from "./dashboardDisplay";

const mobileRoot = path.resolve(__dirname, "../..");

describe("Stage 8C-1 Phase E — Dashboard Cache Consistency", () => {
  it("invalidates dashboard alongside GitHub intelligence, profile, and AI context keys after sync", async () => {
    const invalidated: string[][] = [];
    const mockClient = {
      invalidateQueries: vi.fn(async ({ queryKey }: { queryKey: unknown[] }) => {
        invalidated.push(queryKey.map(String));
      }),
    };

    await invalidateGitHubDashboardQueries(mockClient as never);

    expect(invalidated).toEqual(GITHUB_SYNC_INVALIDATION_KEYS.map((k) => [...k]));
    expect(invalidated).toContainEqual(["dashboard"]);
    expect(invalidated).toContainEqual(["github-repositories"]);
    expect(invalidated).toContainEqual(["career-profile"]);
    expect(invalidated).toContainEqual(["ai-context"]);
  });

  it("refreshes dashboard on focus only when marked invalidated", () => {
    const refetch = vi.fn();

    const freshClient = {
      getQueryState: vi.fn(() => ({ isInvalidated: false })),
    };
    expect(refreshDashboardIfInvalidated(freshClient as never, refetch)).toBe(false);
    expect(refetch).not.toHaveBeenCalled();

    const staleClient = {
      getQueryState: vi.fn(() => ({ isInvalidated: true })),
    };
    expect(refreshDashboardIfInvalidated(staleClient as never, refetch)).toBe(true);
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("wires invalidation & focus refresh cleanly across GitHubAndLeetCodeDashboards, Integrations, and Home", () => {
    const ghDashSrc = fs.readFileSync(
      path.join(mobileRoot, "src/components/GitHubAndLeetCodeDashboards.tsx"),
      "utf8",
    );
    const integrationsSrc = fs.readFileSync(path.join(mobileRoot, "app/integrations.tsx"), "utf8");
    const homeSrc = fs.readFileSync(path.join(mobileRoot, "app/(tabs)/index.tsx"), "utf8");

    expect(ghDashSrc).toContain("await weResumeApi.syncGitHubRepositories();");
    expect(ghDashSrc).toContain("await invalidateGitHubDashboardQueries(queryClient);");
    // Invalidation only executes after syncGitHubRepositories succeeds, never inside catch/finally
    expect(ghDashSrc.indexOf("await invalidateGitHubDashboardQueries(queryClient);")).toBeLessThan(
      ghDashSrc.indexOf("} catch (err) {"),
    );
    expect(integrationsSrc).toContain("invalidateGitHubDashboardQueries(queryClient)");
    expect(integrationsSrc).toContain("weResumeApi.syncAllAccounts()");
    expect(homeSrc).toContain("useFocusEffect");
    expect(homeSrc).toContain("refreshDashboardIfInvalidated(queryClient, refetch)");
    expect(homeSrc).toContain("refreshHomeDashboardSafely(");

    // Home screen (startup + pull-to-refresh) must NOT execute syncAllAccounts() anywhere
    expect(homeSrc).not.toContain("syncAllAccounts");
  });

  it("prevents incomplete or stale fallback responses from overwriting valid cached dashboard metrics", () => {
    const cachedPrimary = {
      readiness: { totalScore: 64 },
      snapshot: {
        githubRepositories: 45,
        githubRepositoriesAvailable: true,
        githubRepositoriesSource: "synced_repositories",
        githubRepositoriesFreshness: "fresh",
        githubRepositoriesSyncedAt: "2026-12-15T08:00:00Z",
        githubRepositoriesPersistedCount: 45,
        codingProblemsLabel: "LEETCODE",
        codingProblemsSolved: 41,
        codingProblemsAvailable: true,
        codingProblemsVerifiedPlatforms: 1,
        projectsCount: 12,
      },
    };

    const staleFallback = {
      _dataSource: "supabase_fallback",
      readiness: { totalScore: 52 },
      snapshot: {
        githubRepositories: 34,
        githubRepositoriesAvailable: true,
        githubRepositoriesSource: "cached_coding_stats",
        githubRepositoriesFreshness: "stale",
        codingProblemsLabel: "CODING",
        codingProblemsSolved: null,
        codingProblemsAvailable: false,
        codingProblemsVerifiedPlatforms: 0,
        projectsCount: 0,
      },
    };

    const merged = mergeDashboardWithFallbackGuard(cachedPrimary, staleFallback);
    expect(merged.snapshot.githubRepositories).toBe(45);
    expect(merged.snapshot.githubRepositoriesSource).toBe("synced_repositories");
    expect(merged.snapshot.codingProblemsSolved).toBe(41);
    expect(merged.snapshot.codingProblemsAvailable).toBe(true);
    expect(merged.snapshot.projectsCount).toBe(12);
    expect(merged.readiness.totalScore).toBe(64);
  });

  it("deduplicates concurrent Home pull-to-refresh gestures and skips unnecessary startup sync", async () => {
    let resolveRefetch!: () => void;
    const refetch = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRefetch = resolve;
        }),
    );
    const invalidated: Array<{ queryKey: unknown[]; refetchType?: string }> = [];
    const mockClient = {
      invalidateQueries: vi.fn(async (arg: { queryKey: unknown[]; refetchType?: string }) => {
        invalidated.push(arg);
      }),
    };
    const lockRef = { current: null as Promise<unknown> | null };
    const states: boolean[] = [];

    const first = refreshHomeDashboardSafely({
      lockRef,
      queryClient: mockClient as never,
      refetch,
      onStateChange: (v) => states.push(v),
    });
    const duplicate = refreshHomeDashboardSafely({
      lockRef,
      queryClient: mockClient as never,
      refetch,
      onStateChange: (v) => states.push(v),
    });

    expect(duplicate).toBe(first);
    expect(refetch).toHaveBeenCalledTimes(1);

    resolveRefetch();
    await first;
    expect(lockRef.current).toBeNull();
    expect(states).toEqual([true, false]);
    expect(invalidated.every((i) => i.refetchType === "none")).toBe(true);

    const nowMs = Date.parse("2026-12-15T10:00:00Z");
    expect(
      hasStaleLiveConnectedAccount(
        [{ provider: "github", status: "connected", lastSyncedAt: "2026-12-15T09:55:00Z" }],
        10,
        nowMs,
      ),
    ).toBe(false);
    expect(
      hasStaleLiveConnectedAccount(
        [{ provider: "github", status: "connected", lastSyncedAt: "2026-12-15T09:45:00Z" }],
        10,
        nowMs,
      ),
    ).toBe(true);
    // Stale LinkedIn, needs_attention GitHub, and failed accounts are never eligible
    expect(
      hasStaleLiveConnectedAccount(
        [
          { provider: "linkedin", status: "connected", lastSyncedAt: "2026-12-07T20:21:24Z" },
          { provider: "github", status: "needs_attention", syncState: "permission_required", lastSyncedAt: "2026-12-14T16:45:08Z" },
          { provider: "codeforces", status: "connected", syncState: "failed", lastSyncedAt: "2026-12-01T00:00:00Z" },
        ],
        10,
        nowMs,
      ),
    ).toBe(false);

    expect(
      formatGitHubSnapshotDisplay({
        githubRepositories: null,
        githubRepositoriesAvailable: false,
        githubRepositoriesFreshness: "unavailable",
      }),
    ).toEqual({
      displayValue: "Unavailable",
      subtitle: "Not synced yet",
      isStale: false,
    });
  });
});
