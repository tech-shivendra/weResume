import request from "supertest";
import { describe, expect, it, afterEach, beforeEach, vi } from "vitest";
import { createApp } from "../src/app.js";
import { GitHubConnector } from "../src/connectors/github.js";
import { getStore, setStoreForTesting } from "../src/db/index.js";
import { SqliteWeResumeStore } from "../src/db/sqliteStore.js";
import { SupabaseWeResumeStore } from "../src/db/supabaseStore.js";
import { encryptSecret } from "../src/lib/crypto.js";
import { githubRestGet } from "../src/lib/githubApi.js";
import { discoverAndPersistGitHubRepositories } from "../src/services/githubIntelligenceService.js";
import { getDashboardData } from "../src/services/profileService.js";
import { enqueueSyncJob, executeSyncJob, syncAllConnectedAccounts } from "../src/services/syncService.js";

/**
 * Isolated in-memory fake of the Supabase PostgREST fluent client for connected_accounts.
 */
function createFakeConnectedAccountsSupabaseClient() {
  type Row = Record<string, unknown>;
  const rows: Row[] = [];
  let seq = 1;

  const client = {
    from(table: string) {
      if (table !== "connected_accounts") {
        throw new Error(`Unexpected table in test fake: ${table}`);
      }
      return {
        select() {
          const filters: Array<[string, unknown]> = [];
          const chain = {
            eq(col: string, val: unknown) {
              filters.push([col, val]);
              return chain;
            },
            order() {
              const matched = rows.filter((r) => filters.every(([c, v]) => r[c] === v));
              return Promise.resolve({ data: matched.map((r) => ({ ...r })), error: null });
            },
            maybeSingle() {
              const found = rows.find((r) => filters.every(([c, v]) => r[c] === v)) ?? null;
              return Promise.resolve({ data: found ? { ...found } : null, error: null });
            },
          };
          return chain;
        },
        insert(payload: Row) {
          const duplicate = rows.find(
            (r) => r.user_id === payload.user_id && r.provider === payload.provider,
          );
          const now = new Date().toISOString();
          const newRow: Row = duplicate
            ? {}
            : {
                id: `ca-${seq++}`,
                cursor_or_etag: null,
                last_incremental_sync_at: null,
                created_at: now,
                updated_at: now,
                ...payload,
              };
          if (!duplicate) {
            rows.push(newRow);
          }
          return {
            select() {
              return {
                single() {
                  if (duplicate) {
                    return Promise.resolve({
                      data: null,
                      error: { message: "duplicate key value", code: "23505" },
                    });
                  }
                  return Promise.resolve({ data: { ...newRow }, error: null });
                },
              };
            },
          };
        },
        update(patch: Row) {
          const filters: Array<[string, unknown]> = [];
          const chain = {
            eq(col: string, val: unknown) {
              filters.push([col, val]);
              return chain;
            },
            select() {
              return {
                single() {
                  const target = rows.find((r) => filters.every(([c, v]) => r[c] === v));
                  if (!target) {
                    return Promise.resolve({ data: null, error: { message: "Row not found" } });
                  }
                  for (const [k, v] of Object.entries(patch)) {
                    target[k] = v;
                  }
                  target.updated_at = new Date().toISOString();
                  return Promise.resolve({ data: { ...target }, error: null });
                },
              };
            },
          };
          return chain;
        },
      };
    },
  };

  return { client: client as unknown as import("@supabase/supabase-js").SupabaseClient, rows };
}

