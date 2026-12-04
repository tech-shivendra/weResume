import type { PlatformProvider } from "@nova/shared";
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

const DOMAIN_PATTERNS: Record<
  "leetcode" | "codechef" | "geeksforgeeks" | "hackerrank" | "unstop",
  RegExp
> = {
  leetcode: /^https?:\/\/(www\.)?leetcode\.com\/(u\/)?[A-Za-z0-9_.-]+\/?$/i,
  codechef: /^https?:\/\/(www\.)?codechef\.com\/users\/[A-Za-z0-9_.-]+\/?$/i,
  geeksforgeeks: /^https?:\/\/(www\.|auth\.)?geeksforgeeks\.org\/user\/[A-Za-z0-9_.-]+\/?$/i,
  hackerrank: /^https?:\/\/(www\.)?hackerrank\.com\/(profile\/)?[A-Za-z0-9_.-]+\/?$/i,
  unstop: /^https?:\/\/(www\.)?unstop\.com\/u\/[A-Za-z0-9_.-]+\/?$/i,
};

const PROFILE_URL_TEMPLATES: Record<
  "leetcode" | "codechef" | "geeksforgeeks" | "hackerrank" | "unstop",
  (handle: string) => string
> = {
  leetcode: (h) => `https://leetcode.com/u/${h}`,
  codechef: (h) => `https://www.codechef.com/users/${h}`,
  geeksforgeeks: (h) => `https://www.geeksforgeeks.org/user/${h}`,
  hackerrank: (h) => `https://www.hackerrank.com/profile/${h}`,
  unstop: (h) => `https://unstop.com/u/${h}`,
};

function normalizeHandleOrUrl(
  provider: "leetcode" | "codechef" | "geeksforgeeks" | "hackerrank" | "unstop",
  input?: string,
): string {
  const trimmed = input?.trim() ?? "";
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[A-Za-z0-9_.-]{2,48}$/.test(trimmed)) {
    return PROFILE_URL_TEMPLATES[provider](trimmed);
  }
  return trimmed;
}

/**
 * Compliant connector for platforms without unrestricted public OAuth APIs.
 * Validates the user-provided profile URL and normalizes explicitly user-confirmed
 * statistics/certificates without scraping or fabricating metrics.
 */
export class VerifiedUrlPlatformConnector implements PlatformConnector {
  readonly descriptor;
  private provider: "leetcode" | "codechef" | "geeksforgeeks" | "hackerrank" | "unstop";

  constructor(provider: "leetcode" | "codechef" | "geeksforgeeks" | "hackerrank" | "unstop") {
    this.provider = provider;
    this.descriptor = PLATFORM_DESCRIPTORS[provider];
  }

  async connect(input: ConnectInitInput): Promise<ConnectInitResult> {
    const rawUrl = normalizeHandleOrUrl(this.provider, input.handleOrUrl);
    if (!rawUrl || !DOMAIN_PATTERNS[this.provider].test(rawUrl)) {
      throw new AppError(
        400,
        `Please enter a valid ${this.descriptor.displayName} profile URL (e.g. ${this.descriptor.inputPlaceholder}).`,
      );
    }

    const store = getStore();
    const hasStats = Boolean(
      input.manualStats &&
        (input.manualStats.solvedCount !== undefined ||
          input.manualStats.rating !== undefined ||
          (Array.isArray(input.manualStats.certificates) && input.manualStats.certificates.length > 0) ||
          (Array.isArray(input.manualStats.competitions) && input.manualStats.competitions.length > 0)),
    );

    const account = await store.upsertConnectedAccount(input.userId, {
      provider: this.provider,
      usernameOrUrl: rawUrl,
      authMode: hasStats ? "manual_verified" : "profile_url",
      // Never mark as fully connected merely because a URL was typed if no stats/verification exist yet;
      // mark 'connected' for confirmed profile_url + stats or 'pending' verification notice otherwise.
      status: hasStats ? "connected" : "pending",
      scopes: ["profile_url"],
      metadata: {
        profileUrl: rawUrl,
        manualStats: input.manualStats ?? {},
        officialApiAvailable: false,
      },
      lastSyncedAt: hasStats ? new Date().toISOString() : null,
      lastError: null,
    });

    return {
      requiresRedirect: false,
      account,
      triggerImmediateSync: hasStats,
    };
  }

