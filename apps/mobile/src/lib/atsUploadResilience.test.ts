import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockStoreState } = vi.hoisted(() => ({
  mockStoreState: {
    accessToken: "token-initial",
    refreshToken: "refresh-initial",
    user: { id: "user-1", email: "user@example.com" },
    apiBaseUrlOverride: "https://weresume-api-us.onrender.com/api/v1",
    setSession: vi.fn(async (nextAccess: string, _user: unknown, nextRefresh?: string | null) => {
      mockStoreState.accessToken = nextAccess;
      if (nextRefresh !== undefined) {
        mockStoreState.refreshToken = nextRefresh ?? "";
      }
    }),
    clearSession: vi.fn(async () => {
      mockStoreState.accessToken = "";
      mockStoreState.refreshToken = "";
    }),
  },
}));

vi.mock("react-native", () => ({
  Platform: { OS: "android" },
}));

vi.mock("expo-constants", () => ({
  default: { isDevice: true },
}));

vi.mock("../lib/supabase", () => ({
  isSupabaseConfigured: () => false,
  getMobileSupabaseClient: () => null,
}));

vi.mock("../lib/supabaseCloudBackend", () => ({
  handleSupabaseCloudFallback: vi.fn(),
}));

vi.mock("../stores/authStore", () => ({
  useAuthStore: {
    getState: () => mockStoreState,
  },
}));

import { ApiError, weResumeApi, REMOTE_COLD_START_TIMEOUT_MS, resetApiAvailabilityCache } from "../services/apiClient";
import { runGuardedUiAction } from "./uiError";

describe("Issue 1 — ATS PDF Upload API Resilience", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetApiAvailabilityCache();
    mockStoreState.accessToken = "token-initial";
    mockStoreState.refreshToken = "refresh-initial";
    mockStoreState.apiBaseUrlOverride = "https://weresume-api-us.onrender.com/api/v1";
    mockStoreState.setSession.mockClear();
    mockStoreState.clearSession.mockClear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("uses shared weResumeApi.analyzeAtsPdf in ats.tsx without raw fetch or direct resp.json()", () => {
    const atsSrc = fs.readFileSync(path.resolve(__dirname, "../../app/ats.tsx"), "utf8");
    expect(atsSrc).toContain("weResumeApi.analyzeAtsPdf");
    expect(atsSrc).not.toMatch(/\bfetch\s*\(/);
    expect(atsSrc).not.toContain("resp.json()");
  });

  it("sends multipart FormData with expected fields, auth header, and no manual Content-Type override", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ analysis: { id: "ats-1", result: { overallScore: 84 } } }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await weResumeApi.analyzeAtsPdf({
      fileUri: "file:///tmp/resume.pdf",
      fileName: "resume.pdf",
      mimeType: "application/pdf",
      jobTitle: "Backend Engineer",
      jobDescription: "TypeScript Node.js PostgreSQL REST APIs",
    });

    expect(result.analysis.id).toBe("ats-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe("https://weresume-api-us.onrender.com/api/v1/ats/analyze");
    expect(call[1].method).toBe("POST");
    const headers = call[1].headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer token-initial");
    expect(headers["Content-Type"]).toBeUndefined();
    expect(call[1].body).toBeInstanceOf(FormData);
    const form = call[1].body as FormData;
    expect(form.get("jobTitle")).toBe("Backend Engineer");
    expect(form.get("jobDescription")).toBe("TypeScript Node.js PostgreSQL REST APIs");
    expect(form.get("resumePdf")).toBeTruthy();
  });

  it("applies the 75-second remote cold-start timeout to ATS PDF upload", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const pending = expect(
      weResumeApi.analyzeAtsPdf({
        fileUri: "file:///tmp/resume.pdf",
        fileName: "resume.pdf",
        jobDescription: "TypeScript Node.js PostgreSQL REST APIs",
      }),
    ).rejects.toMatchObject({ status: 0, code: "NETWORK_UNREACHABLE" });

    await vi.advanceTimersByTimeAsync(REMOTE_COLD_START_TIMEOUT_MS + 50);
    await pending;
  });

  it("refreshes access token on 401 and retries ATS PDF upload once", async () => {
    let uploadAttempt = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/auth/refresh")) {
        return new Response(
          JSON.stringify({
            accessToken: "token-refreshed",
            refreshToken: "refresh-2",
            user: mockStoreState.user,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      uploadAttempt += 1;
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      if (uploadAttempt === 1) {
        expect(auth).toBe("Bearer token-initial");
        return new Response(JSON.stringify({ error: "Expired token" }), { status: 401 });
      }
      expect(auth).toBe("Bearer token-refreshed");
      return new Response(JSON.stringify({ analysis: { id: "ats-retry-ok" } }), { status: 201 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await weResumeApi.analyzeAtsPdf({
      fileUri: "file:///tmp/resume.pdf",
      fileName: "resume.pdf",
      jobDescription: "TypeScript Node.js PostgreSQL REST APIs",
    });
    expect(result.analysis.id).toBe("ats-retry-ok");
    expect(uploadAttempt).toBe(2);
    expect(mockStoreState.setSession).toHaveBeenCalledTimes(1);
  });

  it("handles HTML 502, malformed JSON, and empty error responses safely without leaking HTML", async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response("<!DOCTYPE html><html><body>502 Bad Gateway</body></html>", { status: 502 }),
    ) as unknown as typeof fetch;

    await expect(
      weResumeApi.analyzeAtsPdf({
        fileUri: "file:///tmp/resume.pdf",
        fileName: "resume.pdf",
        jobDescription: "TypeScript Node.js PostgreSQL REST APIs",
      }),
    ).rejects.toMatchObject({
      status: 502,
      code: "INVALID_RESPONSE",
      message: expect.stringContaining("waking up or temporarily unavailable"),
    });

    globalThis.fetch = vi.fn(async () => new Response("{broken-json", { status: 200 })) as unknown as typeof fetch;
    await expect(
      weResumeApi.analyzeAtsPdf({
        fileUri: "file:///tmp/resume.pdf",
        fileName: "resume.pdf",
        jobDescription: "TypeScript Node.js PostgreSQL REST APIs",
      }),
    ).rejects.toMatchObject({
      status: 502,
      code: "INVALID_RESPONSE",
    });

    globalThis.fetch = vi.fn(async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    await expect(
      weResumeApi.analyzeAtsPdf({
        fileUri: "file:///tmp/resume.pdf",
        fileName: "resume.pdf",
        jobDescription: "TypeScript Node.js PostgreSQL REST APIs",
      }),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("prevents duplicate ATS submissions and resets loading state on failure", async () => {
    const lockRef = { current: false };
    let busy = false;
    let errorMessage: string | null = null;
    let calls = 0;
    let rejectPending!: (err: Error) => void;

    const trigger = () =>
      runGuardedUiAction({
        lockRef,
        setBusy: (v) => {
          busy = v;
        },
        setError: (m) => {
          errorMessage = m;
        },
        showAlert: vi.fn(),
        fallbackMessage: "Could not run ATS analysis right now.",
        action: () => {
          calls += 1;
          return new Promise((_resolve, reject) => {
            rejectPending = reject;
          });
        },
      });

    const first = trigger();
    expect(busy).toBe(true);
    await trigger(); // duplicate tap ignored while lockRef.current is true
    expect(calls).toBe(1);

    rejectPending(new ApiError(502, "Server waking up"));
    await first;
    expect(busy).toBe(false);
    expect(lockRef.current).toBe(false);
    expect(errorMessage).toBe("Server waking up");
  });
});