describe("Stage 8C-1: GitHub Integration Recovery & Regression Tests", () => {
  beforeEach(() => {
    setStoreForTesting(new SqliteWeResumeStore(":memory:"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("Fix 1: SupabaseWeResumeStore.upsertConnectedAccount partial update preservation", () => {
    it("preserves omitted fields, clears on explicit null, replaces empty collections, and isolates users", async () => {
      const { client } = createFakeConnectedAccountsSupabaseClient();
      const supaStore = new SupabaseWeResumeStore(client);

      const initialSyncAt = "2026-12-05T11:32:21.000Z";
      const created = await supaStore.upsertConnectedAccount("user-a", {
        provider: "github",
        externalUserId: "gh-101",
        usernameOrUrl: "fixture-dev",
        authMode: "oauth",
        status: "connected",
        syncState: "up_to_date",
        cursorOrEtag: 'W/"etag-1"',
        lastIncrementalSyncAt: initialSyncAt,
        scopes: ["read:user", "repo"],
        metadata: { publicRepos: 12, followers: 5 },
        lastSyncedAt: initialSyncAt,
        lastError: null,
      });

      expect(created.usernameOrUrl).toBe("fixture-dev");
      expect(created.scopes).toEqual(["read:user", "repo"]);

      // Separate user with same provider must stay unaffected
      await supaStore.upsertConnectedAccount("user-b", {
        provider: "github",
        externalUserId: "gh-202",
        usernameOrUrl: "other-user",
        authMode: "public_handle",
        status: "connected",
      });

      // Partial failure update omitting usernameOrUrl, externalUserId, scopes, metadata, timestamps
      const afterPartial = await supaStore.upsertConnectedAccount("user-a", {
        provider: "github",
        authMode: "oauth",
        status: "needs_attention",
        syncState: "failed",
        lastError: "Temporary rate limit",
      });

      expect(afterPartial.usernameOrUrl).toBe("fixture-dev");
      expect(afterPartial.externalUserId).toBe("gh-101");
      expect(afterPartial.scopes).toEqual(["read:user", "repo"]);
      expect(afterPartial.metadata).toEqual({ publicRepos: 12, followers: 5 });
      expect(afterPartial.lastSyncedAt).toBe(initialSyncAt);
      expect(afterPartial.cursorOrEtag).toBe('W/"etag-1"');
      expect(afterPartial.lastIncrementalSyncAt).toBe(initialSyncAt);
      expect(afterPartial.lastError).toBe("Temporary rate limit");

      // User B untouched
      const userB = await supaStore.getConnectedAccountByProvider("user-b", "github");
      expect(userB?.usernameOrUrl).toBe("other-user");

      // Explicit null clears field; explicit empty collections replace collections
      const afterClear = await supaStore.upsertConnectedAccount("user-a", {
        provider: "github",
        externalUserId: null,
        usernameOrUrl: null,
        authMode: "public_handle",
        status: "disconnected",
        syncState: "disconnected",
        scopes: [],
        metadata: {},
        lastSyncedAt: null,
        cursorOrEtag: null,
        lastIncrementalSyncAt: null,
        lastError: null,
      });

      expect(afterClear.externalUserId).toBeNull();
      expect(afterClear.usernameOrUrl).toBeNull();
      expect(afterClear.scopes).toEqual([]);
      expect(afterClear.metadata).toEqual({});
      expect(afterClear.lastSyncedAt).toBeNull();
      expect(afterClear.cursorOrEtag).toBeNull();
      expect(afterClear.lastIncrementalSyncAt).toBeNull();
      expect(afterClear.lastError).toBeNull();
    });
  });

  describe("Fix 3: GitHub 401, 403 & 429 rate-limit and permission classification", () => {
    it("distinguishes 401 auth, 403 permission, 403 primary/secondary rate limits, and 429 Retry-After", async () => {
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: "Resource not accessible by integration" }), {
            status: 403,
            headers: { "x-ratelimit-remaining": "4999" },
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
            status: 403,
            headers: {
              "x-ratelimit-remaining": "0",
              "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 120),
            },
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: "You have exceeded a secondary rate limit." }), {
            status: 403,
            headers: { "retry-after": "45" },
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: "Too many requests" }), {
            status: 429,
            headers: { "retry-after": "30" },
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ login: "ok-dev" }), {
            status: 200,
            headers: { "content-type": "application/json", etag: '"e1"' },
          }),
        );

      await expect(githubRestGet("https://api.github.com/user")).rejects.toMatchObject({
        statusCode: 401,
        code: "PROVIDER_AUTH_EXPIRED",
      });
      await expect(githubRestGet("https://api.github.com/user")).rejects.toMatchObject({
        statusCode: 403,
        code: "PROVIDER_PERMISSION_DENIED",
      });
      await expect(githubRestGet("https://api.github.com/user")).rejects.toMatchObject({
        statusCode: 429,
        code: "GITHUB_RATE_LIMITED",
      });
      await expect(githubRestGet("https://api.github.com/user")).rejects.toMatchObject({
        statusCode: 429,
        code: "GITHUB_RATE_LIMITED",
        retryAfterSeconds: 45,
      });
      await expect(githubRestGet("https://api.github.com/user")).rejects.toMatchObject({
        statusCode: 429,
        code: "GITHUB_RATE_LIMITED",
        retryAfterSeconds: 30,
      });

      const ok = await githubRestGet<{ login: string }>("https://api.github.com/user");
      expect(ok.data.login).toBe("ok-dev");
      expect(ok.etag).toBe('"e1"');
    });
  });

  describe("Fix 2 & Fix 4: Sync error identity preservation, missing handle guard, and GitHub Intelligence", () => {
    it("preserves handle & metadata on 403 rate limit and queues retry instead of requiring reconnect", async () => {
      const store = getStore();
      const user = await store.createOrGetLocalUser("gh-sync-rate@weresume.test", "Sync Tester", null);
      const account = await store.upsertConnectedAccount(user.id, {
        provider: "github",
        externalUserId: "8811",
        usernameOrUrl: "fixture-gh",
        authMode: "public_handle",
        status: "connected",
        syncState: "up_to_date",
        metadata: { publicRepos: 5 },
        lastSyncedAt: "2026-12-08T10:00:00.000Z",
      });

      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
          status: 403,
          headers: { "x-ratelimit-remaining": "0", "retry-after": "60" },
        }),
      );

      const job = await store.createSyncJob(user.id, {
        connectedAccountId: account.id,
        provider: "github",
        idempotencyKey: "rate-limit-job-1",
      });
      const afterAttempt1 = await executeSyncJob(job);
      expect(afterAttempt1.status).toBe("queued");
      expect(afterAttempt1.attemptCount).toBe(1);
      expect(afterAttempt1.nextRetryAt).toBeTruthy();

      const updatedAcc = await store.getConnectedAccount(user.id, account.id);
      expect(updatedAcc?.usernameOrUrl).toBe("fixture-gh");
      expect(updatedAcc?.status).toBe("connected");
    });

    it("guards missing public_handle without making HTTP requests and preserves OAuth credentials on transient error", async () => {
      const store = getStore();
      const user = await store.createOrGetLocalUser("gh-missing@weresume.test", "Missing Handle", null);
      const account = await store.upsertConnectedAccount(user.id, {
        provider: "github",
        usernameOrUrl: null,
        authMode: "public_handle",
        status: "connected",
        syncState: "failed",
        metadata: { publicRepos: 12 },
      });

      const fetchSpy = vi.spyOn(globalThis, "fetch");
      const allResult = await syncAllConnectedAccounts(user.id);
      expect(allResult.syncedProviders).toEqual([]);
      expect(allResult.skippedProviders).toContain("github");
      expect(fetchSpy).not.toHaveBeenCalled();

      const manualJob = await enqueueSyncJob(user.id, account.id, "github", {
        runImmediately: true,
        idempotencyKey: "missing-handle-job",
      });
      expect(manualJob.status).toBe("failed");
      expect(manualJob.attemptCount).toBe(1);
      expect(fetchSpy).not.toHaveBeenCalled();

      const updatedAcc = await store.getConnectedAccount(user.id, account.id);
      expect(updatedAcc?.status).toBe("needs_attention");
      expect(updatedAcc?.syncState).toBe("permission_required");
      expect(updatedAcc?.metadata).toEqual({ publicRepos: 12 });

      // Invalid/undecryptable OAuth credential throws clean reconnect error without deleting row
      const oauthUser = await store.createOrGetLocalUser("gh-oauth@weresume.test", "OAuth User", null);
      const oauthAcc = await store.upsertConnectedAccount(oauthUser.id, {
        provider: "github",
        externalUserId: "9922",
        usernameOrUrl: "oauth-dev",
        authMode: "oauth",
        status: "connected",
        scopes: ["read:user", "repo"],
      });
      await store.saveEncryptedCredential(oauthUser.id, oauthAcc.id, {
        ciphertext: "enc-c",
        iv: "enc-iv",
        authTag: "enc-tag",
      });

      const connector = new GitHubConnector();
      await expect(connector.sync(oauthAcc)).rejects.toThrow("GitHub credentials require reconnection.");
      expect(await store.getEncryptedCredential(oauthUser.id, oauthAcc.id)).not.toBeNull();

      // Valid AES-256-GCM OAuth credentials must survive a transient upstream error
      await store.saveEncryptedCredential(oauthUser.id, oauthAcc.id, encryptSecret("gho_valid_test_token"));
      vi.spyOn(connector, "fetchProfile").mockRejectedValueOnce(new Error("Temporary upstream error"));
      await expect(connector.sync(oauthAcc)).rejects.toThrow("Temporary upstream error");
      const credStillPresent = await store.getEncryptedCredential(oauthUser.id, oauthAcc.id);
      expect(credStillPresent).not.toBeNull();
    });

    it("prevents repository deletion on transient error, prevents duplicates, and isolates repository ownership", async () => {
      const store = getStore();
      const userA = await store.createOrGetLocalUser("repo-owner-a@weresume.test", "Owner A", null);
      const userB = await store.createOrGetLocalUser("repo-owner-b@weresume.test", "Owner B", null);

      await store.upsertConnectedAccount(userA.id, {
        provider: "github",
        usernameOrUrl: "owner-a",
        authMode: "public_handle",
        status: "connected",
        scopes: ["public_api"],
      });

      const existingRepo = await store.upsertGitHubRepository(userA.id, {
        externalId: "github:repo:501",
        fullName: "owner-a/existing-app",
        name: "existing-app",
        description: "Persisted app",
        htmlUrl: "https://github.com/owner-a/existing-app",
        homepage: null,
        visibility: "public",
        primaryLanguage: "TypeScript",
        topics: ["react"],
        stars: 4,
        forks: 1,
        userRole: "owner",
        commitCount: 10,
        prCount: 2,
        repoCreatedAt: null,
        repoUpdatedAt: null,
        lastAnalyzedAt: "2026-12-08T00:00:00.000Z",
        includedInProfile: false,
        includedInResume: true,
        analysisReport: {
          projectName: "existing-app",
          description: "Cached analysis",
          technologies: ["TypeScript"],
          architecture: [],
          features: [],
          engineeringPractices: [],
          userContribution: [],
          complexityAssessment: "Structured",
          resumeHighlights: ["Built existing-app"],
          sourceEvidence: ["https://github.com/owner-a/existing-app"],
          lastAnalyzedAt: "2026-12-08T00:00:00.000Z",
        },
        fileTreeSummary: ["src/index.ts"],
        evidenceUrls: ["https://github.com/owner-a/existing-app"],
        userApproved: true,
      });

      // Transient rate limit during discovery must NOT delete existing repos
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "rate limit" }), {
          status: 403,
          headers: { "x-ratelimit-remaining": "0" },
        }),
      );
      await expect(discoverAndPersistGitHubRepositories(userA.id)).rejects.toMatchObject({
        code: "GITHUB_RATE_LIMITED",
      });
      const reposAfterFailure = await store.listGitHubRepositories(userA.id);
      expect(reposAfterFailure).toHaveLength(1);

      // Subsequent successful discovery must upsert idempotently and preserve analysisReport & flags
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: 501,
              name: "existing-app",
              full_name: "owner-a/existing-app",
              private: false,
              description: "Persisted app",
              html_url: "https://github.com/owner-a/existing-app",
              homepage: null,
              language: "TypeScript",
              topics: ["react"],
              stargazers_count: 5,
              forks_count: 1,
              fork: false,
              owner: { login: "owner-a" },
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      const discovered = await discoverAndPersistGitHubRepositories(userA.id);
      expect(discovered.repositories).toHaveLength(1);
      expect(discovered.repositories[0]?.id).toBe(existingRepo.id);
      expect(discovered.repositories[0]?.analysisReport?.projectName).toBe("existing-app");
      expect(discovered.repositories[0]?.includedInProfile).toBe(false);

      // User B cannot see or mutate User A's repository
      expect(await store.listGitHubRepositories(userB.id)).toEqual([]);
      expect(await store.getGitHubRepository(userB.id, existingRepo.id)).toBeNull();

      // Even when User A's GitHub OAuth transitions to needs_attention, persisted repos & reports remain accessible to User A only
      await store.upsertConnectedAccount(userA.id, {
        provider: "github",
        externalUserId: "501",
        usernameOrUrl: "owner-a",
        authMode: "oauth",
        status: "needs_attention",
        syncState: "permission_required",
        lastError: "GitHub authentication expired or revoked.",
      });
      const userAAcc = await store.getConnectedAccountByProvider(userA.id, "github");
      expect(userAAcc?.status).toBe("needs_attention");
      const preservedForUserA = await store.listGitHubRepositories(userA.id);
      expect(preservedForUserA).toHaveLength(1);
      expect(preservedForUserA[0]?.analysisReport?.projectName).toBe("existing-app");
      expect(await store.listGitHubRepositories(userB.id)).toEqual([]);

      // Unauthenticated HTTP GET /api/v1/github/repositories is rejected with 401
      const app = createApp();
      const unauthRes = await request(app).get("/api/v1/github/repositories");
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.body.repositories).toBeUndefined();
    });
  });

  describe("Fix 5: Repository count, freshness, and project evidence separation", () => {
    it("marks cached coding_stats repository count as stale when persisted repos are 0 and keeps GitHub excluded from solved problems", async () => {
      const store = getStore();
      const user = await store.createOrGetLocalUser("metrics-sep@weresume.test", "Metric Tester", null);
      await store.upsertConnectedAccount(user.id, {
        provider: "github",
        usernameOrUrl: null,
        authMode: "public_handle",
        status: "needs_attention",
        syncState: "permission_required",
        lastError: "GitHub handle is missing.",
      });
      await store.upsertCodingStat(user.id, {
        provider: "github",
        handle: "fixture-gh",
        metrics: { publicRepos: 18, followers: 3, totalStars: 2 },
      });

      const dashStale = await getDashboardData(user.id);
      expect(dashStale.snapshot.githubRepositories).toBe(18);
      expect(dashStale.snapshot.githubRepositoriesSource).toBe("cached_coding_stats");
      expect(dashStale.snapshot.githubRepositoriesFreshness).toBe("stale");
      expect(dashStale.snapshot.githubRepositoriesPersistedCount).toBe(0);
      expect(dashStale.snapshot.projectsCount).toBe(0);
      expect(dashStale.snapshot.codingProblemsSolved).toBeNull();
      expect(dashStale.snapshot.codingProblemsAvailable).toBe(false);
    });
  });
});
