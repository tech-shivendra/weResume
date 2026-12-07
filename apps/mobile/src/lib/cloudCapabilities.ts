export type ApiCapabilityStatus =
  | "Supported"
  | "BackendRequired"
  | "Unauthorized"
  | "Unavailable"
  | "ValidationError";

export interface EndpointCapabilityDescriptor {
  method: string;
  pattern: RegExp;
  endpointLabel: string;
  standaloneCapability: "Supported" | "BackendRequired";
  reason: string;
}

export class CloudBackendError extends Error {
  status: number;
  code: string;
  capability: Exclude<ApiCapabilityStatus, "Supported">;

  constructor(
    capability: Exclude<ApiCapabilityStatus, "Supported">,
    status: number,
    message: string,
    code: string,
  ) {
    super(message);
    this.name = "CloudBackendError";
    this.capability = capability;
    this.status = status;
    this.code = code;
  }
}

export function createCapabilityError(
  capability: Exclude<ApiCapabilityStatus, "Supported">,
  message: string,
  opts?: { status?: number; code?: string },
): CloudBackendError {
  const defaultStatus: Record<Exclude<ApiCapabilityStatus, "Supported">, number> = {
    BackendRequired: 503,
    Unauthorized: 401,
    Unavailable: 503,
    ValidationError: 400,
  };
  const defaultCode: Record<Exclude<ApiCapabilityStatus, "Supported">, string> = {
    BackendRequired: "BACKEND_REQUIRED",
    Unauthorized: "UNAUTHORIZED",
    Unavailable: "SERVICE_UNAVAILABLE",
    ValidationError: "VALIDATION_ERROR",
  };
  return new CloudBackendError(
    capability,
    opts?.status ?? defaultStatus[capability],
    message,
    opts?.code ?? defaultCode[capability],
  );
}

export function createBackendRequiredError(feature: string, reason: string): CloudBackendError {
  return createCapabilityError(
    "BackendRequired",
    `${feature} requires the deployed weResume HTTPS API server (${reason}).`,
    { status: 503, code: "BACKEND_REQUIRED" },
  );
}

export function mapSupabaseError(
  err: { message?: string; code?: string; status?: number } | null | undefined,
  fallbackMessage: string,
): CloudBackendError {
  const code = String(err?.code ?? "");
  const message = String(err?.message ?? "").trim();
  const status = typeof err?.status === "number" ? err.status : null;

  if (
    status === 401 ||
    status === 403 ||
    code === "42501" ||
    /row-level security|permission denied|jwt|not authenticated/i.test(message)
  ) {
    return createCapabilityError(
      "Unauthorized",
      message || "You do not have permission to perform this action.",
      { status: status === 403 || code === "42501" ? 403 : 401, code: code || "RLS_FORBIDDEN" },
    );
  }

  if (code === "PGRST116" || /0 rows|not found/i.test(message)) {
    return createCapabilityError("ValidationError", message || "Requested record was not found.", {
      status: 404,
      code: "NOT_FOUND",
    });
  }

  if (code === "23505" || code === "23502" || code === "23514" || code === "22P02") {
    return createCapabilityError("ValidationError", message || fallbackMessage, {
      status: 400,
      code: code || "VALIDATION_ERROR",
    });
  }

  if (status && status >= 500) {
    return createCapabilityError("Unavailable", message || "Cloud database service temporarily unavailable.", {
      status: 503,
      code: "CLOUD_UNAVAILABLE",
    });
  }

  return createCapabilityError("ValidationError", message || fallbackMessage, {
    status: status ?? 400,
    code: code || "CLOUD_ERROR",
  });
}

