import crypto from "node:crypto";
import PDFDocument from "pdfkit";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { getStore, setStoreForTesting } from "../src/db/index.js";
import { SqliteWeResumeStore } from "../src/db/sqliteStore.js";
import { clearLinkedInJwksCache, verifyLinkedInIdToken } from "../src/lib/linkedinOidc.js";
import { setProfileExtractorOverride } from "../src/services/profileImportService.js";

function buildTestPdfBuffer(lines: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument();
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    lines.forEach((line) => doc.fontSize(12).text(line));
    doc.end();
  });
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function signTestJwt(params: {
  privateKey: crypto.KeyObject;
  kid: string;
  alg?: string;
  payload: Record<string, unknown>;
}): string {
  const header = base64UrlEncode(
    JSON.stringify({
      alg: params.alg ?? "RS256",
      typ: "JWT",
      kid: params.kid,
    }),
  );
  const body = base64UrlEncode(JSON.stringify(params.payload));
  const signingInput = `${header}.${body}`;
  if (params.alg === "none") {
    return `${signingInput}.`;
  }
  const sig = crypto.sign("RSA-SHA256", Buffer.from(signingInput, "utf8"), params.privateKey);
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

describe("Hybrid LinkedIn OIDC & AI Profile Import Engine", () => {
  const app = createApp();
  const originalClientId = env.linkedinClientId;
  const originalClientSecret = env.linkedinClientSecret;
  const originalRedirectUri = env.linkedinRedirectUri;

  beforeEach(() => {
    setStoreForTesting(new SqliteWeResumeStore(":memory:"));
    clearLinkedInJwksCache();
    setProfileExtractorOverride(null);
    env.linkedinClientId = "test-linkedin-client-id";
    env.linkedinClientSecret = "test-linkedin-client-secret";
    env.linkedinRedirectUri = "http://localhost:4000/api/v1/linkedin/callback";
  });

  afterEach(() => {
    env.linkedinClientId = originalClientId;
    env.linkedinClientSecret = originalClientSecret;
    env.linkedinRedirectUri = originalRedirectUri;
    setProfileExtractorOverride(null);
    clearLinkedInJwksCache();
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

  it("1-5. handles LinkedIn OAuth start, state/nonce JWKS verification, status, and disconnect", async () => {
    const user = await authenticateUser("oidc@weresume.test", "Asha Rao");

    const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = publicKey.export({ format: "jwk" }) as crypto.JsonWebKey;
    const kid = "linkedin-test-key-1";

    // Initial status is not_connected
    const initialStatus = await request(app)
      .get("/api/v1/linkedin/status")
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(initialStatus.status).toBe(200);
    expect(initialStatus.body.status).toBe("not_connected");
    expect(initialStatus.body.connected).toBe(false);

    // Start OAuth connect
    const startRes = await request(app)
      .post("/api/v1/linkedin/start")
      .set("Authorization", `Bearer ${user.accessToken}`)
      .send({});
    expect(startRes.status).toBe(200);
    expect(startRes.body.requiresRedirect).toBe(true);

    const authUrl = new URL(startRes.body.authorizationUrl);
    expect(authUrl.origin + authUrl.pathname).toBe("https://www.linkedin.com/oauth/v2/authorization");
    expect(authUrl.searchParams.get("scope")).toBe("openid profile email");
    const state = authUrl.searchParams.get("state")!;
    const nonce = authUrl.searchParams.get("nonce")!;
    expect(state.length).toBeGreaterThan(10);
    expect(nonce.length).toBeGreaterThan(10);

    // Reject invalid/tampered OAuth state
    const badStateRes = await request(app).get("/api/v1/linkedin/callback?code=abc&state=tampered-state");
    expect(badStateRes.status).toBe(400);

    // Mock JWKS, token exchange, and /v2/userinfo
    const nowSec = Math.floor(Date.now() / 1000);
    const validIdToken = signTestJwt({
      privateKey,
      kid,
      payload: {
        iss: "https://www.linkedin.com/oauth",
        aud: env.linkedinClientId,
        sub: "li-sub-998877",
        exp: nowSec + 600,
        iat: nowSec,
        nonce,
        email: "asha.rao@example.com",
        email_verified: true,
        name: "Asha Rao",
      },
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/oauth/v2/accessToken")) {
        return new Response(
          JSON.stringify({
            access_token: "li-access-token-secret",
            expires_in: 3600,
            scope: "openid profile email",
            id_token: validIdToken,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/oauth/openid/jwks")) {
        return new Response(JSON.stringify({ keys: [{ ...jwk, kid, alg: "RS256", use: "sig" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/v2/userinfo")) {
        return new Response(
          JSON.stringify({
            sub: "li-sub-998877",
            name: "Asha Rao",
            email: "asha.rao@example.com",
            email_verified: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    // Complete callback without redirect param (API JSON response)
    const savedBefore = await getStore().consumeOAuthState(state, "linkedin");
    expect(savedBefore).not.toBeNull();
    // Re-insert state without redirectTo so JSON response is verified cleanly
    await getStore().saveOAuthState({
      ...savedBefore!,
      redirectTo: null,
    });

    const cbRes = await request(app).get(`/api/v1/linkedin/callback?code=auth-code-1&state=${state}`);
    expect(cbRes.status).toBe(200);
    expect(cbRes.body.connected).toBe(true);
    expect(cbRes.body.account.externalUserId).toBe("li-sub-998877");
    expect(cbRes.body.account.metadata.identityOnly).toBe(true);

    // Status reflects connected OIDC identity
    const connectedStatus = await request(app)
      .get("/api/v1/linkedin/status")
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(connectedStatus.status).toBe(200);
    expect(connectedStatus.body.connected).toBe(true);
    expect(connectedStatus.body.identityOnly).toBe(true);
    expect(connectedStatus.body.identity.subjectId).toBe("li-sub-998877");
    expect(connectedStatus.body.identity.email).toBe("asha.rao@example.com");

    // Verify negative OIDC checks: wrong nonce, expired token, alg=none
    const badNonceToken = signTestJwt({
      privateKey,
      kid,
      payload: {
        iss: "https://www.linkedin.com/oauth",
        aud: env.linkedinClientId,
        sub: "li-sub-998877",
        exp: nowSec + 600,
        iat: nowSec,
        nonce: "wrong-nonce",
      },
    });
    await expect(
      verifyLinkedInIdToken({ idToken: badNonceToken, expectedNonce: nonce }),
    ).rejects.toMatchObject({ code: "INVALID_ID_TOKEN" });

    const expiredToken = signTestJwt({
      privateKey,
      kid,
      payload: {
        iss: "https://www.linkedin.com/oauth",
        aud: env.linkedinClientId,
        sub: "li-sub-998877",
        exp: nowSec - 60,
        iat: nowSec - 120,
        nonce,
      },
    });
    await expect(
      verifyLinkedInIdToken({ idToken: expiredToken, expectedNonce: nonce }),
    ).rejects.toMatchObject({ code: "INVALID_ID_TOKEN" });

    const algNoneToken = signTestJwt({
      privateKey,
      kid,
      alg: "none",
      payload: {
        iss: "https://www.linkedin.com/oauth",
        aud: env.linkedinClientId,
        sub: "li-sub-998877",
        exp: nowSec + 600,
        iat: nowSec,
        nonce,
      },
    });
    await expect(
      verifyLinkedInIdToken({ idToken: algNoneToken, expectedNonce: nonce }),
    ).rejects.toMatchObject({ code: "INVALID_ID_TOKEN" });

    // Disconnect removes connection & encrypted token
    const discRes = await request(app)
      .post("/api/v1/linkedin/disconnect")
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(discRes.status).toBe(200);
    expect(discRes.body.disconnected).toBe(true);

    const afterDiscStatus = await request(app)
      .get("/api/v1/linkedin/status")
      .set("Authorization", `Bearer ${user.accessToken}`);
    expect(afterDiscStatus.body.status).toBe("not_connected");
  });

  it("6-17. runs independent PDF & text import, handles invalid PDF/AI JSON, detects duplicates, edits, approves, persists into Resume Builder, enforces ownership & deletes", async () => {
    const userA = await authenticateUser("import-a@weresume.test", "Riya Kapoor");
    const userB = await authenticateUser("import-b@weresume.test", "Vikram Jain");

    // Pre-populate one existing skill and one experience on User A to test duplicate detection
    await request(app)
      .post("/api/v1/career-profile/skills")
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .send({ name: "TypeScript", level: "strong" });

    await request(app)
      .post("/api/v1/career-profile/experiences")
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .send({
        title: "Software Engineer",
        company: "Acme Corp",
        startDate: "2023-01",
        isCurrent: true,
        description: "Built distributed APIs",
      });

    // 6a. Reject unsupported format
    const badMimeRes = await request(app)
      .post("/api/v1/profile-imports/upload")
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .field("consentAccepted", "true")
      .attach("profilePdf", Buffer.from("not-an-image"), {
        filename: "avatar.png",
        contentType: "image/png",
      });
    expect(badMimeRes.status).toBe(400);
    expect(badMimeRes.body.code).toBe("UNSUPPORTED_FILE_FORMAT");

    // 6b. Reject invalid PDF magic signature
    const badPdfRes = await request(app)
      .post("/api/v1/profile-imports/upload")
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .field("consentAccepted", "true")
      .attach("profilePdf", Buffer.from("HELLO NOT A REAL PDF CONTENT AT ALL"), {
        filename: "fake.pdf",
        contentType: "application/pdf",
      });
    expect(badPdfRes.status).toBe(400);
    expect(badPdfRes.body.code).toBe("INVALID_PDF");

    // 7a. Reject text import without explicit consent
    const noConsentRes = await request(app)
      .post("/api/v1/profile-imports/text")
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .send({
        source: "linkedin_text",
        rawText: "Riya Kapoor\nBackend Engineer with TypeScript, PostgreSQL, and Node.js expertise.",
        consentAccepted: false,
      });
    expect(noConsentRes.status).toBe(400);

    // 10a. Reject invalid AI JSON cleanly and mark job failed
    setProfileExtractorOverride(async () => "NOT VALID JSON {");
    const badAiRes = await request(app)
      .post("/api/v1/profile-imports/text")
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .send({
        source: "linkedin_text",
        consentAccepted: true,
        rawText: "Riya Kapoor - Senior Backend Engineer at Acme Corp building APIs with TypeScript and Node.js.",
      });
    expect(badAiRes.status).toBe(502);
    expect(badAiRes.body.code).toBe("INVALID_AI_JSON");

    const jobsAfterFail = await request(app)
      .get("/api/v1/profile-imports/jobs")
      .set("Authorization", `Bearer ${userA.accessToken}`);
    expect(jobsAfterFail.body.jobs[0].status).toBe("failed");
    expect(jobsAfterFail.body.jobs[0].transientInputText).toBeNull();

    // 8-9. Valid real PDF generated with PDFKit + partial structured AI response
    setProfileExtractorOverride(async ({ documentText }) => {
      expect(documentText).toContain("Riya Kapoor");
      expect(documentText).toContain("PostgreSQL");
      return JSON.stringify({
        personalInfo: {
          originalValue: "Riya Kapoor | Staff Backend Engineer | Bengaluru",
          normalizedValue: {
            fullName: "Riya Kapoor",
            headline: "Staff Backend Engineer",
            location: "Bengaluru, India",
          },
          confidenceScore: 0.94,
        },
        professionalSummary: {
          originalValue: "Backend engineer scaling resilient services.",
          normalizedValue: "Backend engineer scaling resilient TypeScript and PostgreSQL services.",
          confidenceScore: 0.9,
        },
        skills: [
          {
            originalValue: "TypeScript",
            normalizedValue: { name: "TypeScript", kind: "technical", category: "language" },
            confidenceScore: 0.95,
          },
          {
            originalValue: "PostgreSQL",
            normalizedValue: { name: "PostgreSQL", kind: "technical", category: "database" },
            confidenceScore: 0.89,
          },
          {
            originalValue: "Technical Mentorship",
            normalizedValue: { name: "Technical Mentorship", kind: "soft", category: "leadership" },
            confidenceScore: 0.78,
          },
        ],
        experience: [
          {
            originalValue: "Software Engineer at Acme Corp",
            normalizedValue: {
              title: "Software Engineer",
              company: "Acme Corp",
              startDate: "2023-01",
              isCurrent: true,
              description: "Built distributed APIs",
            },
            confidenceScore: 0.92,
          },
          {
            originalValue: "Backend Intern at CloudScale (2022)",
            normalizedValue: {
              title: "Backend Intern",
              company: "CloudScale",
              startDate: "2022-05",
              endDate: "2022-08",
              isCurrent: false,
              description: "Reduced P95 query latency by 32%",
            },
            confidenceScore: 0.86,
          },
        ],
        education: [
          {
            originalValue: "IIT Delhi B.Tech Computer Science 2019-2023",
            normalizedValue: {
              institution: "IIT Delhi",
              degree: "B.Tech",
              fieldOfStudy: "Computer Science",
              startYear: 2019,
              endYear: 2023,
              grade: "9.1 CGPA",
            },
            confidenceScore: 0.93,
          },
        ],
        projects: [
          {
            originalValue: "OpenQueue Distributed Job Runner",
            normalizedValue: {
              title: "OpenQueue",
              description: "Distributed job queue in TypeScript and Redis.",
              techStack: ["TypeScript", "Redis", "PostgreSQL"],
            },
            confidenceScore: 0.84,
          },
        ],
        certifications: [
          {
            originalValue: "AWS Certified Developer Associate",
            normalizedValue: {
              title: "AWS Certified Developer Associate",
              issuer: "Amazon Web Services",
              issuedAt: "2024",
            },
            confidenceScore: 0.88,
          },
        ],
        languages: [
          {
            originalValue: "English (Native)",
            normalizedValue: { name: "English", proficiency: "Native or bilingual" },
            confidenceScore: 0.9,
          },
        ],
      });
    });

    const realPdfBuffer = await buildTestPdfBuffer([
      "Riya Kapoor",
      "Staff Backend Engineer | Bengaluru",
      "Summary: Backend engineer scaling resilient TypeScript and PostgreSQL services.",
      "Experience: Software Engineer at Acme Corp; Backend Intern at CloudScale",
      "Education: IIT Delhi B.Tech Computer Science 2019-2023",
      "Skills: TypeScript, PostgreSQL, Technical Mentorship",
      "Languages: English (Native)",
    ]);

    const pdfUploadRes = await request(app)
      .post("/api/v1/profile-imports/upload")
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .field("source", "linkedin_pdf")
      .field("consentAccepted", "true")
      .attach("profilePdf", realPdfBuffer, {
        filename: "Profile.pdf",
        contentType: "application/pdf",
      });

    expect(pdfUploadRes.status).toBe(201);
    const jobId = pdfUploadRes.body.job.id as string;
    const records = pdfUploadRes.body.records as Array<Record<string, any>>;
    expect(pdfUploadRes.body.job.status).toBe("review_required");
    expect(pdfUploadRes.body.job.transientInputText).toBeNull();
    expect(pdfUploadRes.body.job.missingCategories).toContain("achievement");

    // 11. Duplicate detection flagged TypeScript and Software Engineer @ Acme Corp
    const dupSkill = records.find((r) => r.category === "technical_skill" && r.normalizedValue.name === "TypeScript");
    const dupExp = records.find((r) => r.category === "experience" && r.normalizedValue.company === "Acme Corp");
    expect(dupSkill?.isDuplicate).toBe(true);
    expect(dupExp?.isDuplicate).toBe(true);

    // 15. Cross-user ownership enforcement (User B cannot access/edit/approve/delete User A's job)
    const bGet = await request(app)
      .get(`/api/v1/profile-imports/jobs/${jobId}`)
      .set("Authorization", `Bearer ${userB.accessToken}`);
    expect(bGet.status).toBe(404);

    const bApprove = await request(app)
      .post(`/api/v1/profile-imports/jobs/${jobId}/approve`)
      .set("Authorization", `Bearer ${userB.accessToken}`)
      .send({ acceptAllVerified: true });
    expect(bApprove.status).toBe(404);

    // 12-13. Manual edit on Backend Intern experience & Reject duplicate Acme Corp experience
    const internRec = records.find((r) => r.category === "experience" && r.normalizedValue.company === "CloudScale")!;
    const editRes = await request(app)
      .patch(`/api/v1/profile-imports/jobs/${jobId}/records/${internRec.id}`)
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .send({
        reviewStatus: "edited",
        normalizedValue: {
          ...internRec.normalizedValue,
          title: "Backend Engineering Intern (Edited)",
        },
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.record.reviewStatus).toBe("edited");

    const rejectDupRes = await request(app)
      .patch(`/api/v1/profile-imports/jobs/${jobId}/records/${dupExp!.id}`)
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .send({ reviewStatus: "rejected" });
    expect(rejectDupRes.status).toBe(200);
    expect(rejectDupRes.body.record.reviewStatus).toBe("rejected");

    // 14. Approve verified records & persist to profile
    const approveRes = await request(app)
      .post(`/api/v1/profile-imports/jobs/${jobId}/approve`)
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .send({ acceptAllVerified: true, minConfidence: 0.7 });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.job.status).toBe("completed");
    expect(approveRes.body.appliedCount).toBeGreaterThanOrEqual(7);

    // Verify career profile contains new entities with 'document_import' provenance and separate 'linkedin_pdf' evidence
    const profileRes = await request(app)
      .get("/api/v1/career-profile")
      .set("Authorization", `Bearer ${userA.accessToken}`);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.profile.headline).toBe("Staff Backend Engineer");
    expect(profileRes.body.careerProfile.languages).toEqual([
      { name: "English", proficiency: "Native or bilingual" },
    ]);
    expect(
      profileRes.body.experiences.some(
        (e: Record<string, any>) =>
          e.title === "Backend Engineering Intern (Edited)" && e.provenance === "document_import",
      ),
    ).toBe(true);
    // Duplicate rejected record was NOT inserted a second time
    expect(
      profileRes.body.experiences.filter((e: Record<string, any>) => e.company === "Acme Corp"),
    ).toHaveLength(1);
    expect(
      profileRes.body.evidenceSources.some((ev: Record<string, any>) => ev.provider === "linkedin_pdf"),
    ).toBe(true);

    // 17. Existing resume generation seamlessly includes newly imported profile records
    const genResumeRes = await request(app)
      .post("/api/v1/resumes/generate")
      .set("Authorization", `Bearer ${userA.accessToken}`)
      .send({});
    expect(genResumeRes.status).toBe(201);
    expect(genResumeRes.body.version.content.education[0].institution).toBe("IIT Delhi");
    expect(
      genResumeRes.body.version.content.experiences.some(
        (e: Record<string, any>) => e.title === "Backend Engineering Intern (Edited)",
      ),
    ).toBe(true);

    // 16. Delete import job
    const delRes = await request(app)
      .delete(`/api/v1/profile-imports/jobs/${jobId}`)
      .set("Authorization", `Bearer ${userA.accessToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);

    const afterDelGet = await request(app)
      .get(`/api/v1/profile-imports/jobs/${jobId}`)
      .set("Authorization", `Bearer ${userA.accessToken}`);
    expect(afterDelGet.status).toBe(404);
  });
});
