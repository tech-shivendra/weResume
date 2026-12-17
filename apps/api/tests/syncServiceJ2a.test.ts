import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getStore, setStoreForTesting } from "../src/db/index.js";
import { SqliteWeResumeStore } from "../src/db/sqliteStore.js";
import { encryptSecret } from "../src/lib/crypto.js";
import { GitHubRateLimitError, githubRestGet } from "../src/lib/githubApi.js";
import { AppError } from "../src/middleware/validate.js";
import {
  classifySyncFailure,
  enqueueSyncJob,
  executeSyncJob,
  syncAllConnectedAccounts,
} from "../src/services/syncService.js";

describe("Stage 8C-1 Phase J2-A — Backend Error Classification & Sync Eligibility", () => {
  beforeEach(() => {
    setStoreForTesting(new SqliteWeResumeStore(":memory:"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("classifies 401, permission 403, rate-limit 403/429, network failures, and arbitrary text explicitly", async () => {
    // 1. Explicit 401 via githubRestGet -> auth_required (PROVIDER_AUTH_EXPIRED)
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 }),
    );
    let err401: unknown;
    try {
      await githubRestGet("https://api.github.com/user", "bad-token");
    } catch (e) {
      err401 = e;
    }
    expect(err401).toBeInstanceOf(AppError);
    expect(classifySyncFailure(err401)).toEqual({
      kind: "auth_required",
      code: "PROVIDER_AUTH_EXPIRED",
      retryAfterSeconds: null,
    });

    // 2. Explicit permission 403 (not rate limit) -> auth_required (PROVIDER_PERMISSION_DENIED)
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Resource not accessible by integration" }), {
        status: 403,
        headers: { "x-ratelimit-remaining": "4999" },
      }),
    );
    let err403Perm: unknown;
    try {
      await githubRestGet("https://api.github.com/user/repos", "scoped-token");
    } catch (e) {
      err403Perm = e;
    }
    expect(classifySyncFailure(err403Perm)).toEqual({
      kind: "auth_required",
      code: "PROVIDER_PERMISSION_DENIED",
      retryAfterSeconds: null,
    });

    // 3. Rate-limit 403 -> rate_limited (NOT auth_required)
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
        status: 403,
        headers: { "x-ratelimit-remaining": "0", "retry-after": "45" },
      }),
    );
    let err403Rate: unknown;
    try {
      await githubRestGet("https://api.github.com/user", "ok-token");
    } catch (e) {
      err403Rate = e;
    }
    expect(err403Rate).toBeInstanceOf(GitHubRateLimitError);
    expect(classifySyncFailure(err403Rate)).toEqual({
      kind: "rate_limited",
      code: "GITHUB_RATE_LIMITED",
      retryAfterSeconds: 45,
    });

    // 4. HTTP 429 -> rate_limited (NOT auth_required)
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Too many requests" }), {
        status: 429,
        headers: { "retry-after": "30" },
      }),
    );
    let err429: unknown;
    try {
      await githubRestGet("https://api.github.com/user", "ok-token");
    } catch (e) {
      err429 = e;
    }
    expect(classifySyncFailure(err429)).toEqual({
      kind: "rate_limited",
      code: "GITHUB_RATE_LIMITED",
      retryAfterSeconds: 30,
    });

    // 5. DNS, Timeout, TLS (even with "expired"), and arbitrary "expired"/"reconnect" messages -> transient
    expect(classifySyncFailure(new Error("getaddrinfo ENOTFOUND api.github.com")).kind).toBe("transient");
    const abortErr = new Error("The operation timed out");
    abortErr.name = "AbortError";
    expect(classifySyncFailure(abortErr).kind).toBe("transient");
    expect(classifySyncFailure(new Error("TLS error: remote certificate expired")).kind).toBe("transient");
    expect(classifySyncFailure(new Error("Upstream session cache expired")).kind).toBe("transient");
    expect(classifySyncFailure(new Error("Transient socket hangup; please reconnect")).kind).toBe("transient");
  });

  it("keeps transient DNS/TLS/timeout failures non-auth across retry exhaustion and preserves cached data on 401", async () => {
    const store = getStore();
    const user = await store.createOrGetLocalUser("j2a-preserve@weresume.test", "Preserve User", null);
    const prevSyncedAt = "2026-12-14T16:45:08.391Z";

    const account = await store.upsertConnectedAccount(user.id, {
      provider: "github",
      externalUserId: "777",
      usernameOrUrl: "tech-shivendra",
      authMode: "oauth",
      status: "connected",
      syncState: "up_to_date",
      scopes: ["read:user", "repo"],
      lastSyncedAt: prevSyncedAt,
      lastError: null,
    });

    await store.saveEncryptedCredential(user.id, account.id, {
      ...encryptSecret("gho_mocked_token"),
      tokenType: "bearer",
    });

    await store.upsertProjectByExternalId(user.id, {
      title: "weResume",
      description: "Existing project",
      techStack: ["TypeScript"],
      repoUrl: "https://github.com/tech-shivendra/weResume",
      liveUrl: null,
      stars: 10,
      externalId: "github:repo:101",
      provenance: "provider",
      userApproved: true,
    });

    await store.upsertGitHubRepository(user.id, {
      externalId: "github:repo:101",
      fullName: "tech-shivendra/weResume",
      name: "weResume",
      description: "Existing repo",
      htmlUrl: "https://github.com/tech-shivendra/weResume",
      homepage: null,
      visibility: "private",
      primaryLanguage: "TypeScript",
      topics: ["react"],
      stars: 10,
      forks: 0,
      userRole: "owner",
      commitCount: 5,
      prCount: 1,
      repoCreatedAt: null,
      repoUpdatedAt: prevSyncedAt,
      lastAnalyzedAt: null,
      includedInProfile: true,
      includedInResume: true,
      analysisReport: null,
      fileTreeSummary: [],
      evidenceUrls: ["https://github.com/tech-shivendra/weResume"],
      userApproved: true,
    });

    // Transient TLS message containing "expired" & "reconnect" must retry and NEVER become permission_required
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error("TLS handshake error: intermediate certificate expired; reconnect socket"),
    );

    let transientJob = await store.createSyncJob(user.id, {
      connectedAccountId: account.id,
      provider: "github",
      idempotencyKey: "transient-tls-1",
    });
    transientJob = await executeSyncJob(transientJob);
    expect(transientJob.status).toBe("queued");
    expect(transientJob.attemptCount).toBe(1);

    transientJob = await executeSyncJob(transientJob);
    expect(transientJob.status).toBe("queued");
    expect(transientJob.attemptCount).toBe(2);

    transientJob = await executeSyncJob(transientJob);
    expect(transientJob.status).toBe("failed");
    expect(transientJob.attemptCount).toBe(3);

    const afterTransientAcc = await store.getConnectedAccount(user.id, account.id);
    expect(afterTransientAcc?.status).toBe("connected");
    expect(afterTransientAcc?.syncState).toBe("failed");
    expect(afterTransientAcc?.lastSyncedAt).toBe(prevSyncedAt);
    expect(await store.getEncryptedCredential(user.id, account.id)).not.toBeNull();
    expect(await store.listGitHubRepositories(user.id)).toHaveLength(1);
    expect(await store.listProjects(user.id)).toHaveLength(1);

    // Explicit 401 -> needs_attention + permission_required without deleting repos, projects, creds, or advancing timestamp
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 }),
    );
    const authFailJob = await enqueueSyncJob(user.id, account.id, "github", {
      runImmediately: true,
      idempotencyKey: "explicit-401-job",
    });
    expect(authFailJob.status).toBe("failed");
    expect(authFailJob.attemptCount).toBe(1);

    const after401Acc = await store.getConnectedAccount(user.id, account.id);
    expect(after401Acc?.status).toBe("needs_attention");
    expect(after401Acc?.syncState).toBe("permission_required");
    expect(after401Acc?.lastSyncedAt).toBe(prevSyncedAt);
    expect(await store.getEncryptedCredential(user.id, account.id)).not.toBeNull();
    expect(await store.listGitHubRepositories(user.id)).toHaveLength(1);
    expect(await store.listProjects(user.id)).toHaveLength(1);
  });

  it("skips LinkedIn, disconnected GitHub, and needs_attention GitHub while syncing eligible accounts", async () => {
    const store = getStore();

    // User 1: stale LinkedIn + needs_attention GitHub + eligible Codeforces
    const user1 = await store.createOrGetLocalUser("elig1@weresume.test", "Elig One", null);
    await store.upsertConnectedAccount(user1.id, {
      provider: "linkedin",
      externalUserId: "li-1",
      usernameOrUrl: "user@example.com",
      authMode: "oauth",
      status: "connected",
      syncState: "disconnected",
      lastSyncedAt: "2026-12-01T00:00:00.000Z",
    });
    const needsReauthGh = await store.upsertConnectedAccount(user1.id, {
      provider: "github",
      externalUserId: "gh-1",
      usernameOrUrl: "tech-shivendra",
      authMode: "oauth",
      status: "needs_attention",
      syncState: "permission_required",
      lastSyncedAt: "2026-12-14T16:45:08.391Z",
    });
    await store.upsertConnectedAccount(user1.id, {
      provider: "codeforces",
      externalUserId: "cf_handle",
      usernameOrUrl: "cf_handle",
      authMode: "public_handle",
      status: "connected",
      syncState: "up_to_date",
      lastSyncedAt: "2026-12-01T00:00:00.000Z",
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes("codeforces.com/api/user.info")) {
        return new Response(
          JSON.stringify({ status: "OK", result: [{ handle: "cf_handle", rating: 1500, rank: "specialist" }] }),
          { status: 200 },
        );
      }
      if (u.includes("codeforces.com/api/user.status")) {
        return new Response(
          JSON.stringify({
            status: "OK",
            result: [{ verdict: "OK", problem: { contestId: 100, index: "A", tags: ["dp"] } }],
          }),
          { status: 200 },
        );
      }
      if (u.includes("codeforces.com/api/user.rating")) {
        return new Response(JSON.stringify({ status: "OK", result: [] }), { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    });

    const res1 = await syncAllConnectedAccounts(user1.id, { onlyIfStaleMinutes: 10 });
    expect(res1.syncedProviders).toEqual(["codeforces"]);
    expect(res1.skippedProviders).toEqual(["github"]);

    const jobsUser1 = await store.listSyncJobs(user1.id, 20);
    expect(jobsUser1.map((j) => j.provider)).toEqual(["codeforces"]);
    expect(jobsUser1.some((j) => j.connectedAccountId === needsReauthGh.id)).toBe(false);
    expect(
      fetchSpy.mock.calls.some(([u]) => {
        const s = String(u);
        return s.includes("api.github.com") || s.includes("linkedin.com");
      }),
    ).toBe(false);

    // User 2: disconnected GitHub skipped + eligible public GitHub synced
    const user2 = await store.createOrGetLocalUser("elig2@weresume.test", "Elig Two", null);
    await store.upsertConnectedAccount(user2.id, {
      provider: "github",
      usernameOrUrl: "disabled-dev",
      authMode: "public_handle",
      status: "disconnected",
      syncState: "disconnected",
    });
    const res2Disconnected = await syncAllConnectedAccounts(user2.id);
    expect(res2Disconnected).toEqual({ syncedProviders: [], skippedProviders: [] });
    expect(await store.listSyncJobs(user2.id, 20)).toHaveLength(0);

    await store.upsertConnectedAccount(user2.id, {
      provider: "github",
      usernameOrUrl: "active-dev",
      authMode: "public_handle",
      status: "connected",
      syncState: "up_to_date",
      lastSyncedAt: "2026-12-01T00:00:00.000Z",
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const u = String(url);
      if (u.endsWith("/users/active-dev")) {
        return new Response(
          JSON.stringify({
            id: 901,
            login: "active-dev",
            html_url: "https://github.com/active-dev",
            public_repos: 1,
            followers: 2,
          }),
          { status: 200 },
        );
      }
      if (u.includes("/users/active-dev/repos")) {
        return new Response(
          JSON.stringify([
            {
              id: 801,
              name: "portfolio",
              full_name: "active-dev/portfolio",
              html_url: "https://github.com/active-dev/portfolio",
              description: "Portfolio",
              language: "TypeScript",
              topics: [],
              stargazers_count: 2,
              fork: false,
              updated_at: "2026-12-15T00:00:00Z",
            },
          ]),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    });

    const res2Active = await syncAllConnectedAccounts(user2.id, { onlyIfStaleMinutes: 10 });
    expect(res2Active).toEqual({ syncedProviders: ["github"], skippedProviders: [] });
  });
});
