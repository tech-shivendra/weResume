import type {
  CentralizedRecordCategory,
  ExtendedPlatformProvider,
  PlatformProvider,
  SyncLifecycleState,
} from "@nova/shared";
import { getStore } from "../db/index.js";
import type { ConnectedAccountRecord } from "../db/types.js";
import { decryptSecret, encryptSecret } from "../lib/crypto.js";
import { AppError } from "../middleware/validate.js";
import type { NormalizedSyncBundle, PlatformConnector } from "./types.js";

export type IntegrationProvider = PlatformConnector & {
  revokeRemoteToken?: (accessToken: string) => Promise<void>;
};

export interface RoadmapPlatformDescriptor {
  provider: ExtendedPlatformProvider;
  displayName: string;
  shortCode: string;
  badgeColor: string;
  badgeTextColor: string;
  availability: "active" | "coming_soon";
  officialApiStatus: string;
  requiredScopes: string[];
  restrictionNotes: string;
}

export const COMING_SOON_PLATFORM_DESCRIPTORS: RoadmapPlatformDescriptor[] = [
  {
    provider: "figma",
    displayName: "Figma",
    shortCode: "FG",
    badgeColor: "#1e1e1e",
    badgeTextColor: "#ffffff",
    availability: "coming_soon",
    officialApiStatus: "Official REST API & OAuth 2.0 available",
    requiredScopes: ["current_user:read", "file_content:read"],
    restrictionNotes: "Pending Figma app review & OAuth client credentials.",
  },
  {
    provider: "google_drive",
    displayName: "Google Drive",
    shortCode: "GD",
    badgeColor: "#1a73e8",
    badgeTextColor: "#ffffff",
    availability: "coming_soon",
    officialApiStatus: "Google Drive API v3 (OAuth 2.0 verification required)",
    requiredScopes: ["https://www.googleapis.com/auth/drive.readonly"],
    restrictionNotes: "Restricted scope requires Google Trust & Safety CASA verification.",
  },
  {
    provider: "kaggle",
    displayName: "Kaggle",
    shortCode: "KG",
    badgeColor: "#20beff",
    badgeTextColor: "#17202a",
    availability: "coming_soon",
    officialApiStatus: "No public third-party OAuth; API keys only",
    requiredScopes: ["public_competitions", "datasets_read"],
    restrictionNotes: "Planned read-only competition/notebook export importer.",
  },
  {
    provider: "gitlab",
    displayName: "GitLab",
    shortCode: "GL",
    badgeColor: "#fc6d26",
    badgeTextColor: "#ffffff",
    availability: "coming_soon",
    officialApiStatus: "Official GitLab OAuth 2.0 & REST/GraphQL API",
    requiredScopes: ["read_user", "read_api", "read_repository"],
    restrictionNotes: "Coming soon for repository intelligence alongside GitHub.",
  },
  {
    provider: "stackoverflow",
    displayName: "Stack Overflow",
    shortCode: "SO",
    badgeColor: "#f48024",
    badgeTextColor: "#ffffff",
    availability: "coming_soon",
    officialApiStatus: "Stack Exchange API v2.3 available",
    requiredScopes: ["no_expiry"],
    restrictionNotes: "Planned import of top-voted technical answers, reputation, and tags.",
  },
];

export class TokenManager {
  async saveAccessToken(
    userId: string,
    connectedAccountId: string,
    token: string,
    options?: { tokenType?: string; expiresAt?: string | null },
  ): Promise<void> {
    const encrypted = encryptSecret(token);
    await getStore().saveEncryptedCredential(userId, connectedAccountId, {
      ...encrypted,
      tokenType: options?.tokenType ?? "Bearer",
      expiresAt: options?.expiresAt ?? null,
    });
  }

  async getAccessToken(userId: string, connectedAccountId: string): Promise<string | null> {
    const cred = await getStore().getEncryptedCredential(userId, connectedAccountId);
    if (!cred) return null;
    if (cred.expiresAt && new Date(cred.expiresAt).getTime() < Date.now()) {
      return null;
    }
    try {
      return decryptSecret({
        ciphertext: cred.ciphertext,
        iv: cred.iv,
        authTag: cred.authTag,
      });
    } catch {
      // Do not delete encrypted credentials on transient key/cipher mismatch; require explicit recovery.
      return null;
    }
  }

  async revokeAndDelete(
    account: ConnectedAccountRecord,
    remoteRevoker?: (token: string) => Promise<void>,
  ): Promise<void> {
    if (remoteRevoker) {
      const token = await this.getAccessToken(account.userId, account.id).catch(() => null);
      if (token) {
        await remoteRevoker(token).catch(() => {});
      }
    }
    await getStore().deleteEncryptedCredential(account.userId, account.id);
  }
}

