import { env } from "../config/env.js";
import { getStore } from "../db/index.js";
import type { ConnectedAccountRecord } from "../db/types.js";
import { decryptSecret, encryptSecret, generateOAuthState, generatePkcePair } from "../lib/crypto.js";
import { AppError } from "../middleware/validate.js";
import {
  PLATFORM_DESCRIPTORS,
  type ConnectInitInput,
  type ConnectInitResult,
  type NormalizedSyncBundle,
  type PlatformConnector,
} from "./types.js";

export class LinkedInConnector implements PlatformConnector {
  readonly descriptor = PLATFORM_DESCRIPTORS.linkedin;

  async connect(input: ConnectInitInput): Promise<ConnectInitResult> {
    const store = getStore();

    if (env.linkedinClientId && env.linkedinClientSecret && input.authMode !== "profile_url") {
      const state = generateOAuthState();
      const { codeVerifier } = generatePkcePair();
      await store.saveOAuthState({
        state,
        userId: input.userId,
        provider: "linkedin",
        codeVerifier,
        redirectTo: input.redirectTo ?? null,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });

      const account = await store.upsertConnectedAccount(input.userId, {
        provider: "linkedin",
        authMode: "oauth",
        status: "pending",
        scopes: ["openid", "profile", "email"],
      });

      const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", env.linkedinClientId);
      url.searchParams.set("redirect_uri", env.linkedinRedirectUri);
      url.searchParams.set("scope", "openid profile email");
      url.searchParams.set("state", state);

      return {
        requiresRedirect: true,
        authorizationUrl: url.toString(),
        account,
        triggerImmediateSync: false,
      };
    }

    // Separate capability: if OAuth isn't configured or user submits LinkedIn profile URL,
    // validate URL format and store as profile_url (never pretends to be full-profile API sync)
    const urlStr = input.handleOrUrl?.trim();
    if (!urlStr || !/^https:\/\/(www\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+\/?$/i.test(urlStr)) {
      throw new AppError(
        400,
        "Provide a valid LinkedIn profile URL (https://linkedin.com/in/your-handle) or configure LinkedIn OIDC credentials.",
      );
    }

    const account = await store.upsertConnectedAccount(input.userId, {
      provider: "linkedin",
      usernameOrUrl: urlStr,
      authMode: "profile_url",
      status: "connected",
      scopes: ["profile_url"],
      metadata: {
        profileUrl: urlStr,
        note: "LinkedIn URL linked. Full experience requires user confirmation or LinkedIn data export.",
      },
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    });

    return {
      requiresRedirect: false,
      account,
      triggerImmediateSync: false,
    };
  }

  async authorize(params: { code: string; state: string; codeVerifier: string; userId: string }): Promise<ConnectedAccountRecord> {
    if (!env.linkedinClientId || !env.linkedinClientSecret) {
      throw new AppError(500, "LinkedIn OIDC is not configured on this backend.");
    }

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: params.code,
      redirect_uri: env.linkedinRedirectUri,
      client_id: env.linkedinClientId,
      client_secret: env.linkedinClientSecret,
    });

    const tokenRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new AppError(400, tokenJson.error_description || tokenJson.error || "LinkedIn token exchange failed.");
    }

    const store = getStore();
    const userInfo = await this.fetchProfile(
      {
        id: "",
        userId: params.userId,
        provider: "linkedin",
        externalUserId: null,
        usernameOrUrl: null,
        authMode: "oauth",
        status: "pending",
        scopes: ["openid", "profile", "email"],
        metadata: {},
        lastSyncedAt: null,
        lastError: null,
        createdAt: "",
        updatedAt: "",
      },
      tokenJson.access_token,
    );

    const account = await store.upsertConnectedAccount(params.userId, {
      provider: "linkedin",
      externalUserId: String(userInfo.sub ?? ""),
      usernameOrUrl: String(userInfo.name ?? userInfo.email ?? "LinkedIn Member"),
      authMode: "oauth",
      status: "connected",
      scopes: ["openid", "profile", "email"],
      metadata: {
        name: userInfo.name ?? null,
        email: userInfo.email ?? null,
        picture: userInfo.picture ?? null,
        identityOnly: true,
      },
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    });

    const encrypted = encryptSecret(tokenJson.access_token);
    await store.saveEncryptedCredential(params.userId, account.id, {
      ...encrypted,
      expiresAt: tokenJson.expires_in ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString() : null,
    });

    // Update avatar/name if granted and not yet set
    const profile = await store.getProfile(params.userId);
    if (profile) {
      await store.updateProfile(params.userId, {
        fullName: profile.fullName || (typeof userInfo.name === "string" ? userInfo.name : null),
        avatarUrl: profile.avatarUrl || (typeof userInfo.picture === "string" ? userInfo.picture : null),
      });
    }

    return account;
  }

  async fetchProfile(account: ConnectedAccountRecord, accessToken?: string): Promise<Record<string, unknown>> {
    if (!accessToken) {
      return {
        profileUrl: account.usernameOrUrl,
        ...(account.metadata ?? {}),
      };
    }
    const res = await fetch("https://api.linkedin.com/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.status === 401) {
      throw new AppError(401, "LinkedIn authorization expired. Please reconnect.", "PROVIDER_AUTH_EXPIRED");
    }
    if (!res.ok) {
      throw new AppError(502, `LinkedIn userinfo returned status ${res.status}.`);
    }
    return (await res.json()) as Record<string, unknown>;
  }

  async fetchActivities(): Promise<Record<string, unknown>> {
    // Standard LinkedIn OIDC does not grant work-history export without Partner API approval.
    return {};
  }

  async normalizeData(): Promise<NormalizedSyncBundle> {
    return { projects: [], skills: [], achievements: [] };
  }

  async sync(account: ConnectedAccountRecord): Promise<{ bundle: NormalizedSyncBundle; recordsCount: number }> {
    const store = getStore();
    if (account.authMode === "oauth") {
      const cred = await store.getEncryptedCredential(account.userId, account.id);
      if (!cred) {
        throw new AppError(401, "Missing LinkedIn token. Reconnect required.", "PROVIDER_AUTH_EXPIRED");
      }
      const token = decryptSecret({ ciphertext: cred.ciphertext, iv: cred.iv, authTag: cred.authTag });
      const profile = await this.fetchProfile(account, token);
      await store.upsertConnectedAccount(account.userId, {
        provider: "linkedin",
        authMode: "oauth",
        status: "connected",
        metadata: { ...account.metadata, ...profile, identityOnly: true },
        lastSyncedAt: new Date().toISOString(),
        lastError: null,
      });
    }
    return { bundle: { projects: [], skills: [], achievements: [] }, recordsCount: 0 };
  }

  async disconnect(account: ConnectedAccountRecord): Promise<void> {
    const store = getStore();
    await store.deleteEncryptedCredential(account.userId, account.id);
    await store.deleteConnectedAccount(account.userId, account.id);
  }

  getConnectionStatus(account: ConnectedAccountRecord | null): string {
    return account?.status ?? "disconnected";
  }
}