export const STANDALONE_ENDPOINT_CAPABILITIES: EndpointCapabilityDescriptor[] = [
  // Group A — Profile Imports
  {
    method: "POST",
    pattern: /^\/profile-imports\/upload$/,
    endpointLabel: "POST /profile-imports/upload",
    standaloneCapability: "BackendRequired",
    reason: "PDF parsing (pdf-parse) and server-side Gemini extraction require the Node API",
  },
  {
    method: "POST",
    pattern: /^\/profile-imports\/text$/,
    endpointLabel: "POST /profile-imports/text",
    standaloneCapability: "BackendRequired",
    reason: "Gemini AI profile extraction and structured record parsing require the Node API",
  },
  {
    method: "POST",
    pattern: /^\/profile-imports\/jobs\/[^/]+\/start$/,
    endpointLabel: "POST /profile-imports/jobs/:jobId/start",
    standaloneCapability: "BackendRequired",
    reason: "Privileged import pipeline orchestration requires the Node API",
  },
  {
    method: "POST",
    pattern: /^\/profile-imports\/jobs\/[^/]+\/approve$/,
    endpointLabel: "POST /profile-imports/jobs/:jobId/approve",
    standaloneCapability: "BackendRequired",
    reason: "Transactional multi-table career merge and readiness recompute require the Node API",
  },
  {
    method: "GET",
    pattern: /^\/profile-imports\/jobs\/[^/]+$/,
    endpointLabel: "GET /profile-imports/jobs/:jobId",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped read allowed via profile_import_jobs and profile_import_records RLS",
  },
  {
    method: "PATCH",
    pattern: /^\/profile-imports\/(?:jobs\/[^/]+\/)?records\/[^/]+$/,
    endpointLabel: "PATCH /profile-imports/jobs/:jobId/records/:recordId",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped record review update allowed via profile_import_records RLS",
  },
  {
    method: "DELETE",
    pattern: /^\/profile-imports\/jobs\/[^/]+$/,
    endpointLabel: "DELETE /profile-imports/jobs/:jobId",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped draft job delete allowed via profile_import_jobs RLS",
  },

  // Group B — GitHub Intelligence
  {
    method: "POST",
    pattern: /^\/github\/sync$/,
    endpointLabel: "POST /github/sync",
    standaloneCapability: "BackendRequired",
    reason: "Encrypted GitHub OAuth tokens and full repository intelligence sync require the Node API",
  },
  {
    method: "POST",
    pattern: /^\/github\/repositories\/[^/]+\/analyze$/,
    endpointLabel: "POST /github/repositories/:repoId/analyze",
    standaloneCapability: "BackendRequired",
    reason: "AI code architecture analysis via Gemini requires the Node API",
  },
  {
    method: "PATCH",
    pattern: /^\/github\/repositories\/[^/]+$/,
    endpointLabel: "PATCH /github/repositories/:repoId",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped visibility/inclusion flags allowed via github_repositories RLS",
  },

  // Group C — Resume Suggestions & Export
  {
    method: "POST",
    pattern: /^\/resumes\/[^/]+\/suggestions\/[^/]+\/resolve$/,
    endpointLabel: "POST /resumes/:id/suggestions/:suggestionId/resolve",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped suggestion resolution & version creation allowed via resumes RLS",
  },
  {
    method: "PATCH",
    pattern: /^\/resumes\/[^/]+$/,
    endpointLabel: "PATCH /resumes/:id",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped resume metadata update allowed via resumes RLS",
  },
  {
    method: "DELETE",
    pattern: /^\/resumes\/[^/]+$/,
    endpointLabel: "DELETE /resumes/:id",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped resume deletion allowed via resumes RLS",
  },
  {
    method: "POST",
    pattern: /^\/resumes\/[^/]+\/export$/,
    endpointLabel: "POST /resumes/:id/export",
    standaloneCapability: "BackendRequired",
    reason: "Server-side pdfkit export requires the Node API; use on-device PDF export instead",
  },

  // Group D — AI Context
  {
    method: "POST",
    pattern: /^\/ai\/context\/refresh$/,
    endpointLabel: "POST /ai/context/refresh",
    standaloneCapability: "BackendRequired",
    reason: "Knowledge graph vector embedding & RAG indexing require the Node API",
  },
  {
    method: "PATCH",
    pattern: /^\/ai\/context$/,
    endpointLabel: "PATCH /ai/context",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped learning goals and notes update allowed via career_context_snapshots RLS",
  },
  {
    method: "GET",
    pattern: /^\/ai\/knowledge$/,
    endpointLabel: "GET /ai/knowledge",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped knowledge node read allowed via career_knowledge_nodes RLS",
  },

  // Group E — Career Profile
  {
    method: "PATCH",
    pattern: /^\/career-profile$/,
    endpointLabel: "PATCH /career-profile",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped career summary update allowed via career_profiles RLS",
  },
  {
    method: "PATCH",
    pattern: /^\/career-profile\/projects\/[^/]+$/,
    endpointLabel: "PATCH /career-profile/projects/:id",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped project update allowed via projects RLS",
  },
  {
    method: "DELETE",
    pattern: /^\/career-profile\/(?:projects|experiences|education|skills|achievements)\/[^/]+$/,
    endpointLabel: "DELETE /career-profile/{entity}/:id",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped entity delete allowed via per-table RLS",
  },
  {
    method: "POST",
    pattern: /^\/career-profile\/achievements$/,
    endpointLabel: "POST /career-profile/achievements",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped achievement insert allowed via achievements RLS",
  },
  {
    method: "GET",
    pattern: /^\/career-profile\/records$/,
    endpointLabel: "GET /career-profile/records",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped centralized record read allowed via career_records RLS",
  },
  {
    method: "PATCH",
    pattern: /^\/career-profile\/records\/[^/]+$/,
    endpointLabel: "PATCH /career-profile/records/:id",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped centralized record edit allowed via career_records RLS",
  },

  // Group F — Jobs
  {
    method: "GET",
    pattern: /^\/jobs\/[^/]+$/,
    endpointLabel: "GET /jobs/:id",
    standaloneCapability: "Supported",
    reason: "Persisted or cached job record read without claiming live URL validation",
  },
  {
    method: "GET",
    pattern: /^\/jobs\/[^/]+\/validate$/,
    endpointLabel: "GET /jobs/:id/validate",
    standaloneCapability: "BackendRequired",
    reason: "Server-side HEAD verification against external employer domains requires the Node API",
  },

  // Group G — Privacy & Integration Metadata
  {
    method: "POST",
    pattern: /^\/privacy\/delete-account$/,
    endpointLabel: "POST /privacy/delete-account",
    standaloneCapability: "BackendRequired",
    reason: "Deleting auth.users, profiles, and encrypted tokens requires trusted backend service_role",
  },
  {
    method: "DELETE",
    pattern: /^\/me$/,
    endpointLabel: "DELETE /me",
    standaloneCapability: "BackendRequired",
    reason: "Deleting auth.users and cascading account data requires trusted backend service_role",
  },
  {
    method: "GET",
    pattern: /^\/integrations\/accounts$/,
    endpointLabel: "GET /integrations/accounts",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped metadata read allowed via connected_accounts RLS",
  },
  {
    method: "GET",
    pattern: /^\/integrations\/sync-jobs$/,
    endpointLabel: "GET /integrations/sync-jobs",
    standaloneCapability: "Supported",
    reason: "Ownership-scoped sync job read allowed via sync_jobs RLS",
  },
];

