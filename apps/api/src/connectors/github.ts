import { env } from "../config/env.js";
import { getStore } from "../db/index.js";
import type { ConnectedAccountRecord } from "../db/types.js";
import { decryptSecret, encryptSecret, generateOAuthState, generatePkcePair } from "../lib/crypto.js";
import { githubRestGet } from "../lib/githubApi.js";
import { AppError } from "../middleware/validate.js";
import {
  PLATFORM_DESCRIPTORS,
  type ConnectInitInput,
  type ConnectInitResult,
  type NormalizedSyncBundle,
  type PlatformConnector,
} from "./types.js";

interface GitHubUser {
  id: number;
  login: string;
  name?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  html_url: string;
  public_repos: number;
  followers: number;
}

interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  homepage: string | null;
  language: string | null;
  topics?: string[];
  stargazers_count: number;
  fork: boolean;
  updated_at: string;
}

export class GitHubConnector implements PlatformConnector {
  readonly descriptor = PLATFORM_DESCRIPTORS.github;

  async connect(input: ConnectInitInput): Promise<ConnectInitResult> {
    const store = getStore();
    const adminSettings = await store.getAdminSettings();
    const allowPrivate =
      Boolean(input.includePrivateRepos) && adminSettings.featureFlags.githubPrivateRepos !== false;
    const requestedScopes = allowPrivate ? ["read:user", "repo"] : ["read:user"];

    if (env.githubClientId && env.githubClientSecret && input.authMode !== "public_handle") {
      const state = generateOAuthState();
      const { codeVerifier, codeChallenge } = generatePkcePair();
      await store.saveOAuthState({
        state,
        userId: input.userId,
        provider: "github",
        codeVerifier,
        redirectTo: input.redirectTo ?? null,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });

      const account = await store.upsertConnectedAccount(input.userId, {
        provider: "github",
        authMode: "oauth",
        status: "pending",
        syncState: "connected",
        scopes: requestedScopes,
      });

      const url = new URL("https://github.com/login/oauth/authorize");
      url.searchParams.set("client_id", env.githubClientId);
      url.searchParams.set("redirect_uri", env.githubRedirectUri);
      url.searchParams.set("scope", requestedScopes.join(" "));
      url.searchParams.set("state", state);
      url.searchParams.set("code_challenge", codeChallenge);
      url.searchParams.set("code_challenge_method", "S256");

      return {
        requiresRedirect: true,
        authorizationUrl: url.toString(),
        account,
        triggerImmediateSync: false,
      };
    }

    // If OAuth app credentials aren't configured yet, allow validated GitHub public API username lookup
    // (validates against api.github.com before marking connected — never trusts raw input blindly)
    const rawHandle = input.handleOrUrl?.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\/.*$/, "");
    if (!rawHandle) {
      throw new AppError(
        400,
        "GitHub OAuth is not configured on this server yet. Provide your GitHub username or configure GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.",
        "GITHUB_OAUTH_UNCONFIGURED",
      );
    }

