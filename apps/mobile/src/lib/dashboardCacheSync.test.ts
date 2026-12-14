import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  GITHUB_SYNC_INVALIDATION_KEYS,
  invalidateGitHubDashboardQueries,
  refreshDashboardIfInvalidated,
} from "./dashboardCacheSync";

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

    expect(ghDashSrc).toContain("await novaApi.syncGitHubRepositories();");
    expect(ghDashSrc).toContain("await invalidateGitHubDashboardQueries(queryClient);");
    // Invalidation only executes after syncGitHubRepositories succeeds, never inside catch/finally
    expect(ghDashSrc.indexOf("await invalidateGitHubDashboardQueries(queryClient);")).toBeLessThan(
      ghDashSrc.indexOf("} catch (err) {"),
    );
    expect(integrationsSrc).toContain("invalidateGitHubDashboardQueries(queryClient)");
    expect(homeSrc).toContain("useFocusEffect");
    expect(homeSrc).toContain("refreshDashboardIfInvalidated(queryClient, refetch)");
  });
});
