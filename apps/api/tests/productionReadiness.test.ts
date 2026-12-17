import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { env, resolveRuntimeFlags } from "../src/config/env.js";
import { setStoreForTesting } from "../src/db/index.js";
import { SqliteWeResumeStore } from "../src/db/sqliteStore.js";
import { fetchAdzunaJobs } from "../src/jobs/providers/adzuna.js";
import { fetchGreenhouseJobs } from "../src/jobs/providers/greenhouse.js";
import { fetchLeverJobs } from "../src/jobs/providers/lever.js";
import { fetchRemotiveJobs, resetRemotiveCacheForTests } from "../src/jobs/providers/remotive.js";
import {
  isJobSyncSchedulerActive,
  runJobAggregation,
  startJobSyncScheduler,
  stopJobSyncScheduler,
} from "../src/jobs/services/jobAggregator.js";
import { startSyncWorker, stopSyncWorker } from "../src/services/syncService.js";
import { deduplicateNormalizedJobs } from "../src/jobs/services/jobDeduplicator.js";
import { filterActiveNormalizedJobs } from "../src/jobs/services/jobExpiration.js";
import { normalizeProviderJob } from "../src/jobs/services/jobNormalizer.js";

describe("Production Readiness: Health, OAuth & Real Jobs Engine", () => {
  const app = createApp();
  let store: SqliteWeResumeStore;

  beforeEach(() => {
    store = new SqliteWeResumeStore(":memory:");
    setStoreForTesting(store);
    resetRemotiveCacheForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function authenticateUser(email: string, fullName: string) {
    const reqRes = await request(app).post("/api/v1/auth/email/request-otp").send({ email, fullName });
    expect(reqRes.status).toBe(200);
    const verRes = await request(app)
      .post("/api/v1/auth/email/verify-otp")
      .send({ email, code: reqRes.body.devCode, fullName });
    expect(verRes.status).toBe(200);
    return verRes.body as { accessToken: string; user: { id: string; email: string } };
  }

  it("exposes /api/health and /api/v1/health with database connectivity without leaking secrets", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.apiAvailable).toBe(true);
    expect(res.body.status).toBe("healthy");
    expect(res.body.database).toEqual({ mode: "local", connected: true });
    expect(typeof res.body.timestamp).toBe("string");
    expect(JSON.stringify(res.body)).not.toContain("secret");
    expect(JSON.stringify(res.body)).not.toContain("KEY");

    const v1 = await request(app).get("/api/v1/health");
    expect(v1.status).toBe(200);
    expect(v1.body.database.connected).toBe(true);
  });

  it("returns zero mock or dev_sample jobs when database has no listings", async () => {
    const user = await authenticateUser("realjobs@weresume.test", "Real Jobs Tester");
    const jobsRes = await request(app)
      .get("/api/v1/jobs")
      .set("Authorization", `Bearer ${user.accessToken}`);

    expect(jobsRes.status).toBe(200);
    expect(Array.isArray(jobsRes.body.jobs)).toBe(true);
    expect(jobsRes.body.jobs).toHaveLength(0);
    expect(JSON.stringify(jobsRes.body)).not.toContain("Sample Tech Studio");
    expect(JSON.stringify(jobsRes.body)).not.toContain("dev-sample-");
  });

  it("normalizes, deduplicates, expires, persists, filters, and saves real provider jobs", async () => {
    const user = await authenticateUser("matcher@weresume.test", "Aarav Verma");

    // Seed user skills & projects so explainable matching includes both skills and projects
    await store.createProject(user.user.id, {
      title: "Realtime React Native Resume Copilot",
      description: "Built mobile resume ATS analyzer with TypeScript and PostgreSQL.",
      techStack: ["React Native", "TypeScript", "PostgreSQL"],
      repoUrl: "https://github.com/example/copilot",
      liveUrl: null,
      stars: 12,
      externalId: null,
      provenance: "manual_entry",
      userApproved: true,
    });

    const ghFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("boards-api.greenhouse.io/v1/boards/figma")) {
        return new Response(
          JSON.stringify({
            jobs: [
              {
                id: 101,
                title: "Junior Software Engineer (Backend)",
                company_name: "Figma",
                location: { name: "Bengaluru, India (Hybrid)" },
                absolute_url: "https://boards.greenhouse.io/figma/jobs/101",
                first_published: new Date().toISOString(),
                content: "<p>Seeking engineer skilled in TypeScript, PostgreSQL, and Node.js.</p>",
                departments: [{ name: "Engineering" }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes("boards-api.greenhouse.io")) {
        return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      }
      if (url.includes("api.lever.co/v0/postings/includedhealth")) {
        return new Response(
          JSON.stringify([
            {
              id: "lev-202",
              text: "Software Engineer Intern",
              hostedUrl: "https://jobs.lever.co/includedhealth/lev-202",
              applyUrl: "https://jobs.lever.co/includedhealth/lev-202/apply",
              workplaceType: "remote",
              createdAt: Date.now(),
              descriptionPlain: "Build React and TypeScript interfaces.",
              categories: { location: "Remote", commitment: "Intern", team: "Frontend" },
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes("api.lever.co")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes("remotive.com")) {
        return new Response(
          JSON.stringify({
            jobs: [
              {
                id: 303,
                title: "React Native Mobile Engineer",
                company_name: "RemoteOrg",
                url: "https://remotive.com/remote-jobs/react-native-303",
                candidate_required_location: "Worldwide Remote",
                job_type: "full_time",
                publication_date: new Date().toISOString(),
                salary: "$110k - $145k",
                tags: ["React Native", "TypeScript"],
                description: "<p>Own Android and iOS releases using React Native and REST APIs.</p>",
              },
              {
                // Duplicate company + title + location across feeds should dedupe cleanly
                id: 304,
                title: "React Native Mobile Engineer",
                company_name: "RemoteOrg",
                url: "https://remotive.com/remote-jobs/react-native-304",
                candidate_required_location: "Worldwide Remote",
                job_type: "full_time",
                publication_date: new Date(Date.now() - 86400000).toISOString(),
                description: "Older duplicate entry",
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    }) as unknown as typeof fetch;

    const summary = await runJobAggregation({ fetchFn: ghFetch, forceRefresh: true });
    expect(summary.totalUniqueJobs).toBe(3);
    expect(summary.persistedCount).toBe(3);

    const remotiveOnly = await fetchRemotiveJobs({ fetchFn: ghFetch, forceRefresh: true });
    expect(remotiveOnly.ok).toBe(true);
    expect(remotiveOnly.jobs).toHaveLength(2);

    const ghOnly = await fetchGreenhouseJobs({ boards: ["figma"], fetchFn: ghFetch });
    expect(ghOnly.ok).toBe(true);
    expect(ghOnly.jobs[0]?.source).toBe("greenhouse");

    const leverOnly = await fetchLeverJobs({ companies: ["includedhealth"], fetchFn: ghFetch });
    expect(leverOnly.ok).toBe(true);
    expect(leverOnly.jobs[0]?.employmentType).toBe("internship");

    // Verify Adzuna reports missing credentials honestly instead of inventing mock data
    const adzunaRes = await fetchAdzunaJobs({ fetchFn: ghFetch });
    expect(adzunaRes.configured).toBe(false);
    expect(adzunaRes.jobs).toHaveLength(0);

    // Search, explainable match reasons, entry-level filter, and save flow
    const listRes = await request(app)
      .get("/api/v1/jobs")
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.jobs).toHaveLength(3);

    const rnJob = listRes.body.jobs.find((j: { title: string }) => j.title.includes("React Native"));
    expect(rnJob).toBeTruthy();
    expect(rnJob.source).toBe("remotive");
    expect(rnJob.salaryMin).toBe(110000);
    expect(rnJob.salaryMax).toBe(145000);
    expect(rnJob.currency).toBe("USD");
    expect(rnJob.relevantProjects.length).toBeGreaterThan(0);
    expect(rnJob.matchReasons.length).toBeGreaterThan(0);
    expect(rnJob.applyUrl).toBe("https://remotive.com/remote-jobs/react-native-303");

    // Save + savedOnly filter
    const saveRes = await request(app)
      .post(`/api/v1/jobs/${rnJob.id}/save`)
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.saved).toBe(true);

    const savedList = await request(app)
      .get("/api/v1/jobs?savedOnly=true")
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(savedList.body.jobs).toHaveLength(1);
    expect(savedList.body.jobs[0].id).toBe(rnJob.id);

    // Entry-level filter matches Intern & Junior roles only
    const entryList = await request(app)
      .get("/api/v1/jobs?entryLevel=true")
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(entryList.body.jobs).toHaveLength(2);
  });

  it("filters and purges expired job listings while deduplicating matching fingerprints", () => {
    const active = normalizeProviderJob({
      externalId: "a1",
      title: "Full Stack Developer",
      company: "Acme Cloud",
      location: "Bengaluru",
      rawDescription: "TypeScript and PostgreSQL.",
      postedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
      source: "greenhouse",
      applyUrl: "https://acme.example/jobs/a1",
    });
    const expired = normalizeProviderJob({
      externalId: "a2",
      title: "Expired Developer",
      company: "Acme Cloud",
      location: "Bengaluru",
      rawDescription: "TypeScript.",
      postedAt: new Date(Date.now() - 60 * 86_400_000).toISOString(),
      expiresAt: new Date(Date.now() - 86_400_000).toISOString(),
      source: "greenhouse",
      applyUrl: "https://acme.example/jobs/a2",
    });

    expect(active).not.toBeNull();
    expect(expired).not.toBeNull();
    const filtered = filterActiveNormalizedJobs([active!, expired!]);
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.externalId).toBe("a1");

    const duped = deduplicateNormalizedJobs([active!, { ...active!, source: "lever", externalId: "l1" }]);
    expect(duped).toHaveLength(1);
  });

  it("handles POST /api/v1/linkedin/start cleanly for authenticated users", async () => {
    const user = await authenticateUser("oauthcheck@weresume.test", "Priya Nair");
    const res = await request(app)
      .post("/api/v1/linkedin/start")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .send({ returnUrl: "weresume://auth/callback" });

    // Either 200 (if LinkedIn OAuth env configured) or clean structured 503 error (never crash / never 404).
    expect([200, 503]).toContain(res.status);
    if (res.status === 200) {
      expect(res.body.authorizationUrl).toContain("linkedin.com");
    } else {
      expect(typeof res.body.error).toBe("string");
    }
  });

  it("ensures migration 0005 unique index matches Supabase onConflict upsert specification", () => {
    const sqlPath = path.resolve(process.cwd(), "../../supabase/migrations/0005_real_job_aggregator.sql");
    const sql = fs.readFileSync(sqlPath, "utf8");
    expect(sql).toMatch(/create\s+unique\s+index\s+if\s+not\s+exists\s+idx_job_listings_provider_ext_uidx\s+on\s+public\.job_listings\s*\(source_provider,\s*external_id\)\s*;/i);
    expect(sql).not.toMatch(/idx_job_listings_provider_ext_uidx[\s\S]*where\s+external_id\s+is\s+not\s+null/i);
  });

  it("enforces CORS origin allowlist while allowing native requests without Origin", async () => {
    const originalOrigins = [...env.corsAllowedOrigins];
    env.corsAllowedOrigins = ["https://admin.weresume.app"];
    try {
      const allowedRes = await request(app)
        .get("/api/health")
        .set("Origin", "https://admin.weresume.app");
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers["access-control-allow-origin"]).toBe("https://admin.weresume.app");

      const blockedRes = await request(app)
        .get("/api/health")
        .set("Origin", "https://evil.example.com");
      expect(blockedRes.status).toBe(200);
      expect(blockedRes.headers["access-control-allow-origin"]).toBeUndefined();

      const nativeRes = await request(app).get("/api/health");
      expect(nativeRes.status).toBe(200);
      expect(nativeRes.headers["access-control-allow-origin"]).toBeUndefined();
    } finally {
      env.corsAllowedOrigins = originalOrigins;
    }
  });

  it("skips background pollers when request-driven mode disables ENABLE_BACKGROUND_POLLERS", async () => {
    const originalEnabled = env.enableBackgroundPollers;
    env.enableBackgroundPollers = false;
    try {
      stopJobSyncScheduler();
      startJobSyncScheduler();
      startSyncWorker();
      expect(isJobSyncSchedulerActive()).toBe(false);
    } finally {
      stopJobSyncScheduler();
      await stopSyncWorker();
      env.enableBackgroundPollers = originalEnabled;
    }
  });

  it("provides a non-root Cloud Run Dockerfile and secret-excluding .dockerignore", () => {
    const rootDir = path.resolve(process.cwd(), "../..");
    const dockerfile = fs.readFileSync(path.join(rootDir, "Dockerfile"), "utf8");
    const dockerignore = fs.readFileSync(path.join(rootDir, ".dockerignore"), "utf8");

    expect(dockerfile).toContain("FROM node:22-slim AS builder");
    expect(dockerfile).toContain("FROM node:22-slim AS runner");
    expect(dockerfile).toContain("USER node");
    expect(dockerfile).toContain("PORT=8080");
    expect(dockerfile).toContain("HOST=0.0.0.0");
    expect(dockerfile).toContain('CMD ["node", "dist/index.js"]');

    expect(dockerignore).toContain(".env");
    expect(dockerignore).toContain("*.sqlite*");
    expect(dockerignore).toContain("*.jks");
    expect(dockerignore).toContain("apps/mobile");
  });

  it("configures Render Free Web Service safely with disabled pollers and Render URL fallback", () => {
    const flags = resolveRuntimeFlags(
      {
        RENDER: "true",
        RENDER_EXTERNAL_URL: "https://weresume-api.onrender.com/",
      },
      "production",
    );
    expect(flags.isRender).toBe(true);
    expect(flags.enableBackgroundPollers).toBe(false);
    expect(flags.appBaseUrl).toBe("https://weresume-api.onrender.com");

    const rootDir = path.resolve(process.cwd(), "../..");
    const renderYaml = fs.readFileSync(path.join(rootDir, "render.yaml"), "utf8");
    expect(renderYaml).toContain("runtime: docker");
    expect(renderYaml).toContain("plan: free");
    expect(renderYaml).toContain("region: oregon");
    expect(renderYaml).toContain("healthCheckPath: /api/health");
    expect(renderYaml).toContain("dockerfilePath: ./Dockerfile");
    expect(renderYaml).toContain("ENABLE_BACKGROUND_POLLERS");
    expect(renderYaml).toContain('value: "false"');
    expect(renderYaml).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY\s*\n\s*value:/);

    const easJson = fs.readFileSync(path.join(rootDir, "apps/mobile/eas.json"), "utf8");
    expect(easJson).toContain("https://weresume-api-us.onrender.com/api/v1");
    expect(easJson).not.toMatch(/http:\/\/(localhost|127\.0\.0\.1|10\.|172\.|192\.168\.)/);
  });

  it("enforces ownership on DELETE /api/v1/resumes/:id and cascades versions cleanly", async () => {
    const owner = await authenticateUser("resume-owner@weresume.test", "Resume Owner");
    const intruder = await authenticateUser("resume-intruder@weresume.test", "Resume Intruder");

    const genRes = await request(app)
      .post("/api/v1/resumes/generate")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .send({ title: "Backend Engineer Resume", targetRole: "Backend Engineer" });
    expect(genRes.status).toBe(201);
    const resumeId = genRes.body.resume.id as string;

    // Unauthenticated deletion rejected
    const unauth = await request(app).delete(`/api/v1/resumes/${resumeId}`);
    expect(unauth.status).toBe(401);

    // Cross-user deletion rejected
    const crossUser = await request(app)
      .delete(`/api/v1/resumes/${resumeId}`)
      .set("Authorization", `Bearer ${intruder.accessToken}`);
    expect(crossUser.status).toBe(404);

    // Owner still has the resume
    const ownerListBefore = await request(app)
      .get("/api/v1/resumes")
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(ownerListBefore.body.resumes).toHaveLength(1);

    // Owner deletion succeeds and removes resume + versions
    const delRes = await request(app)
      .delete(`/api/v1/resumes/${resumeId}`)
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body).toEqual({ deleted: true, resumeId });

    const ownerListAfter = await request(app)
      .get("/api/v1/resumes")
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(ownerListAfter.body.resumes).toHaveLength(0);
  });
});
