import { describe, expect, it } from "vitest";
import {
  buildResolvedResumeVersionContent,
  buildUpdatedAiContextSnapshot,
  createBackendRequiredError,
  lookupStandaloneEndpointCapability,
  mapSupabaseError,
  STANDALONE_ENDPOINT_CAPABILITIES,
} from "./cloudCapabilities";

describe("Standalone Cloud Capability Matrix & Error Taxonomy", () => {
  it("classifies all audited endpoints accurately as Supported or BackendRequired", () => {
    const mustBeBackendRequired = [
      ["POST", "/profile-imports/upload"],
      ["POST", "/profile-imports/text"],
      ["POST", "/profile-imports/jobs/job-1/start"],
      ["POST", "/profile-imports/jobs/job-1/approve"],
      ["POST", "/github/sync"],
      ["POST", "/github/repositories/repo-1/analyze"],
      ["POST", "/resumes/res-1/export"],
      ["POST", "/ai/context/refresh"],
      ["GET", "/jobs/job-1/validate"],
      ["POST", "/privacy/delete-account"],
      ["DELETE", "/me"],
    ] as const;

    for (const [method, path] of mustBeBackendRequired) {
      const cap = lookupStandaloneEndpointCapability(method, path);
      expect(cap?.standaloneCapability, `${method} ${path}`).toBe("BackendRequired");
    }

    const mustBeSupported = [
      ["GET", "/profile-imports/jobs/job-1"],
      ["PATCH", "/profile-imports/jobs/job-1/records/rec-1"],
      ["DELETE", "/profile-imports/jobs/job-1"],
      ["PATCH", "/github/repositories/repo-1"],
      ["POST", "/resumes/res-1/suggestions/sugg-1/resolve"],
      ["PATCH", "/resumes/res-1"],
      ["PATCH", "/ai/context"],
      ["GET", "/ai/knowledge"],
      ["PATCH", "/career-profile"],
      ["PATCH", "/career-profile/projects/p-1"],
      ["DELETE", "/career-profile/projects/p-1"],
      ["POST", "/career-profile/achievements"],
      ["GET", "/career-profile/records"],
      ["PATCH", "/career-profile/records/r-1"],
      ["GET", "/jobs/job-1"],
      ["GET", "/integrations/accounts"],
      ["GET", "/integrations/sync-jobs"],
    ] as const;

    for (const [method, path] of mustBeSupported) {
      const cap = lookupStandaloneEndpointCapability(method, path);
      expect(cap?.standaloneCapability, `${method} ${path}`).toBe("Supported");
    }

    expect(STANDALONE_ENDPOINT_CAPABILITIES.length).toBeGreaterThanOrEqual(28);
  });

  it("maps RLS violations, missing rows, validation errors, and outages cleanly", () => {
    const rlsErr = mapSupabaseError({ code: "42501", message: "new row violates row-level security policy" }, "Fail");
    expect(rlsErr.capability).toBe("Unauthorized");
    expect(rlsErr.status).toBe(403);

    const notFound = mapSupabaseError({ code: "PGRST116", message: "0 rows" }, "Fail");
    expect(notFound.capability).toBe("ValidationError");
    expect(notFound.status).toBe(404);

    const outage = mapSupabaseError({ status: 503, message: "Upstream database unavailable" }, "Fail");
    expect(outage.capability).toBe("Unavailable");
    expect(outage.status).toBe(503);

    const reqBackend = createBackendRequiredError("POST /privacy/delete-account", "requires service_role");
    expect(reqBackend.capability).toBe("BackendRequired");
    expect(reqBackend.status).toBe(503);
    expect(reqBackend.code).toBe("BACKEND_REQUIRED");
  });

  it("builds cloned resume versions and AI context updates without mutating originals", () => {
    const base = {
      summary: "Original summary",
      projects: [{ id: "p1", title: "Existing Project", bullets: ["Shipped v1"] }],
    };
    const next = buildResolvedResumeVersionContent(
      base,
      {
        section: "projects",
        title: "Add Copilot",
        proposed_content: {
          project: { id: "p2", title: "weResume Copilot", bullets: ["Initial bullet"] },
        },
      },
      "Refined verified impact bullet",
    );

    expect(base.projects).toHaveLength(1);
    expect(next.projects).toHaveLength(2);
    expect(next.projects[0].title).toBe("weResume Copilot");
    expect(next.projects[0].bullets).toEqual(["Refined verified impact bullet"]);

    const updatedCtx = buildUpdatedAiContextSnapshot(
      null,
      { learningGoals: ["System Design", "Kubernetes"] },
      { primarySkills: ["TypeScript"], projects: ["weResume"] },
    );
    expect(updatedCtx.careerProfile.learningGoals).toEqual(["System Design", "Kubernetes"]);
    expect(updatedCtx.careerProfile.primarySkills).toEqual(["TypeScript"]);
  });
});
