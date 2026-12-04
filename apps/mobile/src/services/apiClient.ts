import Constants from "expo-constants";
import { Platform } from "react-native";
import { isSupabaseConfigured } from "../lib/supabase";
import { handleSupabaseCloudFallback } from "../lib/supabaseCloudBackend";
import { useAuthStore, type MobileUserProfile } from "../stores/authStore";

let localApiSkipUntil = 0;

export function resetApiAvailabilityCache(): void {
  localApiSkipUntil = 0;
}

export function normalizeApiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (trimmed.endsWith("/api/v1")) return trimmed;
  return `${trimmed}/api/v1`;
}

function resolveDefaultApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) return normalizeApiBaseUrl(configured);
  // Only map localhost to 10.0.2.2 when explicitly running on an Android emulator
  if (Platform.OS === "android" && Constants.isDevice === false) {
    return "http://10.0.2.2:4000/api/v1";
  }
  return "http://localhost:4000/api/v1";
}

export function getApiBaseUrl(): string {
  const override = useAuthStore.getState().apiBaseUrlOverride;
  if (override) {
    return normalizeApiBaseUrl(override);
  }
  return resolveDefaultApiBaseUrl();
}

export const API_BASE_URL = resolveDefaultApiBaseUrl();

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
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
  const isHttpLocal = baseUrl.startsWith("http://");

  if (canUseSupabaseFallback && isHttpLocal && Date.now() < localApiSkipUntil) {
    try {
      return await handleSupabaseCloudFallback<T>(path, options);
    } catch (fbErr) {
      throw fbErr instanceof ApiError
        ? fbErr
        : new ApiError(400, fbErr instanceof Error ? fbErr.message : "Cloud sync error.");
    }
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
  const effectiveTimeout = options.timeoutMs ?? (isHttpLocal ? 2500 : 12000);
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
        throw fbErr instanceof ApiError
          ? fbErr
          : new ApiError(400, fbErr instanceof Error ? fbErr.message : "Cloud sync error.");
      }
    }
    const reason = err instanceof Error && err.name === "AbortError" ? "timed out" : "unreachable";
    throw new ApiError(
      0,
      `Cannot reach weResume API (${baseUrl}) — request ${reason}.`,
      "NETWORK_UNREACHABLE",
    );
  } finally {
    clearTimeout(timeout);
  }

  if (res.status === 401 && !options.skipAuth) {
    if (refreshToken && !options._retried) {
      try {
        const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
        if (refreshRes.ok) {
          const refreshed = (await refreshRes.json()) as {
            accessToken: string;
            refreshToken?: string;
            user: MobileUserProfile;
          };
          await setSession(refreshed.accessToken, refreshed.user, refreshed.refreshToken ?? refreshToken);
          return apiRequest<T>(path, { ...options, _retried: true });
        }
      } catch {
        // Fall through to clearSession
      }
    }
    await clearSession();
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { error: text || "Unexpected non-JSON server response" };
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.error ?? "Request failed"),
      typeof data.code === "string" ? data.code : undefined,
    );
  }

  return data as T;
}

export const novaApi = {
  checkHealth: (overrideUrl?: string) => {
    resetApiAvailabilityCache();
    const target = overrideUrl ? normalizeApiBaseUrl(overrideUrl) : getApiBaseUrl();
    return fetch(`${target}/health`, { headers: { Accept: "application/json" } }).then(async (r) => {
      if (!r.ok) throw new ApiError(r.status, `Health check failed (${r.status})`);
      return (await r.json()) as { ok: boolean; databaseMode?: string; features?: Record<string, boolean> };
    });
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

  getIntegrations: () => apiRequest<{ integrations: Array<Record<string, any>> }>("/integrations"),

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

  getJobs: (params?: { q?: string; workMode?: string; employmentType?: string }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.workMode) qs.set("workMode", params.workMode);
    if (params?.employmentType) qs.set("employmentType", params.employmentType);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest<Record<string, any>>(`/jobs${suffix}`);
  },

  submitJob: (body: Record<string, unknown>) =>
    apiRequest<{ job: Record<string, any> }>("/jobs/submit", { method: "POST", body: JSON.stringify(body) }),

  toggleSaveJob: (jobId: string, save: boolean) =>
    apiRequest(`/jobs/${jobId}/save`, { method: save ? "POST" : "DELETE" }),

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
