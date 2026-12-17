import Constants from "expo-constants";
import { Platform } from "react-native";
import {
  isLocalhostOrPrivateUrl,
  isSafeApiUrlForRuntime,
  normalizeApiBaseUrl,
  REMOTE_COLD_START_TIMEOUT_MS,
  resolveApiTimeoutMs,
} from "../lib/apiUrlSafety";
import { CloudBackendError, type ApiCapabilityStatus } from "../lib/cloudCapabilities";
import { refreshSupabaseSessionSingleFlight } from "../lib/startupSession";
import { getMobileSupabaseClient, isSupabaseConfigured } from "../lib/supabase";
import { handleSupabaseCloudFallback } from "../lib/supabaseCloudBackend";
import { useAuthStore, type MobileUserProfile } from "../stores/authStore";

export {
  isLocalhostOrPrivateUrl,
  isSafeApiUrlForRuntime,
  normalizeApiBaseUrl,
  REMOTE_COLD_START_TIMEOUT_MS,
  resolveApiTimeoutMs,
};

let localApiSkipUntil = 0;

export function resetApiAvailabilityCache(): void {
  localApiSkipUntil = 0;
}

function resolveDefaultApiBaseUrl(): string {
  const configured =
    process.env.EXPO_PUBLIC_API_URL?.trim() ||
    (process.env as Record<string, string | undefined>).VITE_API_BASE_URL?.trim();
  const isDevRuntime = typeof __DEV__ !== "undefined" ? __DEV__ : process.env.NODE_ENV !== "production";

  if (configured) {
    const normalized = normalizeApiBaseUrl(configured);
    // In production APKs, never route traffic to device localhost, LAN IPs, or cleartext HTTP
    if (!isSafeApiUrlForRuntime(normalized, isDevRuntime)) {
      return "";
    }
    return normalized;
  }

  if (!isDevRuntime) {
    return "";
  }

  // Only map localhost to 10.0.2.2 in dev when explicitly running on an Android emulator
  if (Platform.OS === "android" && Constants.isDevice === false) {
    return "http://10.0.2.2:4000/api/v1";
  }
  return "http://localhost:4000/api/v1";
}

export function getApiBaseUrl(): string {
  const override = useAuthStore.getState().apiBaseUrlOverride;
  const isDevRuntime = typeof __DEV__ !== "undefined" ? __DEV__ : process.env.NODE_ENV !== "production";
  if (override && isSafeApiUrlForRuntime(override, isDevRuntime)) {
    return normalizeApiBaseUrl(override);
  }
  return resolveDefaultApiBaseUrl();
}

export const API_BASE_URL = resolveDefaultApiBaseUrl();

export type ConnectivityStateLabel =
  | "Backend connected"
  | "Cloud connected"
  | "Connecting to server"
  | "Server unavailable"
  | "Authentication required"
  | "Configuration incomplete";

export function formatConnectivityError(err: unknown): {
  state: ConnectivityStateLabel;
  message: string;
} {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return {
        state: "Authentication required",
        message: "Please sign in again to continue.",
      };
    }
    if (err.status === 501 || err.code?.includes("UNCONFIGURED")) {
      return {
        state: "Configuration incomplete",
        message: err.message || "This integration requires backend configuration.",
      };
    }
    if (err.status === 0 || err.status >= 502) {
      return {
        state: "Server unavailable",
        message: "Unable to reach the WeResume backend service. Please retry shortly.",
      };
    }
    return {
      state: "Server unavailable",
      message: err.message,
    };
  }
  return {
    state: "Server unavailable",
    message: "Network request could not be completed. Check your internet connection and retry.",
  };
}

export class ApiError extends Error {
  status: number;
  code?: string;
  capability?: ApiCapabilityStatus;
  constructor(status: number, message: string, code?: string, capability?: ApiCapabilityStatus) {
    super(message);
    this.status = status;
    this.code = code;
    this.capability = capability;
  }
}

function toApiError(err: unknown, defaultStatus: number, defaultMessage: string): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof CloudBackendError) {
    return new ApiError(err.status, err.message, err.code, err.capability);
  }
  return new ApiError(
    defaultStatus,
    err instanceof Error ? err.message : defaultMessage,
    defaultStatus === 503 ? "SERVICE_UNAVAILABLE" : undefined,
  );
}

