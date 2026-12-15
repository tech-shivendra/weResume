export interface GitHubIntelligenceAccountState {
  status?: string | null;
  syncState?: string | null;
  lastError?: string | null;
}

export interface GitHubIntelligencePayload {
  connected?: boolean;
  account?: GitHubIntelligenceAccountState | null;
  dashboard?: {
    totalRepositories?: number;
    publicRepositories?: number;
    privateRepositories?: number;
    projectsAnalyzed?: number;
    technologiesDiscovered?: Array<{ name: string; count?: number }>;
  } | null;
  repositories?: Array<Record<string, any>>;
}

export interface GitHubIntelligenceAccessState {
  showCard: boolean;
  isLiveSyncAvailable: boolean;
  isReadOnlyCachedMode: boolean;
  requiresReauth: boolean;
  statusBanner: string | null;
  disabledLiveActionHint: string | null;
}

/**
 * Determines whether GitHub Intelligence should render persisted cached data
 * and separates read-only cached capabilities from live GitHub OAuth actions.
 */
export function resolveGitHubIntelligenceAccessState(
  gh: GitHubIntelligencePayload | undefined | null,
): GitHubIntelligenceAccessState {
  const repos = gh?.repositories ?? [];
  const totalRepos =
    typeof gh?.dashboard?.totalRepositories === "number" ? gh.dashboard.totalRepositories : 0;
  const hasCachedData = repos.length > 0 || totalRepos > 0;
  const account = gh?.account ?? null;

  const accountDisallowsLive =
    !account ||
    account.status === "needs_attention" ||
    account.status === "disconnected" ||
    account.syncState === "permission_required";

  const isLiveSyncAvailable = Boolean(gh?.connected) && !accountDisallowsLive;
  const showCard = isLiveSyncAvailable || hasCachedData;
  const isReadOnlyCachedMode = showCard && !isLiveSyncAvailable;

  return {
    showCard,
    isLiveSyncAvailable,
    isReadOnlyCachedMode,
    requiresReauth: isReadOnlyCachedMode,
    statusBanner: isReadOnlyCachedMode
      ? "Cached data — Re-authentication required for live updates"
      : null,
    disabledLiveActionHint: isReadOnlyCachedMode
      ? "Live repository sync and new code analysis require an active GitHub connection. Existing cached repositories, saved AI reports, and settings remain available."
      : null,
  };
}
