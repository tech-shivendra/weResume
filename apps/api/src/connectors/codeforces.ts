import { getStore } from "../db/index.js";
import type { ConnectedAccountRecord } from "../db/types.js";
import { AppError } from "../middleware/validate.js";
import {
  PLATFORM_DESCRIPTORS,
  type ConnectInitInput,
  type ConnectInitResult,
  type NormalizedSyncBundle,
  type PlatformConnector,
} from "./types.js";

interface CodeforcesUser {
  handle: string;
  rating?: number;
  maxRating?: number;
  rank?: string;
  maxRank?: string;
  contribution?: number;
}

interface CodeforcesSubmission {
  verdict?: string;
  problem: {
    contestId?: number;
    index: string;
    name: string;
    rating?: number;
    tags?: string[];
  };
}

export class CodeforcesConnector implements PlatformConnector {
  readonly descriptor = PLATFORM_DESCRIPTORS.codeforces;

  async connect(input: ConnectInitInput): Promise<ConnectInitResult> {
    const raw = input.handleOrUrl?.trim();
    if (!raw) {
      throw new AppError(400, "Enter your Codeforces handle.");
    }
    const handle = raw.replace(/^https?:\/\/(www\.)?codeforces\.com\/profile\//i, "").replace(/\/.*$/, "");
    if (!/^[A-Za-z0-9_.-]{2,40}$/.test(handle)) {
      throw new AppError(400, "Invalid Codeforces handle format.");
    }

    const store = getStore();
    const account = await store.upsertConnectedAccount(input.userId, {
      provider: "codeforces",
      usernameOrUrl: handle,
      authMode: "public_handle",
      status: "pending",
      scopes: ["public_api"],
    });

    return {
      requiresRedirect: false,
      account,
      triggerImmediateSync: true,
    };
  }

  async authorize(): Promise<ConnectedAccountRecord> {
    throw new AppError(400, "Codeforces uses public handle verification rather than OAuth.");
  }

  async fetchProfile(account: ConnectedAccountRecord): Promise<Record<string, unknown>> {
    const handle = account.usernameOrUrl;
    if (!handle) throw new AppError(400, "Codeforces handle is missing.");
    const res = await fetch(`https://codeforces.com/api/user.info?handles=${encodeURIComponent(handle)}`);
    const json = (await res.json()) as { status: string; comment?: string; result?: CodeforcesUser[] };
    if (!res.ok || json.status !== "OK" || !json.result?.[0]) {
      throw new AppError(404, json.comment || "Codeforces handle not found.", "PROVIDER_NOT_FOUND");
    }
    return json.result[0] as unknown as Record<string, unknown>;
  }

  async fetchActivities(account: ConnectedAccountRecord): Promise<Record<string, unknown>> {
    const handle = account.usernameOrUrl;
    if (!handle) return { submissions: [], ratings: [] };
    const [statusRes, ratingRes] = await Promise.all([
      fetch(`https://codeforces.com/api/user.status?handle=${encodeURIComponent(handle)}&from=1&count=200`),
      fetch(`https://codeforces.com/api/user.rating?handle=${encodeURIComponent(handle)}`),
    ]);

    const statusJson = statusRes.ok
      ? ((await statusRes.json()) as { status: string; result?: CodeforcesSubmission[] })
      : { status: "FAILED", result: [] };
    const ratingJson = ratingRes.ok
      ? ((await ratingRes.json()) as { status: string; result?: unknown[] })
      : { status: "FAILED", result: [] };

    return {
      submissions: statusJson.status === "OK" ? statusJson.result ?? [] : [],
      ratings: ratingJson.status === "OK" ? ratingJson.result ?? [] : [],
    };
  }

  async normalizeData(
    account: ConnectedAccountRecord,
    rawProfile: Record<string, unknown>,
    rawActivities: Record<string, unknown>,
  ): Promise<NormalizedSyncBundle> {
    const user = rawProfile as unknown as CodeforcesUser;
    const submissions = (rawActivities.submissions as CodeforcesSubmission[] | undefined) ?? [];
    const ratings = (rawActivities.ratings as unknown[] | undefined) ?? [];

    const solvedKeys = new Set<string>();
    const tagCounts = new Map<string, number>();

    for (const sub of submissions) {
      if (sub.verdict === "OK") {
        const key = `${sub.problem.contestId ?? 0}:${sub.problem.index}`;
        if (!solvedKeys.has(key)) {
          solvedKeys.add(key);
          for (const tag of sub.problem.tags ?? []) {
            tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
          }
        }
      }
    }

    const profileUrl = `https://codeforces.com/profile/${encodeURIComponent(user.handle)}`;
    const skills = solvedKeys.size > 0
      ? [
          {
            name: "Algorithms",
            level: (solvedKeys.size >= 40 ? "strong" : "developing") as "strong" | "developing",
            evidenceCount: solvedKeys.size,
            provenance: "provider" as const,
            sourceUrl: profileUrl,
          },
          {
            name: "Data Structures",
            level: (solvedKeys.size >= 30 ? "strong" : "developing") as "strong" | "developing",
            evidenceCount: Math.max(1, Math.floor(solvedKeys.size / 2)),
            provenance: "provider" as const,
            sourceUrl: profileUrl,
          },
        ]
      : [];

    return {
      projects: [],
      skills,
      codingStats: {
        handle: user.handle,
        sourceUrl: profileUrl,
        metrics: {
          rating: user.rating ?? null,
          maxRating: user.maxRating ?? null,
          rank: user.rank ?? "unrated",
          contestsCount: ratings.length,
          solvedProblems: solvedKeys.size,
          topTags: Array.from(tagCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([tag, count]) => ({ tag, count })),
        },
      },
      achievements: user.maxRank && user.maxRating
        ? [
            {
              title: `Codeforces ${user.maxRank} (${user.maxRating} max rating)`,
              issuerOrEvent: "Codeforces",
              type: "competition",
              awardedAt: null,
              credentialUrl: profileUrl,
              provenance: "provider",
              sourceUrl: profileUrl,
            },
          ]
        : [],
    };
  }

  async sync(account: ConnectedAccountRecord): Promise<{ bundle: NormalizedSyncBundle; recordsCount: number }> {
    const store = getStore();
    const profile = await this.fetchProfile(account);
    const activities = await this.fetchActivities(account);
    const bundle = await this.normalizeData(account, profile, activities);

    await store.upsertConnectedAccount(account.userId, {
      provider: "codeforces",
      externalUserId: String((profile as unknown as CodeforcesUser).handle),
      usernameOrUrl: String((profile as unknown as CodeforcesUser).handle),
      authMode: "public_handle",
      status: "connected",
      metadata: {
        profileUrl: `https://codeforces.com/profile/${String((profile as unknown as CodeforcesUser).handle)}`,
        rating: (profile as unknown as CodeforcesUser).rating ?? null,
        rank: (profile as unknown as CodeforcesUser).rank ?? "unrated",
      },
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    });

    return {
      bundle,
      recordsCount: 1 + bundle.skills.length + bundle.achievements.length,
    };
  }

  async disconnect(account: ConnectedAccountRecord): Promise<void> {
    await getStore().deleteConnectedAccount(account.userId, account.id);
  }

  getConnectionStatus(account: ConnectedAccountRecord | null): string {
    return account?.status ?? "disconnected";
  }
}
