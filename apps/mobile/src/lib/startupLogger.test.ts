import { describe, expect, it } from "vitest";
import {
  buildProfileFromJwtClaims,
  decodeJwtClaims,
  resolveTargetRouteForSession,
  withTimeout,
} from "./startupLogger";

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

describe("Mobile Startup & Session Restoration", () => {
  it("decodes valid JWT claims and rejects expired tokens", () => {
    const now = Math.floor(Date.now() / 1000);
    const validJwt = makeJwt({
      sub: "user-123",
      email: "dev@weresume.app",
      user_metadata: { full_name: "Dev Tester" },
      exp: now + 3600,
    });
    const claims = decodeJwtClaims(validJwt, now);
    expect(claims?.sub).toBe("user-123");
    expect(claims?.email).toBe("dev@weresume.app");
    expect(claims?.name).toBe("Dev Tester");
    expect(claims?.isExpired).toBe(false);

    const profile = buildProfileFromJwtClaims(validJwt);
    expect(profile?.id).toBe("user-123");
    expect(profile?.fullName).toBe("Dev Tester");

    const expiredJwt = makeJwt({ sub: "user-123", exp: now - 60 });
    expect(decodeJwtClaims(expiredJwt, now)?.isExpired).toBe(true);
    expect(buildProfileFromJwtClaims(expiredJwt)).toBeNull();
  });

  it("routes deterministically across cold boot, onboarding, and authenticated relaunch", () => {
    // Still hydrating -> do not navigate prematurely
    expect(
      resolveTargetRouteForSession({
        hydrated: false,
        accessToken: null,
        user: null,
        currentSegment: undefined,
      }),
    ).toBeNull();

    // Unauthenticated on root -> send to welcome
    expect(
      resolveTargetRouteForSession({
        hydrated: true,
        accessToken: null,
        user: null,
        currentSegment: undefined,
      }),
    ).toBe("/(auth)/welcome");

    // Authenticated without onboarding completion -> route to target-role onboarding
    const baseUser = {
      id: "u1",
      fullName: "Aarav",
      email: "a@example.com",
      avatarUrl: null,
      headline: null,
      onboardingStep: 1,
      onboardingCompletedAt: null,
    };
    expect(
      resolveTargetRouteForSession({
        hydrated: true,
        accessToken: "tok",
        user: baseUser,
        currentSegment: "(auth)",
      }),
    ).toBe("/(onboarding)/target-role");

    // Authenticated & onboarded at root `/` or `(auth)` -> route straight to `(tabs)`
    expect(
      resolveTargetRouteForSession({
        hydrated: true,
        accessToken: "tok",
        user: { ...baseUser, onboardingCompletedAt: "2026-01-02T00:00:00Z" },
        currentSegment: undefined,
      }),
    ).toBe("/(tabs)");

    // Never interrupt active OAuth callback screen
    expect(
      resolveTargetRouteForSession({
        hydrated: true,
        accessToken: null,
        user: null,
        currentSegment: "auth",
      }),
    ).toBeNull();
  });

  it("enforces hard timeout bounds on hung startup promises", async () => {
    const hung = new Promise<string>(() => {
      // Never resolves
    });
    await expect(withTimeout(hung, 30, "HungCheck")).rejects.toThrow("HungCheck timed out after 30ms");
  });
});