    const account = await store.upsertConnectedAccount(input.userId, {
      provider: "github",
      usernameOrUrl: rawHandle,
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

  async authorize(params: {
    code: string;
    state: string;
    codeVerifier: string;
    userId: string;
  }): Promise<ConnectedAccountRecord> {
    if (!env.githubClientId || !env.githubClientSecret) {
      throw new AppError(500, "GitHub OAuth is not configured on the backend.");
    }

    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: env.githubClientId,
        client_secret: env.githubClientSecret,
        code: params.code,
        redirect_uri: env.githubRedirectUri,
        code_verifier: params.codeVerifier,
      }),
    });

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      token_type?: string;
      scope?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new AppError(
        400,
        tokenJson.error_description || tokenJson.error || "GitHub authorization exchange failed.",
      );
    }

    const store = getStore();
    const user = await this.fetchProfile(
      {
        id: "",
        userId: params.userId,
        provider: "github",
        externalUserId: null,
        usernameOrUrl: null,
        authMode: "oauth",
        status: "pending",
        scopes: [],
        metadata: {},
        lastSyncedAt: null,
        lastError: null,
        createdAt: "",
        updatedAt: "",
      },
      tokenJson.access_token,
    ) as unknown as GitHubUser;

    const account = await store.upsertConnectedAccount(params.userId, {
      provider: "github",
      externalUserId: String(user.id),
      usernameOrUrl: user.login,
      authMode: "oauth",
      status: "connected",
      scopes: (tokenJson.scope ?? "read:user").split(",").map((s) => s.trim()).filter(Boolean),
      metadata: {
        profileUrl: user.html_url,
        publicRepos: user.public_repos,
        followers: user.followers,
      },
      lastError: null,
    });

    const encrypted = encryptSecret(tokenJson.access_token);
    await store.saveEncryptedCredential(params.userId, account.id, {
      ...encrypted,
      tokenType: tokenJson.token_type ?? "Bearer",
    });

    return account;
  }

  private async githubFetch<T>(url: string, accessToken?: string): Promise<T> {
    const { data } = await githubRestGet<T>(url, accessToken);
    return data;
  }

  async fetchProfile(account: ConnectedAccountRecord, accessToken?: string): Promise<Record<string, unknown>> {
    if (accessToken) {
      return this.githubFetch<Record<string, unknown>>("https://api.github.com/user", accessToken);
    }
    if (!account.usernameOrUrl?.trim()) {
      throw new AppError(
        400,
        "GitHub handle is missing. Enter your GitHub username or connect with GitHub OAuth.",
        "GITHUB_HANDLE_MISSING",
      );
    }
    return this.githubFetch<Record<string, unknown>>(
      `https://api.github.com/users/${encodeURIComponent(account.usernameOrUrl.trim())}`,
    );
  }

  async fetchActivities(account: ConnectedAccountRecord, accessToken?: string): Promise<Record<string, unknown>> {
    if (!accessToken && !account.usernameOrUrl?.trim()) {
      throw new AppError(
        400,
        "GitHub handle is missing. Enter your GitHub username or connect with GitHub OAuth.",
        "GITHUB_HANDLE_MISSING",
      );
    }

    const allRepos: GitHubRepo[] = [];
    const includePrivate = account.scopes.some((s) => s === "repo" || s === "read:repo");

    for (let page = 1; page <= 3; page += 1) {
      const reposUrl = accessToken
        ? `https://api.github.com/user/repos?sort=updated&per_page=100&page=${page}&affiliation=owner,collaborator,organization_member`
        : `https://api.github.com/users/${encodeURIComponent(account.usernameOrUrl?.trim() ?? "")}/repos?sort=updated&per_page=100&page=${page}&type=owner`;

      const pageRepos = await this.githubFetch<GitHubRepo[]>(reposUrl, accessToken);
      if (!Array.isArray(pageRepos) || pageRepos.length === 0) break;
      for (const r of pageRepos) {
        if ((r as GitHubRepo & { private?: boolean }).private && !includePrivate) continue;
        allRepos.push(r);
      }
      if (pageRepos.length < 100) break;
    }

    return { repos: allRepos };
  }

  async normalizeData(
    account: ConnectedAccountRecord,
    rawProfile: Record<string, unknown>,
    rawActivities: Record<string, unknown>,
  ): Promise<NormalizedSyncBundle> {
    const user = rawProfile as unknown as GitHubUser;
    const repos = ((rawActivities.repos as GitHubRepo[] | undefined) ?? []).filter((r) => !r.fork);

    const langCounts = new Map<string, number>();
    for (const r of repos) {
      if (r.language) {
        langCounts.set(r.language, (langCounts.get(r.language) ?? 0) + 1);
      }
      for (const topic of r.topics ?? []) {
        if (topic.length <= 32) {
          langCounts.set(topic, (langCounts.get(topic) ?? 0) + 1);
        }
      }
    }

    const projects = repos.slice(0, 12).map((r) => {
      const stack = Array.from(
        new Set([r.language, ...(r.topics ?? []).slice(0, 4)].filter((x): x is string => Boolean(x))),
      );
      return {
        externalId: `github:repo:${r.id}`,
        fullName: r.full_name,
        title: r.name,
        description: r.description?.trim() || `${(r as GitHubRepo & { private?: boolean }).private ? "Private" : "Public"} GitHub repository (${r.full_name}).`,
        techStack: stack,
        repoUrl: r.html_url,
        liveUrl: r.homepage && r.homepage.startsWith("http") ? r.homepage : null,
        stars: r.stargazers_count ?? 0,
        visibility: (r as GitHubRepo & { private?: boolean }).private ? ("private" as const) : ("public" as const),
        provenance: "provider" as const,
        sourceUrl: r.html_url,
      };
    });

    const skills = Array.from(langCounts.entries()).map(([name, count]) => ({
      name,
      level: (count >= 3 ? "strong" : "developing") as "strong" | "developing",
      evidenceCount: count,
      provenance: "provider" as const,
      sourceUrl: user.html_url || `https://github.com/${account.usernameOrUrl ?? ""}`,
    }));

    return {
      headline: user.bio ? user.bio.slice(0, 160) : undefined,
      projects,
      skills,
      codingStats: {
        handle: user.login,
        sourceUrl: user.html_url,
        metrics: {
          publicRepos: user.public_repos ?? repos.length,
          nonForkRepos: repos.length,
          totalStars: repos.reduce((sum, r) => sum + (r.stargazers_count ?? 0), 0),
          followers: user.followers ?? 0,
        },
      },
      achievements: [],
    };
  }

  async sync(account: ConnectedAccountRecord): Promise<{ bundle: NormalizedSyncBundle; recordsCount: number }> {
    const store = getStore();
    let accessToken: string | undefined;
    if (account.authMode === "oauth") {
      const cred = await store.getEncryptedCredential(account.userId, account.id);
      if (!cred) {
        await store.upsertConnectedAccount(account.userId, {
          provider: "github",
          externalUserId: account.externalUserId,
          usernameOrUrl: account.usernameOrUrl,
          authMode: account.authMode,
          status: "needs_attention",
          syncState: "permission_required",
          scopes: account.scopes,
          metadata: account.metadata,
          lastSyncedAt: account.lastSyncedAt,
          lastError: "Missing OAuth token. Please reconnect GitHub.",
        });
        throw new AppError(401, "Missing GitHub credentials. Reconnect required.", "PROVIDER_AUTH_EXPIRED");
      }
      try {
        accessToken = decryptSecret({
          ciphertext: cred.ciphertext,
          iv: cred.iv,
          authTag: cred.authTag,
        });
      } catch {
        await store.upsertConnectedAccount(account.userId, {
          provider: "github",
          externalUserId: account.externalUserId,
          usernameOrUrl: account.usernameOrUrl,
          authMode: account.authMode,
          status: "needs_attention",
          syncState: "permission_required",
          scopes: account.scopes,
          metadata: account.metadata,
          lastSyncedAt: account.lastSyncedAt,
          lastError: "Unable to decrypt GitHub OAuth credentials. Please reconnect GitHub.",
        });
        throw new AppError(401, "GitHub credentials require reconnection.", "PROVIDER_AUTH_EXPIRED");
      }
    } else if (!account.usernameOrUrl?.trim()) {
      throw new AppError(
        400,
        "GitHub handle is missing. Enter your GitHub username or connect with GitHub OAuth.",
        "GITHUB_HANDLE_MISSING",
      );
    }

    const profile = await this.fetchProfile(account, accessToken);
    const resolvedLogin = String((profile as unknown as GitHubUser).login || account.usernameOrUrl || "").trim();
    const activities = await this.fetchActivities(
      { ...account, usernameOrUrl: resolvedLogin },
      accessToken,
    );
    const bundle = await this.normalizeData(account, profile, activities);

    await store.upsertConnectedAccount(account.userId, {
      provider: "github",
      externalUserId: String((profile as unknown as GitHubUser).id),
      usernameOrUrl: resolvedLogin,
      authMode: account.authMode,
      status: "connected",
      syncState: "up_to_date",
      scopes: account.scopes,
      metadata: {
        profileUrl: (profile as unknown as GitHubUser).html_url,
        publicRepos: (profile as unknown as GitHubUser).public_repos,
        followers: (profile as unknown as GitHubUser).followers,
      },
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    });

    return { bundle, recordsCount: bundle.projects.length + bundle.skills.length };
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