export class DataNormalizer {
  async normalizeBundleToCareerRecords(
    userId: string,
    provider: string,
    bundle: NormalizedSyncBundle,
  ): Promise<{ syncedCount: number; conflictCount: number }> {
    const store = getStore();
    let syncedCount = 0;
    let conflictCount = 0;

    const recordUpdate = async (
      category: CentralizedRecordCategory,
      title: string,
      description: string,
      sourceUrl: string | null,
      externalRecordId: string | null,
      evidence: string[],
      confidence: number,
    ) => {
      const res = await store.upsertCareerRecord(userId, {
        category,
        title,
        description,
        sourcePlatform: provider,
        sourceUrl,
        externalRecordId,
        evidence,
        confidence,
        verificationStatus:
          provider === "github" || provider === "codeforces" || provider === "linkedin"
            ? "verified"
            : "user_confirmed",
        userApproved: true,
      });
      syncedCount += 1;
      if (res.conflictDetected) conflictCount += 1;
    };

    for (const p of bundle.projects) {
      await recordUpdate(
        "project",
        p.title,
        `${p.description}${p.techStack.length > 0 ? ` [${p.techStack.join(", ")}]` : ""}`,
        p.sourceUrl,
        p.externalId,
        [p.repoUrl, p.liveUrl, ...p.techStack].filter((x): x is string => Boolean(x)),
        0.92,
      );
    }

    for (const sk of bundle.skills) {
      await recordUpdate(
        "technical_skill",
        sk.name,
        `${sk.level} proficiency supported by ${sk.evidenceCount} verified evidence item(s) on ${provider}.`,
        sk.sourceUrl,
        `skill:${provider}:${sk.name.toLowerCase()}`,
        [sk.sourceUrl],
        sk.level === "strong" ? 0.92 : 0.8,
      );
    }

    if (bundle.codingStats) {
      await recordUpdate(
        "coding_performance",
        `${provider.toUpperCase()} (${bundle.codingStats.handle})`,
        JSON.stringify(bundle.codingStats.metrics),
        bundle.codingStats.sourceUrl,
        `stat:${provider}:${bundle.codingStats.handle}`,
        [bundle.codingStats.sourceUrl],
        provider === "github" || provider === "codeforces" ? 0.95 : 0.78,
      );
    }

    for (const ach of bundle.achievements) {
      await recordUpdate(
        ach.type === "certification" ? "certification" : "achievement",
        ach.title,
        ach.issuerOrEvent ?? "",
        ach.credentialUrl ?? ach.sourceUrl,
        `ach:${provider}:${ach.title.toLowerCase()}`,
        [ach.sourceUrl],
        0.88,
      );
    }

    return { syncedCount, conflictCount };
  }
}

export class IntegrationRegistry {
  constructor(private readonly providers: Record<PlatformProvider, IntegrationProvider>) {}

  get(provider: string): IntegrationProvider {
    if (COMING_SOON_PLATFORM_DESCRIPTORS.some((p) => p.provider === provider)) {
      throw new AppError(
        501,
        `${provider} integration is marked Coming Soon while official API access / approval is pending.`,
        "INTEGRATION_COMING_SOON",
      );
    }
    if (!(provider in this.providers)) {
      throw new AppError(404, `Unsupported platform provider: ${provider}`, "UNSUPPORTED_PROVIDER");
    }
    return this.providers[provider as PlatformProvider];
  }

  listComingSoon(): RoadmapPlatformDescriptor[] {
    return COMING_SOON_PLATFORM_DESCRIPTORS;
  }
}

export class IntegrationManager {
  constructor(
    private readonly registry: IntegrationRegistry,
    private readonly tokenManager: TokenManager,
  ) {}

  async ensureProviderEnabled(provider: string): Promise<void> {
    const settings = await getStore().getAdminSettings();
    const enabled = settings.enabledProviders[provider];
    if (enabled === false) {
      throw new AppError(
        403,
        `${provider.toUpperCase()} integration has been temporarily disabled by your workspace administrator.`,
        "PROVIDER_DISABLED_BY_ADMIN",
      );
    }
  }

  async disconnectAndDelete(account: ConnectedAccountRecord): Promise<void> {
    const adapter = this.registry.get(account.provider);
    await this.tokenManager.revokeAndDelete(account, adapter.revokeRemoteToken);
    await adapter.disconnect(account);
    await getStore().deleteKnowledgeNodesByPlatform(account.userId, account.provider);
  }
}

export class SyncManager {
  async updateLifecycleState(
    account: ConnectedAccountRecord,
    syncState: SyncLifecycleState,
    extra?: { cursorOrEtag?: string | null; lastError?: string | null; markSynced?: boolean },
  ): Promise<ConnectedAccountRecord> {
    const ts = extra?.markSynced ? new Date().toISOString() : undefined;
    return getStore().upsertConnectedAccount(account.userId, {
      provider: account.provider,
      externalUserId: account.externalUserId,
      usernameOrUrl: account.usernameOrUrl,
      authMode: account.authMode,
      status:
        syncState === "failed" || syncState === "permission_required"
          ? "needs_attention"
          : syncState === "disconnected"
            ? "disconnected"
            : "connected",
      syncState,
      ...(extra?.cursorOrEtag !== undefined ? { cursorOrEtag: extra.cursorOrEtag } : {}),
      ...(ts ? { lastIncrementalSyncAt: ts, lastSyncedAt: ts } : {}),
      ...(extra?.lastError !== undefined ? { lastError: extra.lastError } : {}),
    });
  }
}

export const tokenManager = new TokenManager();
export const dataNormalizer = new DataNormalizer();
export const syncManager = new SyncManager();
