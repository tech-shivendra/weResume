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
