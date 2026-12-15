import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CloudBackendError } from "./cloudCapabilities";

const { mockResolveContext, mockGetClient } = vi.hoisted(() => ({
  mockResolveContext: vi.fn(),
  mockGetClient: vi.fn(),
}));

vi.mock("./supabase", () => ({
  resolveAuthedSupabaseContext: mockResolveContext,
  getMobileSupabaseClient: mockGetClient,
  mapSupabaseProfileRow: (r: Record<string, unknown>, email: string) => ({
    id: String(r.id),
    fullName: (r.full_name as string | null) ?? null,
    email,
    avatarUrl: null,
    headline: null,
    onboardingStep: 6,
    onboardingCompletedAt: null,
  }),
}));

import { handleSupabaseCloudFallback } from "./supabaseCloudBackend";

function makeChainBuilder(responder: (op: { table: string; action: string; payload?: any; filters: Record<string, any> }) => any) {
  return (table: string) => {
    const state = { table, action: "select", payload: undefined as any, filters: {} as Record<string, any> };
    const builder: any = {
      select: (cols?: string) => {
        if (state.action === "select") state.payload = cols;
        return builder;
      },
      insert: (p: any) => {
        state.action = "insert";
        state.payload = p;
        return builder;
      },
      update: (p: any) => {
        state.action = "update";
        state.payload = p;
        return builder;
      },
      upsert: (p: any) => {
        state.action = "upsert";
        state.payload = p;
        return builder;
      },
      delete: () => {
        state.action = "delete";
        return builder;
      },
      eq: (k: string, v: any) => {
        state.filters[k] = v;
        return builder;
      },
      neq: () => builder,
      or: () => builder,
      order: () => builder,
      limit: () => builder,
      single: () => Promise.resolve(responder(state)),
      maybeSingle: () => Promise.resolve(responder(state)),
      then: (resolve: (val: any) => void, reject?: (err: any) => void) =>
        Promise.resolve(responder(state)).then(resolve, reject),
    };
    return builder;
  };
}