  async authorize(): Promise<ConnectedAccountRecord> {
    throw new AppError(400, `${this.descriptor.displayName} does not offer public third-party OAuth.`);
  }

  async fetchProfile(account: ConnectedAccountRecord): Promise<Record<string, unknown>> {
    return {
      profileUrl: account.usernameOrUrl,
      ...(account.metadata ?? {}),
    };
  }

  async fetchActivities(account: ConnectedAccountRecord): Promise<Record<string, unknown>> {
    return (account.metadata?.manualStats as Record<string, unknown> | undefined) ?? {};
  }

  async normalizeData(
    account: ConnectedAccountRecord,
    _rawProfile: Record<string, unknown>,
    rawActivities: Record<string, unknown>,
  ): Promise<NormalizedSyncBundle> {
    const sourceUrl = account.usernameOrUrl ?? "";
    const solvedCount = typeof rawActivities.solvedCount === "number" ? rawActivities.solvedCount : undefined;
    const rating = typeof rawActivities.rating === "number" ? rawActivities.rating : undefined;
    const rankOrTier = typeof rawActivities.rankOrTier === "string" ? rawActivities.rankOrTier : undefined;
    const badges = Array.isArray(rawActivities.badges) ? (rawActivities.badges as string[]) : [];
    const certificates = Array.isArray(rawActivities.certificates)
      ? (rawActivities.certificates as Array<{ title: string; url?: string }>)
      : [];
    const competitions = Array.isArray(rawActivities.competitions)
      ? (rawActivities.competitions as Array<{ title: string; achievement?: string; url?: string }>)
      : [];

    const achievements: NormalizedSyncBundle["achievements"] = [
      ...certificates.map((c) => ({
        title: c.title,
        issuerOrEvent: this.descriptor.displayName,
        type: "certification" as const,
        awardedAt: null,
        credentialUrl: c.url ?? sourceUrl,
        provenance: "user" as const,
        sourceUrl: c.url ?? sourceUrl,
      })),
      ...competitions.map((comp) => ({
        title: comp.achievement ? `${comp.title} — ${comp.achievement}` : comp.title,
        issuerOrEvent: this.descriptor.displayName,
        type: "competition" as const,
        awardedAt: null,
        credentialUrl: comp.url ?? sourceUrl,
        provenance: "user" as const,
        sourceUrl: comp.url ?? sourceUrl,
      })),
    ];

    const skills: NormalizedSyncBundle["skills"] = [];
    if (solvedCount && solvedCount > 0) {
      skills.push({
        name: "Data Structures",
        level: solvedCount >= 100 ? "strong" : "developing",
        evidenceCount: Math.max(1, Math.floor(solvedCount / 50)),
        provenance: "user",
        sourceUrl,
      });
    }

    return {
      projects: [],
      skills,
      codingStats:
        solvedCount !== undefined || rating !== undefined || rankOrTier || badges.length > 0
          ? {
              handle: sourceUrl,
              sourceUrl,
              metrics: {
                ...(solvedCount !== undefined ? { solvedProblems: solvedCount } : {}),
                ...(rating !== undefined ? { rating } : {}),
                ...(rankOrTier ? { rankOrTier } : {}),
                ...(badges.length > 0 ? { badges } : {}),
                selfReported: true,
              },
            }
          : undefined,
      achievements,
    };
  }

  async sync(account: ConnectedAccountRecord): Promise<{ bundle: NormalizedSyncBundle; recordsCount: number }> {
    const rawProfile = await this.fetchProfile(account);
    const rawActivities = await this.fetchActivities(account);
    const bundle = await this.normalizeData(account, rawProfile, rawActivities);
    const recordsCount =
      (bundle.codingStats ? 1 : 0) + bundle.skills.length + bundle.achievements.length;

    await getStore().upsertConnectedAccount(account.userId, {
      provider: this.provider as PlatformProvider,
      authMode: account.authMode,
      status: recordsCount > 0 ? "connected" : "pending",
      lastSyncedAt: recordsCount > 0 ? new Date().toISOString() : null,
      lastError: null,
    });

    return { bundle, recordsCount };
  }

  async disconnect(account: ConnectedAccountRecord): Promise<void> {
    await getStore().deleteConnectedAccount(account.userId, account.id);
  }

  getConnectionStatus(account: ConnectedAccountRecord | null): string {
    return account?.status ?? "disconnected";
  }
}
