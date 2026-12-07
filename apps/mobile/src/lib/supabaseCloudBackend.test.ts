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