describe("Standalone Supabase Cloud Backend Execution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests cleanly as Unauthorized (401)", async () => {
    mockResolveContext.mockResolvedValue(null);
    await expect(handleSupabaseCloudFallback("/career-profile")).rejects.toMatchObject({
      status: 401,
      capability: "Unauthorized",
    });
  });

  it("rejects privileged backend-only endpoints explicitly with BackendRequired (503)", async () => {
    mockResolveContext.mockResolvedValue({
      client: { from: makeChainBuilder(() => ({ data: [], error: null })) },
      userId: "user-1",
      email: "user@test.dev",
    });

    for (const [pathStr, method] of [
      ["/privacy/delete-account", "POST"],
      ["/me", "DELETE"],
      ["/profile-imports/upload", "POST"],
      ["/profile-imports/text", "POST"],
      ["/github/sync", "POST"],
      ["/github/repositories/repo-1/analyze", "POST"],
      ["/resumes/res-1/export", "POST"],
      ["/ai/context/refresh", "POST"],
      ["/jobs/job-1/validate", "GET"],
    ] as const) {
      await expect(
        handleSupabaseCloudFallback(pathStr, { method }),
      ).rejects.toMatchObject({
        capability: "BackendRequired",
        status: 503,
        code: "BACKEND_REQUIRED",
      });
    }
  });

  it("executes safe ownership-scoped AI knowledge & GitHub metadata updates", async () => {
    const capturedQueries: Array<{ table: string; action: string; cols?: string }> = [];
    const client = {
      from: makeChainBuilder((op) => {
        capturedQueries.push({ table: op.table, action: op.action, cols: typeof op.payload === "string" ? op.payload : undefined });
        if (op.table === "career_knowledge_nodes") {
          return { data: [{ id: "n1", title: "TypeScript", source_platform: "github" }], error: null };
        }
        if (op.table === "github_repositories" && op.action === "update") {
          return {
            data: { id: "repo-1", included_in_profile: true, included_in_resume: true, user_approved: true },
            error: null,
          };
        }
        if (op.table === "github_repositories" && op.action === "select") {
          return {
            data: [{ id: "repo-1", visibility: "public", included_in_profile: true, included_in_resume: true }],
            error: null,
          };
        }
        return { data: [], error: null };
      }),
    };
    mockResolveContext.mockResolvedValue({ client, userId: "user-1", email: "user@test.dev" });

    const knowledge = await handleSupabaseCloudFallback<{ nodes: Array<Record<string, any>> }>("/ai/knowledge");
    expect(knowledge.nodes).toHaveLength(1);
    const selectCols = capturedQueries.find((q) => q.table === "career_knowledge_nodes")?.cols ?? "";
    expect(selectCols).not.toContain("embedding");

    const updatedRepo = await handleSupabaseCloudFallback<{ repository: Record<string, any> }>(
      "/github/repositories/repo-1",
      { method: "PATCH", body: JSON.stringify({ includedInResume: true }) },
    );
    expect(updatedRepo.repository.includedInResume).toBe(true);
  });

  it("never marks resume suggestion accepted if version persistence fails", async () => {
    const suggestionUpdates: any[] = [];
    const client = {
      from: makeChainBuilder((op) => {
        if (op.table === "resume_suggestions" && op.action === "select") {
          return {
            data: { id: "s1", resume_id: "r1", user_id: "user-1", section: "projects", title: "Add App", proposed_content: {} },
            error: null,
          };
        }
        if (op.table === "resumes") {
          return { data: { id: "r1", user_id: "user-1", target_role: "Frontend Developer", active_version_id: "v1" }, error: null };
        }
        if (op.table === "resume_versions" && op.action === "select") {
          return { data: [{ id: "v1", version_number: 1, content: { summary: "S", projects: [] } }], error: null };
        }
        if (op.table === "resume_versions" && op.action === "insert") {
          return { data: null, error: { code: "42501", message: "new row violates row-level security policy" } };
        }
        if (op.table === "resume_suggestions" && op.action === "update") {
          suggestionUpdates.push(op.payload);
          return { data: {}, error: null };
        }
        return { data: null, error: null };
      }),
    };
    mockResolveContext.mockResolvedValue({ client, userId: "user-1", email: "user@test.dev" });

    await expect(
      handleSupabaseCloudFallback("/resumes/r1/suggestions/s1/resolve", {
        method: "POST",
        body: JSON.stringify({ action: "accept" }),
      }),
    ).rejects.toBeInstanceOf(CloudBackendError);

    expect(suggestionUpdates).toHaveLength(0);
  });

  it("marks GET /jobs/:id clearly as cached and unvalidated", async () => {
    const jobUuid = "11111111-1111-4111-8111-111111111111";
    const client = {
      from: makeChainBuilder((op) => {
        if (op.table === "job_listings") {
          return {
            data: {
              id: jobUuid,
              source_type: "authorized_api",
              source_provider: "greenhouse",
              title: "Software Engineer",
              company: "Figma",
              location: "Remote",
              work_mode: "remote",
              employment_type: "full_time",
              required_skills: ["TypeScript"],
              description: "Build web tools.",
              apply_url: "https://boards.greenhouse.io/figma/jobs/1",
              created_at: "2026-12-01T00:00:00Z",
            },
            error: null,
          };
        }
        return { data: null, error: null };
      }),
    };
    mockResolveContext.mockResolvedValue({ client, userId: "user-1", email: "user@test.dev" });

    const res = await handleSupabaseCloudFallback<{ sourceStatus: string; urlValidated: boolean; job: Record<string, any> }>(
      `/jobs/${jobUuid}`,
    );
    expect(res.sourceStatus).toBe("cached_job_record");
    expect(res.urlValidated).toBe(false);
    expect(res.job.company).toBe("Figma");
  });

  it("supports ownership-scoped DELETE /resumes/:id via Supabase fallback", async () => {
    const ops: Array<{ table: string; action: string; filters: Record<string, any> }> = [];
    const client = {
      from: makeChainBuilder((op) => {
        ops.push({ table: op.table, action: op.action, filters: op.filters });
        if (op.table === "resumes" && op.action === "delete" && op.filters.id === "res-own") {
          return { data: [{ id: "res-own" }], error: null };
        }
        return { data: [], error: null };
      }),
    };
    mockResolveContext.mockResolvedValue({ client, userId: "user-1", email: "user@test.dev" });

    const okRes = await handleSupabaseCloudFallback<{ deleted: boolean; resumeId: string }>("/resumes/res-own", {
      method: "DELETE",
    });
    expect(okRes).toEqual({ deleted: true, resumeId: "res-own" });
    expect(ops[0]).toEqual({
      table: "resumes",
      action: "delete",
      filters: { id: "res-own", user_id: "user-1" },
    });

    await expect(
      handleSupabaseCloudFallback("/resumes/res-other-user", { method: "DELETE" }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("uses persisted github_repositories and verified coding_stats in GET /dashboard fallback scoped by userId", async () => {
    const userScopedFilters: Array<{ table: string; userId?: unknown }> = [];
    const persistedRepos = Array.from({ length: 45 }, (_, idx) => ({
      id: `repo-${idx + 1}`,
      visibility: idx < 39 ? "public" : "private",
      user_approved: false,
      included_in_profile: true,
      stars: 1,
    }));

    const client = {
      from: makeChainBuilder((op) => {
        if (op.action === "select") {
          userScopedFilters.push({ table: op.table, userId: op.filters.user_id });
        }
        if (op.table === "profiles") {
          return { data: { id: "user-1", full_name: "Shivendra Singh", onboarding_step: 6 }, error: null };
        }
        if (op.table === "user_preferences") {
          return {
            data: { user_id: "user-1", target_role: "Software Engineer", experience_level: "fresher", country: "India" },
            error: null,
          };
        }
        if (op.table === "github_repositories") {
          return { data: persistedRepos, error: null };
        }
        if (op.table === "coding_stats") {
          return {
            data: [
              { id: "cs-gh", provider: "github", handle: "tech-shivendra", metrics: { publicRepos: 34 }, fetched_at: "2026-12-10T00:00:00Z" },
              { id: "cs-lc", provider: "leetcode", handle: "shivendra", metrics: { solvedCount: 41, verified: true }, fetched_at: "2026-12-12T00:00:00Z" },
            ],
            error: null,
          };
        }
        if (op.table === "connected_accounts") {
          return {
            data: [
              {
                id: "acc-gh",
                user_id: "user-1",
                provider: "github",
                status: "connected",
                sync_state: "up_to_date",
                last_synced_at: "2026-12-15T08:00:00Z",
              },
              {
                id: "acc-lc",
                user_id: "user-1",
                provider: "leetcode",
                status: "connected",
                sync_state: "up_to_date",
                last_synced_at: "2026-12-12T00:00:00Z",
              },
            ],
            error: null,
          };
        }
        if (op.table === "projects") {
          return {
            data: Array.from({ length: 12 }, (_, i) => ({ id: `p-${i}`, title: `Proj ${i}`, provenance: "provider" })),
            error: null,
          };
        }
        if (op.table === "career_profiles") {
          return { data: { id: "cp-1", user_id: "user-1", summary: "Summary" }, error: null };
        }
        return { data: [], error: null };
      }),
    };
    mockResolveContext.mockResolvedValue({ client, userId: "user-1", email: "user@test.dev" });

    const dashboard = await handleSupabaseCloudFallback<{
      snapshot: Record<string, any>;
      readiness: Record<string, any>;
      _dataSource: string;
    }>("/dashboard");

    expect(dashboard._dataSource).toBe("supabase_fallback");
    expect(dashboard.snapshot).toMatchObject({
      githubRepositories: 45,
      githubRepositoriesAvailable: true,
      githubRepositoriesSource: "synced_repositories",
      githubRepositoriesFreshness: "fresh",
      githubRepositoriesPersistedCount: 45,
      codingProblemsLabel: "LEETCODE",
      codingProblemsSolved: 41,
      codingProblemsAvailable: true,
      codingProblemsVerifiedPlatforms: 1,
      projectsCount: 12,
    });
    expect(userScopedFilters.find((f) => f.table === "github_repositories")?.userId).toBe("user-1");
    expect(userScopedFilters.find((f) => f.table === "coding_stats")?.userId).toBe("user-1");
    expect(userScopedFilters.find((f) => f.table === "projects")?.userId).toBe("user-1");
  });

  it("represents missing metrics honestly as unavailable and rejects partial fallback failures", async () => {
    const emptyClient = {
      from: makeChainBuilder((op) => {
        if (op.table === "profiles") return { data: { id: "user-2", full_name: "New User" }, error: null };
        if (op.table === "user_preferences" || op.table === "career_profiles") return { data: null, error: null };
        return { data: [], error: null };
      }),
    };
    mockResolveContext.mockResolvedValue({ client: emptyClient, userId: "user-2", email: "new@test.dev" });

    const emptyDashboard = await handleSupabaseCloudFallback<{ snapshot: Record<string, any> }>("/dashboard");
    expect(emptyDashboard.snapshot.githubRepositories).toBeNull();
    expect(emptyDashboard.snapshot.githubRepositoriesAvailable).toBe(false);
    expect(emptyDashboard.snapshot.githubRepositoriesFreshness).toBe("unavailable");
    expect(emptyDashboard.snapshot.codingProblemsSolved).toBeNull();
    expect(emptyDashboard.snapshot.codingProblemsAvailable).toBe(false);

    const failingClient = {
      from: makeChainBuilder((op) => {
        if (op.table === "github_repositories") {
          return { data: null, error: { message: "network timeout", status: 503 } };
        }
        if (op.table === "profiles" || op.table === "user_preferences" || op.table === "career_profiles") {
          return { data: null, error: null };
        }
        return { data: [], error: null };
      }),
    };
    mockResolveContext.mockResolvedValue({ client: failingClient, userId: "user-2", email: "new@test.dev" });

    await expect(handleSupabaseCloudFallback("/dashboard")).rejects.toBeInstanceOf(CloudBackendError);
  });

  it("serves user-scoped cached 45 GitHub repositories (public & private) when GitHub OAuth needs re-auth", async () => {
    const ops: Array<{ table: string; filters: Record<string, any> }> = [];
    const client = {
      from: makeChainBuilder((op) => {
        ops.push({ table: op.table, filters: op.filters });
        if (op.table === "github_repositories") {
          const rows = Array.from({ length: 45 }, (_, idx) => ({
            id: `repo-${idx + 1}`,
            user_id: op.filters.user_id,
            external_id: `github:repo:${idx + 1}`,
            full_name: `tech-shivendra/repo-${idx + 1}`,
            name: `repo-${idx + 1}`,
            description: `Repo ${idx + 1}`,
            html_url: `https://github.com/tech-shivendra/repo-${idx + 1}`,
            visibility: idx < 39 ? "public" : "private",
            primary_language: "TypeScript",
            topics: ["react"],
            stars: 2,
            user_role: "owner",
            included_in_profile: true,
            included_in_resume: idx === 0,
            analysis_report: idx === 0 ? { technologies: ["TypeScript"], complexityAssessment: "Modular" } : null,
            file_tree_summary: idx === 0 ? ["src/index.ts"] : [],
          }));
          return { data: op.filters.user_id === "user-1" ? rows : [], error: null };
        }
        if (op.table === "connected_accounts") {
          return {
            data:
              op.filters.user_id === "user-1"
                ? {
                    id: "acc-gh",
                    user_id: "user-1",
                    provider: "github",
                    status: "needs_attention",
                    sync_state: "permission_required",
                    last_error: "GitHub authentication expired or revoked.",
                  }
                : null,
            error: null,
          };
        }
        return { data: [], error: null };
      }),
    };
    mockResolveContext.mockResolvedValue({ client, userId: "user-1", email: "user@test.dev" });

    const res = await handleSupabaseCloudFallback<{
      connected: boolean;
      account: Record<string, any> | null;
      dashboard: Record<string, any>;
      repositories: Array<Record<string, any>>;
    }>("/github/repositories");

    expect(res.connected).toBe(false);
    expect(res.account?.status).toBe("needs_attention");
    expect(res.account?.syncState).toBe("permission_required");
    expect(res.dashboard.totalRepositories).toBe(45);
    expect(res.dashboard.publicRepositories).toBe(39);
    expect(res.dashboard.privateRepositories).toBe(6);
    expect(res.dashboard.projectsAnalyzed).toBe(1);
    expect(res.repositories).toHaveLength(45);
    expect(res.repositories[0]?.fileTreeSummary).toEqual(["src/index.ts"]);
    expect(ops.every((o) => o.filters.user_id === "user-1")).toBe(true);

    // Other authenticated user sees zero of User 1's cached private repositories
    mockResolveContext.mockResolvedValue({ client, userId: "user-other", email: "other@test.dev" });
    const otherRes = await handleSupabaseCloudFallback<{
      dashboard: Record<string, any>;
      repositories: Array<Record<string, any>>;
    }>("/github/repositories");
    expect(otherRes.repositories).toEqual([]);
    expect(otherRes.dashboard.totalRepositories).toBe(0);
  });

  it("contains zero references to server-side secrets in mobile source files", () => {
    const mobileSrcRoot = path.resolve(process.cwd(), "src");
    const forbidden = [
      "SUPABASE_SERVICE_ROLE_KEY",
      "CREDENTIALS_ENCRYPTION_KEY",
      "GITHUB_CLIENT_SECRET",
      "LINKEDIN_CLIENT_SECRET",
      "GEMINI_API_KEY",
    ];
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts")) files.push(full);
      }
    };
    walk(mobileSrcRoot);
    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      for (const secretKey of forbidden) {
        expect(content, `Unexpected ${secretKey} in ${file}`).not.toContain(secretKey);
      }
    }
  });
});