export function isNetworkError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.code === "NETWORK_UNREACHABLE" || err.status === 0;
  }
  return err instanceof TypeError;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean; _retried?: boolean; timeoutMs?: number } = {},
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const { accessToken, refreshToken, setSession, clearSession } = useAuthStore.getState();
  const canUseSupabaseFallback = !options.skipAuth && Boolean(accessToken) && isSupabaseConfigured();
  const isHttpLocal = Boolean(baseUrl) && isLocalhostOrPrivateUrl(baseUrl);

  if (canUseSupabaseFallback && (!baseUrl || (isHttpLocal && Date.now() < localApiSkipUntil))) {
    try {
      return await handleSupabaseCloudFallback<T>(path, options);
    } catch (fbErr) {
      throw toApiError(fbErr, 503, "Cloud sync error.");
    }
  }

  if (!baseUrl) {
    throw new ApiError(
      503,
      "WeResume production API server URL is not configured yet.",
      "BACKEND_UNCONFIGURED",
    );
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
    ...((options.headers as Record<string, string> | undefined) ?? {}),
  };

  if (!options.skipAuth && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const controller = new AbortController();
  const effectiveTimeout = resolveApiTimeoutMs(baseUrl, 2500, options.timeoutMs);
  const timeout = setTimeout(() => controller.abort(), effectiveTimeout);

  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      ...options,
      signal: options.signal ?? controller.signal,
      headers,
    });
  } catch (err) {
    clearTimeout(timeout);
    if (isHttpLocal) {
      localApiSkipUntil = Date.now() + 30_000;
    }
    if (canUseSupabaseFallback) {
      try {
        return await handleSupabaseCloudFallback<T>(path, options);
      } catch (fbErr) {
        throw toApiError(fbErr, 503, "Cloud sync error.");
      }
    }
    const reason = err instanceof Error && err.name === "AbortError" ? "timed out" : "unreachable";
    throw new ApiError(
      0,
      `Server unavailable — request ${reason}.`,
      "NETWORK_UNREACHABLE",
    );
  } finally {
    clearTimeout(timeout);
  }

  if (res.status === 401 && !options.skipAuth) {
    if (refreshToken && !options._retried) {
      let refreshed = false;
      try {
        const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
        if (refreshRes.ok) {
          const parsed = (await refreshRes.json()) as {
            accessToken: string;
            refreshToken?: string;
            user: MobileUserProfile;
          };
          await setSession(parsed.accessToken, parsed.user, parsed.refreshToken ?? refreshToken, {
            verifiedProfile: true,
          });
          refreshed = true;
        }
      } catch {
        // Fall through to Supabase direct HTTPS refresh below
      }

      if (!refreshed && isSupabaseConfigured()) {
        const sb = getMobileSupabaseClient();
        if (sb) {
          const refreshRes = await refreshSupabaseSessionSingleFlight(refreshToken, async (tok) => {
            const { data, error } = await sb.auth.refreshSession({ refresh_token: tok });
            if (data.session?.access_token && data.user?.id) {
              return {
                session: {
                  accessToken: data.session.access_token,
                  refreshToken: data.session.refresh_token ?? tok,
                  userId: data.user.id,
                },
                permanentlyInvalid: false,
              };
            }
            return {
              session: null,
              permanentlyInvalid: false,
              error: error?.message,
            };
          });
          if (refreshRes.session) {
            await setSession(
              refreshRes.session.accessToken,
              useAuthStore.getState().user,
              refreshRes.session.refreshToken ?? refreshToken,
            );
            refreshed = true;
          }
        }
      }

      if (refreshed) {
        return apiRequest<T>(path, { ...options, _retried: true });
      }
    }
    await clearSession();
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  let parseFailed = false;
  if (text.trim()) {
    try {
      const parsedJson: unknown = JSON.parse(text);
      data =
        parsedJson && typeof parsedJson === "object" && !Array.isArray(parsedJson)
          ? (parsedJson as Record<string, unknown>)
          : { data: parsedJson };
    } catch {
      parseFailed = true;
    }
  }

  if (parseFailed) {
    const looksHtml = /<html|<!doctype|<head|<body/i.test(text);
    const message =
      looksHtml || res.status >= 502
        ? "Backend server is waking up or temporarily unavailable. Please try again shortly."
        : `Server returned an unexpected non-JSON response (${res.status}).`;
    throw new ApiError(res.ok ? 502 : res.status, message, "INVALID_RESPONSE");
  }

  if (!res.ok) {
    const fallbackError =
      res.status >= 502
        ? "Backend server is waking up or temporarily unavailable. Please try again shortly."
        : `Request failed (${res.status})`;
    throw new ApiError(
      res.status,
      String(data.error ?? fallbackError),
      typeof data.code === "string" ? data.code : undefined,
    );
  }

  return data as T;
}

