import { env } from "../config/env.js";
import { getStore } from "../db/index.js";
import type { ConnectedAccountRecord } from "../db/types.js";
import {
  decryptSecret,
  encryptSecret,
  generateOAuthState,
  generateOidcNonce,
  generatePkcePair,
} from "../lib/crypto.js";
import {
  exchangeLinkedInAuthorizationCode,
  fetchLinkedInUserInfo,
  LINKEDIN_AUTH_URL,
  verifyLinkedInIdToken,
} from "../lib/linkedinOidc.js";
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
      const nonce = generateOidcNonce();
      const { codeVerifier } = generatePkcePair();
      await store.saveOAuthState({
        state,
        userId: input.userId,
        provider: "linkedin",
        codeVerifier,
        nonce,
        redirectTo: input.redirectTo ?? null,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });

      const account = await store.upsertConnectedAccount(input.userId, {
        provider: "linkedin",
        authMode: "oauth",
        status: "pending",
        scopes: ["openid", "profile", "email"],
      });

      const url = new URL(LINKEDIN_AUTH_URL);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", env.linkedinClientId);
      url.searchParams.set("redirect_uri", env.linkedinRedirectUri);
      url.searchParams.set("scope", "openid profile email");
      url.searchParams.set("state", state);
      url.searchParams.set("nonce", nonce);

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

  async authorize(params: {
    code: string;
    state: string;
    codeVerifier: string;
    nonce?: string | null;
    userId: string;
  }): Promise<ConnectedAccountRecord> {
    const tokenData = await exchangeLinkedInAuthorizationCode({
      code: params.code,
      redirectUri: env.linkedinRedirectUri,
    });

    const idClaims = tokenData.idToken
      ? await verifyLinkedInIdToken({
          idToken: tokenData.idToken,
          expectedNonce: params.nonce,
        })
      : null;

    const store = getStore();
    const userInfo = await fetchLinkedInUserInfo(tokenData.accessToken);
    if (idClaims && userInfo.sub && userInfo.sub !== idClaims.sub) {
      throw new AppError(401, "LinkedIn subject identifier mismatch.", "INVALID_ID_TOKEN");
    }

    const subjectId = idClaims?.sub ?? String(userInfo.sub ?? "");
    const resolvedName = userInfo.name ?? idClaims?.name ?? null;
    const resolvedEmail = userInfo.email ?? idClaims?.email ?? null;
    const resolvedPicture = userInfo.picture ?? idClaims?.picture ?? null;

    const account = await store.upsertConnectedAccount(params.userId, {
      provider: "linkedin",
      externalUserId: subjectId || null,
      usernameOrUrl: String(resolvedName ?? resolvedEmail ?? "LinkedIn Member"),
      authMode: "oauth",
      status: "connected",
      scopes: (tokenData.scope ?? "openid profile email").split(/\s+/).filter(Boolean),
      metadata: {
        name: resolvedName,
        email: resolvedEmail,
        emailVerified: userInfo.email_verified ?? idClaims?.email_verified ?? null,
        picture: resolvedPicture,
        oidcSubject: subjectId || null,
        oidcIssuer: idClaims?.iss ?? null,
        identityOnly: true,
        apiNotice:
          "LinkedIn Sign In with OpenID Connect grants identity only. Use PDF/Text Import for full career history.",
      },
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    });

    const encrypted = encryptSecret(tokenData.accessToken);
    await store.saveEncryptedCredential(params.userId, account.id, {
      ...encrypted,
      expiresAt: tokenData.expiresIn ? new Date(Date.now() + tokenData.expiresIn * 1000).toISOString() : null,
    });

    // Update avatar/name if granted and not yet set
    const profile = await store.getProfile(params.userId);
    if (profile) {
      await store.updateProfile(params.userId, {
        fullName: profile.fullName || (typeof resolvedName === "string" ? resolvedName : null),
        avatarUrl: profile.avatarUrl || (typeof resolvedPicture === "string" ? resolvedPicture : null),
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
