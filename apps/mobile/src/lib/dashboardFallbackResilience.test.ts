import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CloudBackendError } from "./cloudCapabilities";

const { mockStoreState, mockFallback } = vi.hoisted(() => ({
  mockStoreState: {
    accessToken: "jwt-token",
    refreshToken: "refresh-token",
    user: { id: "user-1", email: "user@example.com" },
    apiBaseUrlOverride: "https://weresume-api-us.onrender.com/api/v1",
    setSession: vi.fn(),
    clearSession: vi.fn(),
  },
  mockFallback: vi.fn(),
}));

vi.mock("react-native", () => ({
  Platform: { OS: "android" },
}));

vi.mock("expo-constants", () => ({
  default: { isDevice: true },
}));

vi.mock("./supabase", () => ({
  isSupabaseConfigured: () => true,
  getMobileSupabaseClient: () => null,
}));

vi.mock("./supabaseCloudBackend", () => ({
  handleSupabaseCloudFallback: mockFallback,
}));

vi.mock("../stores/authStore", () => ({
  useAuthStore: {
    getState: () => mockStoreState,
  },
}));

import { weResumeApi } from "../services/apiClient";
import { mergeDashboardWithFallbackGuard } from "./dashboardCacheSync";

describe("Stage 8C-1 Phase G — API Timeout & Fallback Resilience", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("triggers Supabase fallback when GET /dashboard times out and preserves cached metrics on partial failure", async () => {
    const abortErr = new Error("The operation was aborted.");
    abortErr.name = "AbortError";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abortErr));

    const cachedPrimary = {
      readiness: { totalScore: 64 },
      snapshot: {
        githubRepositories: 45,
        githubRepositoriesAvailable: true,
        githubRepositoriesSource: "synced_repositories",
        githubRepositoriesFreshness: "fresh",
        codingProblemsLabel: "LEETCODE",
        codingProblemsSolved: 41,
        codingProblemsAvailable: true,
        projectsCount: 12,
      },
    };

    mockFallback.mockResolvedValueOnce({
      _dataSource: "supabase_fallback",
      readiness: { totalScore: 64 },
      snapshot: {
        githubRepositories: 45,
        githubRepositoriesAvailable: true,
        githubRepositoriesSource: "synced_repositories",
        githubRepositoriesFreshness: "fresh",
        codingProblemsLabel: "LEETCODE",
        codingProblemsSolved: 41,
        codingProblemsAvailable: true,
        projectsCount: 12,
      },
    });

    const fallbackRes = await weResumeApi.getDashboard();
    expect(mockFallback).toHaveBeenCalledWith("/dashboard", {});
    const guarded = mergeDashboardWithFallbackGuard(cachedPrimary, fallbackRes);
    expect(guarded.snapshot.githubRepositories).toBe(45);
    expect(guarded.snapshot.codingProblemsSolved).toBe(41);

    // Partial fallback failure rejects cleanly instead of fabricating zeroes
    mockFallback.mockRejectedValueOnce(
      new CloudBackendError("Unavailable", 503, "Partial cloud read failed", "FALLBACK_INCOMPLETE"),
    );
    await expect(weResumeApi.getDashboard()).rejects.toMatchObject({
      status: 503,
      code: "FALLBACK_INCOMPLETE",
    });
  });

  it("surfaces network error cleanly when device is offline and fallback also rejects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Network request failed")));
    mockFallback.mockRejectedValueOnce(new TypeError("Supabase network unreachable"));

    await expect(weResumeApi.getDashboard()).rejects.toMatchObject({
      status: 503,
      message: "Supabase network unreachable",
    });
  });
});