export function lookupStandaloneEndpointCapability(
  method: string,
  pathname: string,
): EndpointCapabilityDescriptor | null {
  const upper = method.toUpperCase();
  for (const desc of STANDALONE_ENDPOINT_CAPABILITIES) {
    if (desc.method === upper && desc.pattern.test(pathname)) {
      return desc;
    }
  }
  return null;
}

export function buildResolvedResumeVersionContent(
  baseContent: Record<string, any>,
  suggestion: { section?: string; title?: string; proposed_content?: Record<string, any> },
  editedText?: string,
): Record<string, any> {
  const nextContent = JSON.parse(JSON.stringify(baseContent ?? {})) as Record<string, any>;
  if (!Array.isArray(nextContent.projects)) nextContent.projects = [];

  const proposedProj = suggestion.proposed_content?.project as Record<string, any> | undefined;
  if (suggestion.section === "projects" && proposedProj) {
    const projectToAdd: Record<string, any> = {
      ...proposedProj,
      bullets: editedText ? [editedText] : proposedProj.bullets ?? [],
    };
    const exists = nextContent.projects.some(
      (p: Record<string, any>) => p.id === projectToAdd.id || p.title === projectToAdd.title,
    );
    if (!exists) {
      nextContent.projects.unshift(projectToAdd);
    }
  } else if (editedText) {
    nextContent.summary = editedText;
  }

  return nextContent;
}

export function buildUpdatedAiContextSnapshot(
  existingContextJson: Record<string, any> | null | undefined,
  patch: { careerInterests?: string[]; learningGoals?: string[] },
  fallbackCareerProfile: { primarySkills: string[]; projects: string[]; developmentAreas?: string[] },
): Record<string, any> {
  const baseProfile = (existingContextJson?.careerProfile as Record<string, any> | undefined) ?? {
    primarySkills: fallbackCareerProfile.primarySkills,
    projects: fallbackCareerProfile.projects,
    learningGoals: [],
    developmentAreas: fallbackCareerProfile.developmentAreas ?? [],
  };

  return {
    careerProfile: {
      ...baseProfile,
      ...(Array.isArray(patch.careerInterests) ? { careerInterests: patch.careerInterests } : {}),
      ...(Array.isArray(patch.learningGoals) ? { learningGoals: patch.learningGoals } : {}),
    },
    updatedAt: new Date().toISOString(),
  };
}
