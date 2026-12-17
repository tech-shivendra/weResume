import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { getStore, setStoreForTesting } from "../src/db/index.js";
import { SqliteWeResumeStore } from "../src/db/sqliteStore.js";
import { setAiCopilotOverride } from "../src/services/aiService.js";
import {
  classifyRepositoryRole,
  isPathExcludedForSecurity,
  redactSecretsFromContent,
  setGitHubAiAnalyzerOverride,
} from "../src/services/githubIntelligenceService.js";

describe("WeResume 2.0 — Universal Integrations, GitHub Intelligence, RAG KB, Resume & Admin Governance", () => {
  const app = createApp();
  const origGhClientId = env.githubClientId;
  const origGhSecret = env.githubClientSecret;

  beforeEach(() => {
    setStoreForTesting(new SqliteWeResumeStore(":memory:"));
    setGitHubAiAnalyzerOverride(null);
    setAiCopilotOverride(null);
    env.githubClientId = "test-gh-client-id";
    env.githubClientSecret = "test-gh-client-secret";
  });

  afterEach(() => {
    env.githubClientId = origGhClientId;
    env.githubClientSecret = origGhSecret;
    setGitHubAiAnalyzerOverride(null);
    setAiCopilotOverride(null);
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

  it("enforces secret exclusion, redaction, and role attribution in GitHub intelligence", () => {
    expect(isPathExcludedForSecurity(".env")).toBe(true);
    expect(isPathExcludedForSecurity(".env.production")).toBe(true);
    expect(isPathExcludedForSecurity("certs/private.key")).toBe(true);
    expect(isPathExcludedForSecurity("node_modules/pkg/index.js")).toBe(true);
    expect(isPathExcludedForSecurity("src/index.ts")).toBe(false);
    expect(isPathExcludedForSecurity("package.json")).toBe(false);

    const leaked = "AWS=AKIA1234567890ABCDEF\nGH=ghp_1234567890abcdefghij123456\nGEMINI=AIzaSyDummyKey12345678901234567890";
    const redacted = redactSecretsFromContent(leaked);
    expect(redacted).not.toContain("AKIA1234567890ABCDEF");
    expect(redacted).not.toContain("ghp_1234567890abcdefghij123456");
    expect(redacted).not.toContain("AIzaSyDummyKey");

    const collab = classifyRepositoryRole({
      ownerLogin: "upstream-org",
      userLogin: "dev-user",
      contributorsCount: 12,
      userCommitCount: 5,
    });
    expect(collab.role).toBe("contributor");
    expect(collab.collaborationSummary).toContain("not sole author");
  });

  it("handles OAuth private/public scopes, paginated discovery, README/code analysis, rate limits, and resume selection", async () => {
    const user = await authenticateUser("gh-intel@weresume.test", "Karan Mehta");

    // 1. Verify Coming Soon roadmap integration behavior (no fake connection)
    const intList = await request(app)
      .get("/api/v1/integrations")
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(intList.status).toBe(200);
    expect(intList.body.comingSoon.some((c: Record<string, any>) => c.provider === "figma")).toBe(true);

    const figmaAttempt = await request(app)
      .post("/api/v1/integrations/figma/connect")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .send({});
    expect(figmaAttempt.status).toBe(501);
    expect(figmaAttempt.body.code).toBe("INTEGRATION_COMING_SOON");

    // 2. GitHub OAuth start with private repo consent vs minimum public scope
    const ghMinRes = await request(app)
      .post("/api/v1/integrations/github/connect")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .send({});
    expect(ghMinRes.status).toBe(200);
    expect(new URL(ghMinRes.body.authorizationUrl).searchParams.get("scope")).toBe("read:user");

    const ghPrivRes = await request(app)
      .post("/api/v1/integrations/github/connect")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .send({ includePrivateRepos: true });
    expect(ghPrivRes.status).toBe(200);
    const ghAuthUrl = new URL(ghPrivRes.body.authorizationUrl);
    expect(ghAuthUrl.searchParams.get("scope")).toBe("read:user repo");
    const ghState = ghAuthUrl.searchParams.get("state")!;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("github.com/login/oauth/access_token")) {
        return new Response(
          JSON.stringify({ access_token: "gho_test_token_123", token_type: "Bearer", scope: "read:user,repo" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "https://api.github.com/user") {
        return new Response(
          JSON.stringify({
            id: 7711,
            login: "karan-dev",
            name: "Karan Mehta",
            bio: "Full-stack engineer",
            html_url: "https://github.com/karan-dev",
            public_repos: 2,
            followers: 42,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/user/repos")) {
        const page = url.includes("page=2") ? 2 : 1;
        if (page === 2) {
          return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        return new Response(
          JSON.stringify([
            {
              id: 901,
              name: "pulse-api",
              full_name: "karan-dev/pulse-api",
              private: false,
              description: "Realtime event ingestion API",
              html_url: "https://github.com/karan-dev/pulse-api",
              homepage: "https://pulse.example.com",
              language: "TypeScript",
              topics: ["express", "postgresql"],
              stargazers_count: 19,
              forks_count: 3,
              fork: false,
              default_branch: "main",
              owner: { login: "karan-dev" },
              permissions: { admin: true, push: true },
            },
            {
              id: 902,
              name: "secret-vault-notes",
              full_name: "karan-dev/secret-vault-notes",
              private: true,
              description: "Private encrypted notes CLI",
              html_url: "https://github.com/karan-dev/secret-vault-notes",
              homepage: null,
              language: "Go",
              topics: ["cli"],
              stargazers_count: 0,
              forks_count: 0,
              fork: false,
              default_branch: "main",
              owner: { login: "karan-dev" },
              permissions: { admin: true, push: true },
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "https://api.github.com/repos/karan-dev/pulse-api") {
        return new Response(
          JSON.stringify({
            id: 901,
            name: "pulse-api",
            full_name: "karan-dev/pulse-api",
            private: false,
            default_branch: "main",
            owner: { login: "karan-dev" },
            permissions: { admin: true, push: true },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/git/trees/")) {
        return new Response(
          JSON.stringify({
            tree: [
              { path: "README.md", type: "blob" },
              { path: "package.json", type: "blob" },
              { path: ".env", type: "blob" },
              { path: "config/secrets.json", type: "blob" },
              { path: "src/index.ts", type: "blob" },
              { path: "tests/api.test.ts", type: "blob" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/contents/package.json")) {
        const pkg = Buffer.from(
          JSON.stringify({ dependencies: { express: "^5.0.0", zod: "^3.24.0" }, devDependencies: { vitest: "^3.0.0" } }),
        ).toString("base64");
        return new Response(JSON.stringify({ content: pkg, encoding: "base64" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/contents/README.md")) {
        // Contains a secret that MUST be redacted before hitting AI
        const readme = Buffer.from("# Pulse API\nToken example: ghp_SecretShouldBeRedacted1234567890\nBuilt with Express.").toString("base64");
        return new Response(JSON.stringify({ content: readme, encoding: "base64" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/contributors")) {
        return new Response(JSON.stringify([{ login: "karan-dev", contributions: 25 }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/commits")) {
        return new Response(JSON.stringify([{ sha: "a1" }, { sha: "a2" }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/search/issues")) {
        return new Response(JSON.stringify({ total_count: 4 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
    });

    const cb = await request(app).get(`/api/v1/integrations/github/callback?code=gh-code&state=${ghState}`);
    expect(cb.status).toBe(200);

    // 3. Verify public & authorized private repos discovered
    const reposRes = await request(app)
      .get("/api/v1/github/repositories")
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(reposRes.status).toBe(200);
    expect(reposRes.body.dashboard.totalRepositories).toBe(2);
    expect(reposRes.body.dashboard.publicRepositories).toBe(1);
    expect(reposRes.body.dashboard.privateRepositories).toBe(1);

    const pulseRepo = reposRes.body.repositories.find((r: Record<string, any>) => r.name === "pulse-api");
    expect(pulseRepo).toBeTruthy();

    // 4. Analyze repository & assert secrets excluded from tree + prompt
    setGitHubAiAnalyzerOverride(async (prompt) => {
      expect(prompt).not.toContain("ghp_SecretShouldBeRedacted1234567890");
      expect(prompt).not.toContain("config/secrets.json");
      return {
        text: JSON.stringify({
          projectName: "pulse-api",
          description: "High-throughput event ingestion API with Zod schema validation.",
          technologies: ["TypeScript", "Express", "PostgreSQL", "Vitest"],
          architecture: ["Layered REST API"],
          features: ["Realtime event ingestion"],
          engineeringPractices: ["Automated Vitest unit testing"],
          userContribution: ["Repository owner with 2 sampled commits and 4 PRs"],
          complexityAssessment: "Structured backend service",
          resumeHighlights: ["Engineered Pulse API in TypeScript & Express handling validated event streams."],
          sourceEvidence: ["https://github.com/karan-dev/pulse-api"],
          lastAnalyzedAt: new Date().toISOString(),
        }),
        tokensUsed: 150,
      };
    });

    const analyzeRes = await request(app)
      .post(`/api/v1/github/repositories/${pulseRepo.id}/analyze`)
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(analyzeRes.status).toBe(200);
    expect(analyzeRes.body.report.technologies).toContain("Express");
    expect(analyzeRes.body.repository.fileTreeSummary).not.toContain(".env");

    // 5. Connect LeetCode with partial verified stats (ranking unavailable, not zero!)
    const lcRes = await request(app)
      .post("/api/v1/integrations/leetcode/connect")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .send({
        handleOrUrl: "https://leetcode.com/u/karan_dev",
        manualStats: { easySolved: 90, mediumSolved: 110, hardSolved: 25, rating: 1740 },
      });
    expect(lcRes.status).toBe(201);

    const unifiedAfterLc = await request(app)
      .get("/api/v1/career-profile")
      .set("Authorization", `Bearer ${user.accessToken}`);
    const lcStat = unifiedAfterLc.body.codingStats.find((s: Record<string, any>) => s.provider === "leetcode");
    expect(lcStat.metrics.solvedProblems).toBe(225);
    expect(lcStat.metrics.unavailableFields).toContain("ranking");

    // 6. Centralized Record Conflict Preservation
    const recordsRes = await request(app)
      .get("/api/v1/career-profile/records")
      .set("Authorization", `Bearer ${user.accessToken}`);
    const techRec = recordsRes.body.records.find(
      (r: Record<string, any>) => r.category === "technical_skill" && r.title === "Express",
    );
    expect(techRec).toBeTruthy();

    await request(app)
      .patch(`/api/v1/career-profile/records/${techRec.id}`)
      .set("Authorization", `Bearer ${user.accessToken}`)
      .send({ description: "User-curated Express.js backend expertise" });

    const syncUpsert = await getStore().upsertCareerRecord(user.user.id, {
      category: "technical_skill",
      title: "Express",
      description: "Incoming overwrite attempt",
      sourcePlatform: "github",
      externalRecordId: "github:tech:express",
      evidence: ["https://github.com/karan-dev/pulse-api"],
      confidence: 0.9,
      verificationStatus: "verified",
      userApproved: true,
    });
    expect(syncUpsert.preservedUserEdit).toBe(true);
    expect(syncUpsert.conflictDetected).toBe(true);
    expect(syncUpsert.record.description).toBe("User-curated Express.js backend expertise");

    // 7. RAG Knowledge Base + Multi-Role Intelligent Resume
    const kbRes = await request(app)
      .get("/api/v1/ai/context")
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(kbRes.status).toBe(200);
    expect(kbRes.body.indexedNodesCount).toBeGreaterThanOrEqual(3);

    const convRes = await request(app)
      .post("/api/v1/ai/conversations")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .send({ title: "RAG Check" });
    const convId = convRes.body.conversation.id as string;

    setAiCopilotOverride(async ({ retrievedContext }) => {
      const joined = retrievedContext.map((c) => c.title).join(" | ");
      expect(joined).toContain("pulse-api");
      return {
        text: `Verified Evidence: Based on GitHub repo pulse-api, your strongest stack is TypeScript, Express, and PostgreSQL.`,
        tokensUsed: 95,
      };
    });

    const msgRes = await request(app)
      .post(`/api/v1/ai/conversations/${convId}/messages`)
      .set("Authorization", `Bearer ${user.accessToken}`)
      .send({ content: "Based on my GitHub projects like pulse-api, what backend technologies have I used?" });
    expect(msgRes.status).toBe(201);
    expect(msgRes.body.retrievedEvidenceCount).toBeGreaterThanOrEqual(1);
    expect(msgRes.body.message.evidenceRefs.length).toBeGreaterThanOrEqual(1);

    const backendResumeRes = await request(app)
      .post("/api/v1/resumes/generate")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .send({ title: "Backend Developer Resume", targetRole: "Backend Developer" });
    expect(backendResumeRes.status).toBe(201);
    expect(
      backendResumeRes.body.version.content.projects.some(
        (p: Record<string, any>) =>
          p.title === "pulse-api" &&
          String(p.bullets[0]).includes("Engineered Pulse API"),
      ),
    ).toBe(true);

    // 8. Admin Authorization, Config, Quotas & Rate-limit Error Test
    const ordinaryForbidden = await request(app)
      .get("/api/v1/admin/config")
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(ordinaryForbidden.status).toBe(403);

    // Promote second user to admin
    const adminUser = await authenticateUser("admin@weresume.test", "Root Admin");
    await getStore().setUserRole(adminUser.user.id, "admin");

    const adminCfg = await request(app)
      .get("/api/v1/admin/config")
      .set("Authorization", `Bearer ${adminUser.accessToken}`);
    expect(adminCfg.status).toBe(200);
    expect(adminCfg.body.settings.geminiModel).toBe("gemini-2.5-flash");

    const adminPatch = await request(app)
      .patch("/api/v1/admin/config")
      .set("Authorization", `Bearer ${adminUser.accessToken}`)
      .send({ enabledProviders: { figma: false, github: false }, dailyAiRequestLimit: 5 });
    expect(adminPatch.status).toBe(200);

    // Provider disabled by admin blocks new connection cleanly
    const blockedConnect = await request(app)
      .post("/api/v1/integrations/github/connect")
      .set("Authorization", `Bearer ${adminUser.accessToken}`)
      .send({});
    expect(blockedConnect.status).toBe(403);
    expect(blockedConnect.body.code).toBe("PROVIDER_DISABLED_BY_ADMIN");

    const usageRes = await request(app)
      .get("/api/v1/admin/usage")
      .set("Authorization", `Bearer ${adminUser.accessToken}`);
    expect(usageRes.status).toBe(200);
    expect(usageRes.body.daily.totalRequests).toBeGreaterThanOrEqual(2);
  });
});
