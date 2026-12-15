import { extractVerifiedCodingSolvedCount, type CodingStatMetricSource } from "@nova/shared";

export function formatTimeAwareGreeting(firstName?: string | null, now = new Date()): string {
  const hour = now.getHours();
  let salutation = "Good evening";
  if (hour >= 5 && hour < 12) {
    salutation = "Good morning";
  } else if (hour >= 12 && hour < 17) {
    salutation = "Good afternoon";
  }

  const cleanName = (firstName ?? "").trim() || "there";
  return `${salutation}, ${cleanName}.`;
}

export interface CodingSnapshotDisplay {
  displayValue: string;
  subtitle: string;
  isAvailable: boolean;
}

export function formatCodingSnapshotDisplay(snapshot?: {
  codingProblemsSolved?: number | null;
  codingProblemsAvailable?: boolean;
} | null): CodingSnapshotDisplay {
  if (
    !snapshot ||
    snapshot.codingProblemsAvailable === false ||
    snapshot.codingProblemsSolved === null ||
    snapshot.codingProblemsSolved === undefined
  ) {
    return {
      displayValue: "Unavailable",
      subtitle: "No verified count yet",
      isAvailable: false,
    };
  }

  return {
    displayValue: String(snapshot.codingProblemsSolved),
    subtitle: "Problems solved",
    isAvailable: true,
  };
}

export function formatMetricTileValue(value: unknown): { text: string; isUnavailable: boolean } {
  if (typeof value === "number" && Number.isFinite(value)) {
    return { text: String(value), isUnavailable: false };
  }
  if (typeof value === "string" && value.trim().length > 0 && value.trim().toLowerCase() !== "unavailable") {
    return { text: value.trim(), isUnavailable: false };
  }
  return { text: "Unavailable", isUnavailable: true };
}

export interface GitHubSnapshotDisplay {
  displayValue: string;
  subtitle: string;
  isStale: boolean;
}

export function formatGitHubSnapshotDisplay(snapshot?: {
  githubRepositories?: number | null;
  githubRepositoriesAvailable?: boolean;
  githubRepositoriesFreshness?: "fresh" | "stale" | "unavailable";
} | null): GitHubSnapshotDisplay {
  const count =
    typeof snapshot?.githubRepositories === "number" &&
    Number.isFinite(snapshot.githubRepositories)
      ? snapshot.githubRepositories
      : null;
  const freshness = snapshot?.githubRepositoriesFreshness;
  if (
    snapshot?.githubRepositoriesAvailable === false ||
    count === null ||
    (freshness === "unavailable" && count === 0)
  ) {
    return {
      displayValue: "Unavailable",
      subtitle: "Not synced yet",
      isStale: false,
    };
  }
  if (freshness === "stale") {
    return {
      displayValue: String(count),
      subtitle: "Cached repos · sync needed",
      isStale: true,
    };
  }
  return {
    displayValue: String(count),
    subtitle: "Repositories",
    isStale: false,
  };
}

export function formatConnectedAccountStatusLabel(account: {
  status?: string | null;
  syncState?: string | null;
}): { label: string; needsAttention: boolean } {
  if (account.syncState === "permission_required" || account.status === "needs_attention") {
    return { label: "Re-auth needed", needsAttention: true };
  }
  if (account.syncState === "failed") {
    return { label: "Sync failed", needsAttention: true };
  }
  if (account.status === "pending") {
    return { label: "Pending", needsAttention: false };
  }
  return { label: "Connected", needsAttention: false };
}

export interface LeetCodeAnalyticsDisplay {
  totalSolved: number | null;
  easySolved: number | null;
  mediumSolved: number | null;
  hardSolved: number | null;
  ratingText: string;
  rankingText: string;
}

function toVerifiedNonNegativeInt(value: unknown, minValue = 0): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minValue) {
    return null;
  }
  return Math.floor(value);
}

/**
 * Formats LeetCode analytics using the shared verified solved-count contract without
 * inventing missing difficulty splits, contest ratings, or rankings.
 */
export function formatLeetCodeAnalyticsDisplay(
  stat?: CodingStatMetricSource | null,
): LeetCodeAnalyticsDisplay {
  const metrics = (stat?.metrics ?? null) as Record<string, unknown> | null;
  const isVerifiedRecord =
    Boolean(stat) &&
    Boolean(metrics) &&
    stat?.verificationStatus !== "unavailable" &&
    stat?.verificationStatus !== "needs_review" &&
    metrics?.verified !== false &&
    metrics?.sourceMethod !== "unverified";

  const totalSolved =
    stat && isVerifiedRecord
      ? extractVerifiedCodingSolvedCount({
          provider: stat.provider || "leetcode",
          metrics,
          verificationStatus: stat.verificationStatus,
        })
      : null;

  const easySolved = isVerifiedRecord ? toVerifiedNonNegativeInt(metrics?.easySolved, 0) : null;
  const mediumSolved = isVerifiedRecord ? toVerifiedNonNegativeInt(metrics?.mediumSolved, 0) : null;
  const hardSolved = isVerifiedRecord ? toVerifiedNonNegativeInt(metrics?.hardSolved, 0) : null;
  const rating = isVerifiedRecord ? toVerifiedNonNegativeInt(metrics?.rating, 0) : null;
  const ranking = isVerifiedRecord ? toVerifiedNonNegativeInt(metrics?.ranking, 1) : null;

  return {
    totalSolved,
    easySolved,
    mediumSolved,
    hardSolved,
    ratingText: rating !== null ? String(rating) : "Unavailable",
    rankingText: ranking !== null ? `#${ranking}` : "Unavailable",
  };
}
