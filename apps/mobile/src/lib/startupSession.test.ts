import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveTargetRouteForSession } from "./startupLogger";
import {
  refreshSupabaseSessionSingleFlight,
  resetStartupSessionCoordinatorForTests,
  restoreStartupSession,
  type StartupSessionAuthState,
  type StartupSessionDeps,
} from "./startupSession";
import type { MobileUserProfile } from "../stores/authStore";

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

function makeCompletedProfile(overrides: Partial<MobileUserProfile> = {}): MobileUserProfile {
  return {
    id: "user-123",
    fullName: "Shivendra Pratap Singh",
    email: "dev@weresume.app",
    avatarUrl: null,
    headline: "Frontend Developer",
    onboardingStep: 4,
    onboardingCompletedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function createHarness(initial: Partial<StartupSessionAuthState> = {}) {
  const state: StartupSessionAuthState = {
    hydrated: true,
    accessToken: null,
    refreshToken: null,
    user: null,
    cachedVerifiedProfile: null,
    ...initial,
  };

  const deps: StartupSessionDeps = {
    timeoutMs: 40,
    getState: () => ({ ...state }),
    setUser: vi.fn((user) => {
      state.user = user;
    }),
    setVerifiedProfile: vi.fn(async (profile) => {
      state.user = profile;
      state.cachedVerifiedProfile = profile;
    }),
    updateTokens: vi.fn(async (accessToken, refreshToken) => {
      state.accessToken = accessToken;
      if (refreshToken !== undefined) state.refreshToken = refreshToken;
    }),
    clearSession: vi.fn(async () => {
      state.accessToken = null;
      state.refreshToken = null;
      state.user = null;
      state.cachedVerifiedProfile = null;
    }),
    fetchMe: vi.fn(),
    verifySupabaseUser: vi.fn(),
    refreshSupabaseSession: vi.fn(),
    loadSupabaseProfile: vi.fn(),
  };

  return { state, deps };
}

describe("Phase J2-I — Startup Session Restoration & Onboarding State Preservation", () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const validJwt = makeJwt({ sub: "user-123", email: "dev@weresume.app", exp: nowSec + 3600 });
  const freshJwt = makeJwt({ sub: "user-123", email: "dev@weresume.app", exp: nowSec + 7200 });
  const expiredJwt = makeJwt({ sub: "user-123", email: "dev@weresume.app", exp: nowSec - 300 });

  beforeEach(() => {
    resetStartupSessionCoordinatorForTests();
    vi.clearAllMocks();
  });

  it("1. routes completed onboarding + valid session directly to Home", async () => {
    const completed = makeCompletedProfile();
    const { state, deps } = createHarness({
      accessToken: validJwt,
      refreshToken: "ref-1",
    });
    vi.mocked(deps.fetchMe).mockResolvedValue({ profile: completed });

    const outcome = await restoreStartupSession(deps);
    expect(outcome).toEqual({ status: "ready", user: completed, source: "api_me" });
    expect(
      resolveTargetRouteForSession({
        hydrated: state.hydrated,
        accessToken: state.accessToken,
        user: state.user,
        currentSegment: undefined,
      }),
    ).toBe("/(tabs)");
  });

  it("2. refreshes expired access token + queries authoritative profile -> Home (never Onboarding)", async () => {
    const completed = makeCompletedProfile();
    const { state, deps } = createHarness({
      accessToken: expiredJwt,
      refreshToken: "ref-valid",
    });
    vi.mocked(deps.fetchMe).mockRejectedValue(new Error("Request aborted after timeout"));
    vi.mocked(deps.refreshSupabaseSession).mockResolvedValue({
      session: { accessToken: freshJwt, refreshToken: "ref-rotated", userId: "user-123" },
      permanentlyInvalid: false,
    });
    vi.mocked(deps.loadSupabaseProfile).mockResolvedValue({ profile: completed });

    const outcome = await restoreStartupSession(deps);
    expect(outcome).toEqual({ status: "ready", user: completed, source: "supabase_profile" });
    expect(state.accessToken).toBe(freshJwt);
    expect(state.refreshToken).toBe("ref-rotated");
    expect(state.user?.onboardingCompletedAt).toBe(completed.onboardingCompletedAt);
    expect(
      resolveTargetRouteForSession({
        hydrated: state.hydrated,
        accessToken: state.accessToken,
        user: state.user,
        currentSegment: undefined,
      }),
    ).toBe("/(tabs)");
  });

  it("3. handles /me responding after timeout and promotes authoritative profile cleanly", async () => {
    const cachedCompleted = makeCompletedProfile({ headline: "Cached Role" });
    const latestFromServer = makeCompletedProfile({ headline: "Backend Engineer" });

    let resolveLateMe!: (v: { profile: MobileUserProfile }) => void;
    const lateMePromise = new Promise<{ profile: MobileUserProfile }>((res) => {
      resolveLateMe = res;
    });

    const { state, deps } = createHarness({
      accessToken: validJwt,
      refreshToken: "ref-1",
      cachedVerifiedProfile: cachedCompleted,
    });
    deps.timeoutMs = 15;
    vi.mocked(deps.fetchMe).mockReturnValue(lateMePromise);
    vi.mocked(deps.verifySupabaseUser).mockResolvedValue({ userId: "user-123" });
    vi.mocked(deps.loadSupabaseProfile).mockRejectedValue(new Error("PostgREST timeout"));

    const outcome = await restoreStartupSession(deps);
    expect(outcome.status).toBe("ready");
    if (outcome.status === "ready") {
      expect(outcome.source).toBe("verified_cache");
      expect(outcome.user.onboardingCompletedAt).toBe(cachedCompleted.onboardingCompletedAt);
    }
    expect(
      resolveTargetRouteForSession({
        hydrated: state.hydrated,
        accessToken: state.accessToken,
        user: state.user,
        currentSegment: undefined,
      }),
    ).toBe("/(tabs)");

    resolveLateMe({ profile: latestFromServer });
    await new Promise((r) => setTimeout(r, 10));
    expect(state.user?.headline).toBe("Backend Engineer");
    expect(state.cachedVerifiedProfile?.headline).toBe("Backend Engineer");
  });

  it("4. survives Render cold-start delay by resolving Supabase profile without flashing Onboarding", async () => {
    const completed = makeCompletedProfile();
    const { state, deps } = createHarness({
      accessToken: validJwt,
      refreshToken: "ref-1",
    });
    deps.timeoutMs = 20;
    vi.mocked(deps.fetchMe).mockImplementation(
      () => new Promise(() => {}), // simulates Render Free cold start exceeding timeout
    );
    vi.mocked(deps.verifySupabaseUser).mockResolvedValue({ userId: "user-123" });
    vi.mocked(deps.loadSupabaseProfile).mockResolvedValue({ profile: completed });

    const outcome = await restoreStartupSession(deps);
    expect(outcome).toEqual({ status: "ready", user: completed, source: "supabase_profile" });
    expect(
      resolveTargetRouteForSession({
        hydrated: state.hydrated,
        accessToken: state.accessToken,
        user: state.user,
        currentSegment: "(root)",
      }),
    ).not.toBe("/(onboarding)/target-role");
  });

  it("5 & 6. routes valid user with incomplete onboarding or new user profile to onboarding", async () => {
    const incomplete = makeCompletedProfile({ onboardingStep: 2, onboardingCompletedAt: null });
    const { state, deps } = createHarness({
      accessToken: validJwt,
      refreshToken: "ref-1",
    });
    vi.mocked(deps.fetchMe).mockResolvedValue({ profile: incomplete });

    const outcome = await restoreStartupSession(deps);
    expect(outcome).toEqual({ status: "ready", user: incomplete, source: "api_me" });
    expect(
      resolveTargetRouteForSession({
        hydrated: state.hydrated,
        accessToken: state.accessToken,
        user: state.user,
        currentSegment: undefined,
      }),
    ).toBe("/(onboarding)/target-role");
  });

  it("7. routes unauthenticated startup (no stored session) straight to welcome without Home access", async () => {
    const { state, deps } = createHarness({
      accessToken: null,
      refreshToken: null,
    });

    const outcome = await restoreStartupSession(deps);
    expect(outcome.status).toBe("unauthenticated");
    expect(deps.fetchMe).not.toHaveBeenCalled();
    expect(
      resolveTargetRouteForSession({
        hydrated: state.hydrated,
        accessToken: state.accessToken,
        user: state.user,
        currentSegment: undefined,
      }),
    ).toBe("/(auth)/welcome");
  });

  it("8. clears session and routes to welcome when refresh token is invalid or revoked", async () => {
    const { state, deps } = createHarness({
      accessToken: expiredJwt,
      refreshToken: "revoked-refresh-token",
      cachedVerifiedProfile: makeCompletedProfile(),
    });
    vi.mocked(deps.fetchMe).mockRejectedValue(new Error("Timed out"));
    vi.mocked(deps.refreshSupabaseSession).mockResolvedValue({
      session: null,
      permanentlyInvalid: true,
      error: "Invalid Refresh Token: Already Used",
    });

    const outcome = await restoreStartupSession(deps);
    expect(outcome.status).toBe("unauthenticated");
    expect(deps.clearSession).toHaveBeenCalledTimes(1);
    expect(state.accessToken).toBeNull();
    expect(state.cachedVerifiedProfile).toBeNull();
    expect(
      resolveTargetRouteForSession({
        hydrated: state.hydrated,
        accessToken: state.accessToken,
        user: state.user,
        currentSegment: undefined,
      }),
    ).toBe("/(auth)/welcome");
  });

  it("9. holds navigation during delayed hydration until hydrated becomes true", async () => {
    const { state, deps } = createHarness({ hydrated: false });
    const outcome = await restoreStartupSession(deps);
    expect(outcome).toEqual({ status: "hydrating" });
    expect(
      resolveTargetRouteForSession({
        hydrated: state.hydrated,
        accessToken: state.accessToken,
        user: state.user,
        currentSegment: undefined,
      }),
    ).toBeNull();
  });

  it("10 & 11. deduplicates repeated renders and concurrent refresh calls without loops", async () => {
    const completed = makeCompletedProfile();
    const { deps } = createHarness({
      accessToken: expiredJwt,
      refreshToken: "ref-shared",
    });
    vi.mocked(deps.fetchMe).mockRejectedValue(new Error("Timeout"));
    vi.mocked(deps.refreshSupabaseSession).mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 15));
      return {
        session: { accessToken: freshJwt, refreshToken: "ref-new", userId: "user-123" },
        permanentlyInvalid: false,
      };
    });
    vi.mocked(deps.loadSupabaseProfile).mockResolvedValue({ profile: completed });

    const [r1, r2, r3] = await Promise.all([
      restoreStartupSession(deps),
      restoreStartupSession(deps),
      restoreStartupSession(deps),
    ]);
    expect(r1).toEqual(r2);
    expect(r2).toEqual(r3);
    expect(deps.fetchMe).toHaveBeenCalledTimes(1);
    expect(deps.refreshSupabaseSession).toHaveBeenCalledTimes(1);

    const directRefreshSpy = vi.fn(async (tok: string) => {
      await new Promise((r) => setTimeout(r, 10));
      return {
        session: { accessToken: freshJwt, refreshToken: `${tok}-next`, userId: "user-123" },
        permanentlyInvalid: false,
      };
    });
    await Promise.all([
      refreshSupabaseSessionSingleFlight("ref-concurrent", directRefreshSpy),
      refreshSupabaseSessionSingleFlight("ref-concurrent", directRefreshSpy),
    ]);
    expect(directRefreshSpy).toHaveBeenCalledTimes(1);
  });

  it("12. transitions cleanly from fallback/cached state when authoritative server profile overrides onboarding", async () => {
    const cachedCompleted = makeCompletedProfile();
    const authoritativeIncomplete = makeCompletedProfile({ onboardingCompletedAt: null });

    let resolveDelayedMe!: (v: { profile: MobileUserProfile }) => void;
    const { state, deps } = createHarness({
      accessToken: validJwt,
      refreshToken: "ref-1",
      cachedVerifiedProfile: cachedCompleted,
    });
    deps.timeoutMs = 15;
    vi.mocked(deps.fetchMe).mockImplementation(
      () =>
        new Promise((res) => {
          resolveDelayedMe = res;
        }),
    );
    vi.mocked(deps.verifySupabaseUser).mockResolvedValue({ userId: "user-123" });
    vi.mocked(deps.loadSupabaseProfile).mockRejectedValue(new Error("Temporary network error"));

    await restoreStartupSession(deps);
    expect(
      resolveTargetRouteForSession({
        hydrated: true,
        accessToken: state.accessToken,
        user: state.user,
        currentSegment: undefined,
      }),
    ).toBe("/(tabs)");

    resolveDelayedMe({ profile: authoritativeIncomplete });
    await new Promise((r) => setTimeout(r, 10));
    expect(state.user?.onboardingCompletedAt).toBeNull();
    expect(
      resolveTargetRouteForSession({
        hydrated: true,
        accessToken: state.accessToken,
        user: state.user,
        currentSegment: "(tabs)",
      }),
    ).toBe("/(onboarding)/target-role");
  });

  it("13. security: never trusts unverified JWT claims or expired tokens when server checks fail offline", async () => {
    const forgedJwt = makeJwt({
      sub: "user-999",
      email: "spoof@example.com",
      user_metadata: { full_name: "Forged User" },
      exp: nowSec + 3600,
    });

    const { state, deps } = createHarness({
      accessToken: forgedJwt,
      refreshToken: null,
    });
    vi.mocked(deps.fetchMe).mockRejectedValue(new Error("Network unreachable"));
    vi.mocked(deps.verifySupabaseUser).mockRejectedValue(new Error("Network unreachable"));

    const outcome = await restoreStartupSession(deps);
    expect(outcome.status).toBe("retry");
    expect(state.user).toBeNull();
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.setVerifiedProfile).not.toHaveBeenCalled();

    // Expired token during transient offline refresh also blocks Home/Onboarding without server verification
    const { state: expiredState, deps: expiredDeps } = createHarness({
      accessToken: expiredJwt,
      refreshToken: "ref-1",
      cachedVerifiedProfile: makeCompletedProfile(),
    });
    vi.mocked(expiredDeps.fetchMe).mockRejectedValue(new Error("Offline"));
    vi.mocked(expiredDeps.refreshSupabaseSession).mockResolvedValue({
      session: null,
      permanentlyInvalid: false,
      error: "Network request failed",
    });

    const expiredOutcome = await restoreStartupSession(expiredDeps);
    expect(expiredOutcome.status).toBe("retry");
    expect(expiredState.user).toBeNull();
  });
});
