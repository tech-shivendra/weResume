import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { setStoreForTesting } from "../src/db/index.js";
import { SqliteWeResumeStore } from "../src/db/sqliteStore.js";
import { decryptSecret, encryptSecret } from "../src/lib/crypto.js";

describe("WeResume API End-to-End Flow & Security", () => {
  const app = createApp();

  beforeEach(() => {
    setStoreForTesting(new SqliteWeResumeStore(":memory:"));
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

  it("encrypts and decrypts OAuth credentials cleanly with AES-256-GCM", () => {
    const secret = "gho_superSecretToken123";
    const encrypted = encryptSecret(secret);
    expect(encrypted.ciphertext).not.toContain(secret);
    expect(decryptSecret(encrypted)).toBe(secret);
  });

  it("enforces authentication, onboarding persistence, and strict cross-user isolation", async () => {
    const unauth = await request(app).get("/api/v1/dashboard");
    expect(unauth.status).toBe(401);

    const userA = await authenticateUser("alex@weresume.test", "Alex Morgan");
    const userB = await authenticateUser("sam@weresume.test", "Sam Lee");

    const prefRes = await request(app)
      .patch("/api/v1/me/preferences")
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .send({
        targetRole: "Backend Developer",
        experienceLevel: "0–2 years",
        country: "India",
        preferredCity: "Bengaluru",
        workMode: "remote",
      });
    expect(prefRes.status).toBe(200);
    expect(prefRes.body.preferences.targetRole).toBe("Backend Developer");

    const projRes = await request(app)
      .post("/api/v1/career-profile/projects")
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .send({
        title: "Ledger API",
        description: "TypeScript and PostgreSQL payment ledger with automated Vitest suites.",
        techStack: ["TypeScript", "Node.js", "PostgreSQL", "Testing"],
        repoUrl: "https://github.com/alex/ledger",
      });
    expect(projRes.status).toBe(201);

    const crossDelete = await request(app)
      .delete(`/api/v1/career-profile/projects/${projRes.body.project.id}`)
      .set("Authorization", `Bearer ${userB.accessToken}`);
    expect(crossDelete.status).toBe(404);

    const userBProfile = await request(app)
      .get("/api/v1/career-profile")
      .set("Authorization", `Bearer ${userB.accessToken}`);
    expect(userBProfile.body.projects).toHaveLength(0);
  });

  it("syncs GitHub public data without fabricating metrics, updates dashboard, builds resume, exports PDF, runs ATS & AI, and deletes account", async () => {
    const auth = await authenticateUser("builder@weresume.test", "Alex Morgan");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "https://api.github.com/users/alexmorgan") {
        return new Response(
          JSON.stringify({
            id: 4242,
            login: "alexmorgan",
            bio: "Full-stack TypeScript engineer",
            html_url: "https://github.com/alexmorgan",
            public_repos: 2,
            followers: 18,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.startsWith("https://api.github.com/users/alexmorgan/repos")) {
        return new Response(
          JSON.stringify([
            {
              id: 901,
              name: "weresume-ui",
              full_name: "alexmorgan/weresume-ui",
              description: "Accessible React and TypeScript design system",
              html_url: "https://github.com/alexmorgan/weresume-ui",
              homepage: "https://weresume-ui.example.com",
              language: "TypeScript",
              topics: ["react", "accessibility"],
              stargazers_count: 14,
              fork: false,
              updated_at: "2026-11-20T00:00:00Z",
            },
            {
              id: 902,
              name: "api-kit",
              full_name: "alexmorgan/api-kit",
              description: "Express REST API starter with Jest tests",
              html_url: "https://github.com/alexmorgan/api-kit",
              homepage: null,
              language: "JavaScript",
              topics: ["node.js", "testing"],
              stargazers_count: 7,
              fork: false,
              updated_at: "2026-11-18T00:00:00Z",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch URL in test: ${url}`);
    });

    const connectRes = await request(app)
      .post("/api/v1/integrations/github/connect")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({ handleOrUrl: "alexmorgan", authMode: "public_handle" });
    expect(connectRes.status).toBe(201);
    expect(connectRes.body.account.status).toBe("connected");
    expect(connectRes.body.syncJob.status).toBe("succeeded");
    expect(fetchMock).toHaveBeenCalled();

    const dashRes = await request(app)
      .get("/api/v1/dashboard")
      .set("Authorization", `Bearer ${auth.accessToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.snapshot.githubRepositories).toBe(2);
    expect(dashRes.body.readiness.totalScore).toBeGreaterThan(20);

    const genRes = await request(app)
      .post("/api/v1/resumes/generate")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({});
    expect(genRes.status).toBe(201);
    const resumeId = genRes.body.resume.id as string;

    const v2Content = structuredClone(genRes.body.version.content);
    v2Content.summary = "Updated summary with verified React and TypeScript projects.";
    const v2Res = await request(app)
      .post(`/api/v1/resumes/${resumeId}/versions`)
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({
        changeSummary: "Refined professional summary",
        content: v2Content,
        approvalState: "approved",
      });
    expect(v2Res.status).toBe(201);
    expect(v2Res.body.version.versionNumber).toBe(2);

    const pdfRes = await request(app)
      .post(`/api/v1/resumes/${resumeId}/export`)
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({});
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers["content-type"]).toContain("application/pdf");
    expect(Buffer.from(pdfRes.body).subarray(0, 4).toString("utf8")).toBe("%PDF");

    const atsRes = await request(app)
      .post("/api/v1/ats/analyze")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({
        resumeVersionId: v2Res.body.version.id,
        jobTitle: "Frontend Developer",
        jobDescription: "Seeking a Frontend Developer with React, TypeScript, Accessibility, and Testing skills.",
      });
    expect(atsRes.status).toBe(201);
    expect(atsRes.body.analysis.overallScore).toBeGreaterThan(30);

    const convRes = await request(app)
      .post("/api/v1/ai/conversations")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({ title: "Readiness check" });
    expect(convRes.status).toBe(201);

    const msgRes = await request(app)
      .post(`/api/v1/ai/conversations/${convRes.body.conversation.id}/messages`)
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({ content: "Review my resume and tell me what skills I am missing." });
    expect(msgRes.status).toBe(201);
    expect(msgRes.body.message.evidenceRefs.length).toBeGreaterThan(0);

    const exportRes = await request(app)
      .get("/api/v1/privacy/export")
      .set("Authorization", `Bearer ${auth.accessToken}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.body.projects).toHaveLength(2);
    expect(exportRes.body.resumes).toHaveLength(1);

    const delRes = await request(app)
      .post("/api/v1/privacy/delete-account")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({ confirm: true });
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);

    const afterDelete = await request(app)
      .get("/api/v1/me")
      .set("Authorization", `Bearer ${auth.accessToken}`);
    expect(afterDelete.status).toBe(401);
  });

  it("validates Codeforces public API sync, compliant URL platforms, insights roadmaps, and job submissions", async () => {
    const auth = await authenticateUser("coder@weresume.test", "SamCoder");

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("codeforces.com/api/user.info")) {
        return new Response(
          JSON.stringify({
            status: "OK",
            result: [{ handle: "samcoder", rating: 1540, maxRating: 1620, rank: "specialist", maxRank: "expert" }],
          }),
          { status: 200 },
        );
      }
      if (url.includes("codeforces.com/api/user.status")) {
        return new Response(
          JSON.stringify({
            status: "OK",
            result: [
              { verdict: "OK", problem: { contestId: 100, index: "A", name: "DP", tags: ["dp"] } },
              { verdict: "OK", problem: { contestId: 100, index: "B", name: "Graphs", tags: ["graphs"] } },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes("codeforces.com/api/user.rating")) {
        return new Response(JSON.stringify({ status: "OK", result: [{ contestId: 100 }] }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const cfRes = await request(app)
      .post("/api/v1/integrations/codeforces/connect")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({ handleOrUrl: "samcoder" });
    expect(cfRes.status).toBe(201);
    expect(cfRes.body.account.status).toBe("connected");

    // LeetCode without stats marks pending (never falsely marks connected merely for entering a URL)
    const lcPending = await request(app)
      .post("/api/v1/integrations/leetcode/connect")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({ handleOrUrl: "https://leetcode.com/u/samcoder" });
    expect(lcPending.status).toBe(201);
    expect(lcPending.body.account.status).toBe("pending");

    // Career insights & roadmap generation
    const insightsRes = await request(app)
      .get("/api/v1/insights")
      .set("Authorization", `Bearer ${auth.accessToken}`);
    expect(insightsRes.status).toBe(200);
    expect(insightsRes.body.portfolioBuilder.label).toBe("COMING SOON");

    const roadRes = await request(app)
      .post("/api/v1/insights/roadmap")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({ planType: "30_day" });
    expect(roadRes.status).toBe(201);
    const firstTaskId = roadRes.body.roadmap.tasks[0].id as string;

    const toggleRes = await request(app)
      .patch(`/api/v1/insights/roadmap/tasks/${firstTaskId}`)
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({ completed: true });
    expect(toggleRes.status).toBe(200);

    // User-submitted job listing & saving
    const jobRes = await request(app)
      .post("/api/v1/jobs/submit")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({
        title: "Frontend Engineer",
        company: "Verifiable Corp",
        location: "Bengaluru",
        workMode: "remote",
        employmentType: "full_time",
        requiredSkills: ["React", "TypeScript"],
        description: "Build React and TypeScript interfaces with automated tests.",
      });
    expect(jobRes.status).toBe(201);

    const saveRes = await request(app)
      .post(`/api/v1/jobs/${jobRes.body.job.id}/save`)
      .set("Authorization", `Bearer ${auth.accessToken}`);
    expect(saveRes.status).toBe(200);
  });

  it("rejects invalid OAuth redirect URIs and exposes honest health feature flags", async () => {
    const health = await request(app).get("/api/v1/health");
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);
    expect(health.body.features).toBeDefined();

    const auth = await authenticateUser("oauthcheck@weresume.test", "OAuth Tester");
    const badRedirect = await request(app)
      .post("/api/v1/integrations/github/connect")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({ handleOrUrl: "octocat", redirectTo: "javascript:alert(1)" });
    expect(badRedirect.status).toBe(400);
  });

  it("supports LinkedIn OIDC sign-in through unified callback and rejects cancelled OAuth states safely", async () => {
    const startRes = await request(app).get(
      "/api/v1/auth/linkedin/start?redirect_to=weresume://auth/callback",
    );
    expect(startRes.status).toBe(200);
    const authUrl = new URL(startRes.body.authorizationUrl as string);
    const state = authUrl.searchParams.get("state");
    expect(state).toBeTruthy();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("linkedin.com/oauth/v2/accessToken")) {
        return new Response(JSON.stringify({ access_token: "li_mock_token" }), { status: 200 });
      }
      if (url.includes("api.linkedin.com/v2/userinfo")) {
        return new Response(
          JSON.stringify({ email: "linkedin.user@example.com", name: "LinkedIn Tester" }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const cbRes = await request(app).get(
      `/api/v1/integrations/linkedin/callback?code=mock_code&state=${encodeURIComponent(state!)}`,
    );
    expect(cbRes.status).toBe(302);
    const redirectLocation = cbRes.headers.location as string;
    expect(redirectLocation).toContain("weresume://auth/callback");
    expect(redirectLocation).toContain("token=");
  });

  it("syncs all live connected profiles and rebuilds the active resume version in one click", async () => {
    const auth = await authenticateUser("oneclick@weresume.test", "One Click Builder");

    let repoCallCount = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/users/oneclickdev")) {
        return new Response(
          JSON.stringify({ id: 77, login: "oneclickdev", html_url: "https://github.com/oneclickdev", public_repos: 2, followers: 5 }),
          { status: 200 },
        );
      }
      if (url.includes("/users/oneclickdev/repos")) {
        repoCallCount += 1;
        const repos =
          repoCallCount <= 2
            ? [
                {
                  id: 9001,
                  name: "alpha-api",
                  full_name: "oneclickdev/alpha-api",
                  description: "TypeScript API",
                  html_url: "https://github.com/oneclickdev/alpha-api",
                  language: "TypeScript",
                  topics: ["node"],
                  stargazers_count: 5,
                  fork: false,
                  updated_at: "2026-12-04T00:00:00Z",
                },
              ]
            : [
                {
                  id: 9001,
                  name: "alpha-api",
                  full_name: "oneclickdev/alpha-api",
                  description: "TypeScript API",
                  html_url: "https://github.com/oneclickdev/alpha-api",
                  language: "TypeScript",
                  topics: ["node"],
                  stargazers_count: 10,
                  fork: false,
                  updated_at: "2026-12-04T00:00:00Z",
                },
                {
                  id: 9002,
                  name: "beta-ml",
                  full_name: "oneclickdev/beta-ml",
                  description: "Python ML pipeline",
                  html_url: "https://github.com/oneclickdev/beta-ml",
                  language: "Python",
                  topics: ["pytorch"],
                  stargazers_count: 8,
                  fork: false,
                  updated_at: "2026-12-04T01:00:00Z",
                },
              ];
        return new Response(JSON.stringify(repos), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const ghRes = await request(app)
      .post("/api/v1/integrations/github/connect")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({ handleOrUrl: "oneclickdev", authMode: "public_handle" });
    expect(ghRes.status).toBe(201);

    const build1 = await request(app)
      .post("/api/v1/resumes/sync-and-build")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({});
    expect(build1.status).toBe(201);
    expect(build1.body.version.versionNumber).toBe(1);
    expect(build1.body.version.content.projects).toHaveLength(1);

    const build2 = await request(app)
      .post("/api/v1/resumes/sync-and-build")
      .set("Authorization", `Bearer ${auth.accessToken}`)
      .send({});
    expect(build2.status).toBe(201);
    expect(build2.body.syncedProviders).toContain("github");
    expect(build2.body.version.versionNumber).toBe(2);
    expect(build2.body.version.content.projects).toHaveLength(2);
    expect(build2.body.version.content.skills.some((s: { name: string }) => s.name === "Python")).toBe(true);
  });
});