export const weResumeApi = {
  checkHealth: async (overrideUrl?: string, options?: { timeoutMs?: number }) => {
    resetApiAvailabilityCache();
    const target = overrideUrl ? normalizeApiBaseUrl(overrideUrl) : getApiBaseUrl();
    if (!target) {
      throw new ApiError(503, "Backend API URL is not configured.", "BACKEND_UNCONFIGURED");
    }
    const controller = new AbortController();
    const timeoutMs = resolveApiTimeoutMs(target, 5000, options?.timeoutMs);
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const rootHealthUrl = `${target.replace(/\/api\/v1$/, "")}/api/health`;
      let r = await fetch(rootHealthUrl, { headers: { Accept: "application/json" }, signal: controller.signal });
      if (r.status === 404) {
        r = await fetch(`${target}/health`, { headers: { Accept: "application/json" }, signal: controller.signal });
      }
      if (!r.ok) throw new ApiError(r.status, `Health check failed (${r.status})`);
      return (await r.json()) as {
        ok: boolean;
        apiAvailable?: boolean;
        status?: string;
        version?: string;
        environment?: string;
        timestamp?: string;
        databaseMode?: string;
        database?: { mode?: string; connected?: boolean };
        features?: Record<string, boolean>;
      };
    } finally {
      clearTimeout(timeout);
    }
  },

  requestEmailOtp: (email: string, fullName?: string, emailRedirectTo?: string) =>
    apiRequest<{ sent: boolean; mode: string; message: string; devCode?: string }>("/auth/email/request-otp", {
      method: "POST",
      skipAuth: true,
      body: JSON.stringify({ email, fullName, emailRedirectTo }),
    }),

  verifyEmailOtp: (email: string, code: string, fullName?: string) =>
    apiRequest<{ accessToken: string; refreshToken?: string; user: MobileUserProfile }>("/auth/email/verify-otp", {
      method: "POST",
      skipAuth: true,
      body: JSON.stringify({ email, code, fullName }),
    }),

  startLinkedInAuth: (redirectTo: string) =>
    apiRequest<{ authorizationUrl: string }>(`/auth/linkedin/start?redirect_to=${encodeURIComponent(redirectTo)}`, {
      skipAuth: true,
    }),

  signOut: () => apiRequest<{ signedOut: boolean }>("/auth/signout", { method: "POST" }),

  getMe: () => apiRequest<{ profile: MobileUserProfile; preferences: Record<string, unknown> }>("/me"),

  updateProfile: (patch: {
    fullName?: string;
    headline?: string;
    onboardingStep?: number;
    onboardingCompleted?: boolean;
  }) => apiRequest<{ profile: MobileUserProfile }>("/me", { method: "PATCH", body: JSON.stringify(patch) }),

  updatePreferences: (patch: Record<string, unknown>) =>
    apiRequest<{ preferences: Record<string, unknown> }>("/me/preferences", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  getDashboard: () => apiRequest<Record<string, any>>("/dashboard"),

  getCareerProfile: () => apiRequest<Record<string, any>>("/career-profile"),

  addProject: (input: Record<string, unknown>) =>
    apiRequest("/career-profile/projects", { method: "POST", body: JSON.stringify(input) }),

  addExperience: (input: Record<string, unknown>) =>
    apiRequest("/career-profile/experiences", { method: "POST", body: JSON.stringify(input) }),

  addEducation: (input: Record<string, unknown>) =>
    apiRequest("/career-profile/education", { method: "POST", body: JSON.stringify(input) }),

  addSkill: (input: { name: string; level: string }) =>
    apiRequest("/career-profile/skills", { method: "POST", body: JSON.stringify(input) }),

  getIntegrations: () =>
    apiRequest<{
      integrations: Array<Record<string, any>>;
      comingSoon?: Array<Record<string, any>>;
    }>("/integrations"),

  getGitHubRepositories: () =>
    apiRequest<{
      connected: boolean;
      account: Record<string, any> | null;
      dashboard: Record<string, any>;
      repositories: Array<Record<string, any>>;
    }>("/github/repositories"),

  syncGitHubRepositories: () =>
    apiRequest<{
      repositories: Array<Record<string, any>>;
      discoveredCount: number;
      dashboard: Record<string, any>;
    }>("/github/sync", { method: "POST", timeoutMs: 45000 }),

  analyzeGitHubRepository: (repoId: string) =>
    apiRequest<{
      repository: Record<string, any>;
      report: Record<string, any>;
      dashboard: Record<string, any>;
    }>(`/github/repositories/${repoId}/analyze`, { method: "POST", timeoutMs: 45000 }),

  updateGitHubRepositorySelection: (
    repoId: string,
    patch: { includedInProfile?: boolean; includedInResume?: boolean; userApproved?: boolean },
  ) =>
    apiRequest<{ repository: Record<string, any>; dashboard: Record<string, any> }>(
      `/github/repositories/${repoId}`,
      { method: "PATCH", body: JSON.stringify(patch) },
    ),

  getAiContext: () =>
    apiRequest<{
      snapshot: {
        contextJson: { careerProfile: Record<string, any>; updatedAt: string };
        userNotes: string | null;
        refreshedAt: string;
      };
      indexedNodesCount: number;
      sources: string[];
    }>("/ai/context"),

  refreshAiContext: () =>
    apiRequest<{ indexedNodes: number; snapshot: Record<string, any> }>("/ai/context/refresh", {
      method: "POST",
      timeoutMs: 30000,
    }),

  updateAiContext: (body: { careerInterests?: string[]; learningGoals?: string[]; userNotes?: string | null }) =>
    apiRequest<{ snapshot: Record<string, any> }>("/ai/context", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  getCentralizedRecords: (category?: string) =>
    apiRequest<{ records: Array<Record<string, any>> }>(
      `/career-profile/records${category ? `?category=${encodeURIComponent(category)}` : ""}`,
    ),

  updateCareerProfileSummary: (summary: string | null) =>
    apiRequest<{ careerProfile: Record<string, any> }>("/career-profile", {
      method: "PATCH",
      body: JSON.stringify({ summary }),
    }),

  updateProject: (id: string, body: Record<string, unknown>) =>
    apiRequest<{ project: Record<string, any> }>(`/career-profile/projects/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteCareerEntity: (
    entity: "projects" | "experiences" | "education" | "skills" | "achievements",
    id: string,
  ) =>
    apiRequest<{ deleted: boolean }>(`/career-profile/${entity}/${id}`, { method: "DELETE" }),

  addAchievement: (body: Record<string, unknown>) =>
    apiRequest<{ achievement: Record<string, any> }>("/career-profile/achievements", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateCareerRecord: (id: string, body: Record<string, unknown>) =>
    apiRequest<{ record: Record<string, any> }>(`/career-profile/records/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  getAiKnowledge: () => apiRequest<{ nodes: Array<Record<string, any>> }>("/ai/knowledge"),

  getConnectedAccounts: () => apiRequest<{ accounts: Array<Record<string, any>> }>("/integrations/accounts"),

  getSyncJobs: () => apiRequest<{ jobs: Array<Record<string, any>> }>("/integrations/sync-jobs"),

  updateResumeMetadata: (id: string, body: Record<string, unknown>) =>
    apiRequest<{ resume: Record<string, any> }>(`/resumes/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  getJobDetail: (jobId: string) =>
    apiRequest<{ job: Record<string, any>; sourceStatus?: string; urlValidated?: boolean }>(
      `/jobs/${encodeURIComponent(jobId)}`,
    ),

  validateJobUrl: (jobId: string) =>
    apiRequest<{ jobId: string; available: boolean; statusCode: number | null; checkedAt: string; reason: string | null }>(
      `/jobs/${encodeURIComponent(jobId)}/validate`,
    ),

  connectIntegration: (provider: string, body: Record<string, unknown>) =>
    apiRequest<Record<string, any>>(`/integrations/${provider}/connect`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  syncAccount: (accountId: string) =>
    apiRequest<Record<string, any>>(`/integrations/${accountId}/sync`, { method: "POST" }),

  syncAllAccounts: (onlyIfStaleMinutes?: number) =>
    apiRequest<{ syncedProviders: string[]; accounts: Array<Record<string, any>> }>("/integrations/sync-all", {
      method: "POST",
      body: JSON.stringify(onlyIfStaleMinutes !== undefined ? { onlyIfStaleMinutes } : {}),
    }),

  disconnectAccount: (accountId: string) =>
    apiRequest<Record<string, any>>(`/integrations/${accountId}`, { method: "DELETE" }),

  getLinkedInStatus: () =>
    apiRequest<{
      configured: boolean;
      status: "not_connected" | "connecting" | "connected" | "failed" | "expired";
      connected: boolean;
      identityOnly: boolean;
      account: Record<string, any> | null;
      identity: {
        subjectId: string | null;
        name: string | null;
        email: string | null;
        emailVerified: boolean | null;
        picture: string | null;
        profileUrl: string | null;
        scopes: string[];
        lastSyncedAt: string | null;
        lastError: string | null;
      } | null;
    }>("/linkedin/status"),

  startLinkedInOAuth: (redirectTo?: string) =>
    apiRequest<{
      requiresRedirect: boolean;
      authorizationUrl: string | null;
      account: Record<string, any>;
    }>("/linkedin/start", {
      method: "POST",
      body: JSON.stringify(redirectTo ? { redirectTo } : {}),
    }),

  disconnectLinkedIn: () =>
    apiRequest<{ disconnected: boolean }>("/linkedin/disconnect", { method: "POST" }),

  uploadProfilePdfImport: (params: {
    fileUri: string;
    fileName: string;
    mimeType?: string | null;
    source?: "linkedin_pdf" | "resume_pdf";
    consentAccepted: true;
    autoStart?: boolean;
  }) => {
    const form = new FormData();
    form.append("profilePdf", {
      uri: params.fileUri,
      name: params.fileName || "linkedin-profile.pdf",
      type: params.mimeType || "application/pdf",
    } as unknown as Blob);
    form.append("source", params.source ?? "linkedin_pdf");
    form.append("consentAccepted", "true");
    form.append("autoStart", String(params.autoStart !== false));

    return apiRequest<{ job: Record<string, any>; records: Array<Record<string, any>> }>(
      "/profile-imports/upload",
      {
        method: "POST",
        body: form,
        timeoutMs: 50000,
      },
    );
  },

  submitProfileTextImport: (params: {
    rawText: string;
    source?: "linkedin_text" | "external_text";
    consentAccepted: true;
    autoStart?: boolean;
  }) =>
    apiRequest<{ job: Record<string, any>; records: Array<Record<string, any>> }>("/profile-imports/text", {
      method: "POST",
      body: JSON.stringify(params),
      timeoutMs: 50000,
    }),

  getProfileImportJobs: () =>
    apiRequest<{ jobs: Array<Record<string, any>> }>("/profile-imports/jobs"),

  getProfileImportJob: (jobId: string) =>
    apiRequest<{ job: Record<string, any>; records: Array<Record<string, any>> }>(
      `/profile-imports/jobs/${jobId}`,
    ),

  updateProfileImportRecord: (
    jobId: string,
    recordId: string,
    body: { reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected"; normalizedValue?: Record<string, unknown> },
  ) =>
    apiRequest<{ record: Record<string, any> }>(`/profile-imports/jobs/${jobId}/records/${recordId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  approveProfileImportJob: (
    jobId: string,
    body: { recordIds?: string[]; acceptAllVerified?: boolean; minConfidence?: number },
  ) =>
    apiRequest<{ job: Record<string, any>; records: Array<Record<string, any>>; appliedCount: number }>(
      `/profile-imports/jobs/${jobId}/approve`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),

  deleteProfileImportJob: (jobId: string) =>
    apiRequest<{ deleted: boolean }>(`/profile-imports/jobs/${jobId}`, { method: "DELETE" }),

  getResumes: () => apiRequest<{ resumes: Array<Record<string, any>> }>("/resumes"),

  generateResume: (body?: { title?: string; targetRole?: string }) =>
    apiRequest<{ resume: Record<string, any>; version: Record<string, any> }>("/resumes/generate", {
      method: "POST",
      body: JSON.stringify(body ?? {}),
    }),

  syncAndBuildResume: (body?: { title?: string; targetRole?: string }) =>
    apiRequest<{ resume: Record<string, any>; version: Record<string, any>; syncedProviders?: string[] }>(
      "/resumes/sync-and-build",
      {
        method: "POST",
        body: JSON.stringify(body ?? {}),
      },
    ),

  getResumeDetail: (id: string) =>
    apiRequest<{ resume: Record<string, any>; versions: Array<Record<string, any>>; suggestions: Array<Record<string, any>> }>(
      `/resumes/${id}`,
    ),

  deleteResume: (id: string) =>
    apiRequest<{ deleted: boolean; resumeId?: string }>(`/resumes/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  createResumeVersion: (id: string, body: Record<string, unknown>) =>
    apiRequest<{ resume: Record<string, any>; version: Record<string, any> }>(`/resumes/${id}/versions`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  resolveSuggestion: (resumeId: string, suggestionId: string, body: { action: "accept" | "edit" | "reject"; editedText?: string }) =>
    apiRequest<Record<string, any>>(`/resumes/${resumeId}/suggestions/${suggestionId}/resolve`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  analyzeAts: (body: { resumeVersionId?: string; resumeText?: string; jobTitle?: string; jobDescription: string }) =>
    apiRequest<{ analysis: Record<string, any> }>("/ats/analyze", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  analyzeAtsPdf: (params: {
    fileUri: string;
    fileName: string;
    mimeType?: string | null;
    jobTitle?: string;
    jobDescription: string;
  }) => {
    const form = new FormData();
    form.append("jobTitle", params.jobTitle?.trim() ?? "");
    form.append("jobDescription", params.jobDescription.trim());
    form.append("resumePdf", {
      uri: params.fileUri,
      name: params.fileName || "resume.pdf",
      type: params.mimeType || "application/pdf",
    } as unknown as Blob);

    return apiRequest<{ analysis: Record<string, any> }>("/ats/analyze", {
      method: "POST",
      body: form,
    });
  },

  getAtsHistory: () => apiRequest<{ analyses: Array<Record<string, any>> }>("/ats/analyses"),

  getInsights: () => apiRequest<Record<string, any>>("/insights"),

  generateRoadmap: (planType: "7_day" | "30_day" | "project" | "interview") =>
    apiRequest<{ roadmap: Record<string, any> }>("/insights/roadmap", {
      method: "POST",
      body: JSON.stringify({ planType }),
    }),

  toggleRoadmapTask: (taskId: string, completed: boolean) =>
    apiRequest(`/insights/roadmap/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify({ completed }),
    }),

  getJobs: (params?: {
    q?: string;
    workMode?: string;
    remoteType?: string;
    employmentType?: string;
    location?: string;
    entryLevel?: boolean;
    savedOnly?: boolean;
    refresh?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.workMode) qs.set("workMode", params.workMode);
    if (params?.remoteType) qs.set("remoteType", params.remoteType);
    if (params?.employmentType) qs.set("employmentType", params.employmentType);
    if (params?.location) qs.set("location", params.location);
    if (params?.entryLevel) qs.set("entryLevel", "true");
    if (params?.savedOnly) qs.set("savedOnly", "true");
    if (params?.refresh) qs.set("refresh", "true");
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest<Record<string, any>>(`/jobs${suffix}`);
  },

  refreshJobs: (q?: string) =>
    apiRequest<Record<string, any>>("/jobs/refresh", {
      method: "POST",
      body: JSON.stringify({ q }),
    }),

  submitJob: (body: Record<string, unknown>) =>
    apiRequest<{ job: Record<string, any> }>("/jobs/submit", { method: "POST", body: JSON.stringify(body) }),

  toggleSaveJob: (jobId: string, save: boolean) =>
    apiRequest<{ saved: boolean; jobId?: string }>(`/jobs/${encodeURIComponent(jobId)}/save`, {
      method: save ? "POST" : "DELETE",
    }),

  getConversations: () => apiRequest<{ conversations: Array<Record<string, any>> }>("/ai/conversations"),

  createConversation: (title?: string) =>
    apiRequest<{ conversation: Record<string, any> }>("/ai/conversations", {
      method: "POST",
      body: JSON.stringify({ title }),
    }),

  getConversation: (id: string) =>
    apiRequest<{ conversation: Record<string, any>; messages: Array<Record<string, any>> }>(`/ai/conversations/${id}`),

  deleteConversation: (id: string) =>
    apiRequest(`/ai/conversations/${id}`, { method: "DELETE" }),

  sendMessage: (conversationId: string, content: string) =>
    apiRequest<{ message: Record<string, any>; disclaimer: string }>(`/ai/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify({ content }),
    }),

  exportPrivacyData: () => apiRequest<Record<string, any>>("/privacy/export"),

  deleteAccount: () =>
    apiRequest<{ deleted: boolean }>("/privacy/delete-account", {
      method: "POST",
      body: JSON.stringify({ confirm: true }),
    }),
};
