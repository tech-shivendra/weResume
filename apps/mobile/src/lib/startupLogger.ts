import type { MobileUserProfile } from "../stores/authStore";

export type StartupPhase =
  | "booting"
  | "hydrating"
  | "verifying_session"
  | "ready"
  | "offline_retry"
  | "unauthenticated";

export interface StartupLogEntry {
  phase: StartupPhase | "lifecycle" | "auth_callback" | "network";
  message: string;
  timestamp: string;
  meta?: Record<string, string | number | boolean | null | undefined>;
}

const startupLogBuffer: StartupLogEntry[] = [];

export function logStartupEvent(
  phase: StartupLogEntry["phase"],
  message: string,
  meta?: StartupLogEntry["meta"],
): void {
  const entry: StartupLogEntry = {
    phase,
    message,
    timestamp: new Date().toISOString(),
    meta,
  };
  startupLogBuffer.push(entry);
  if (startupLogBuffer.length > 50) {
    startupLogBuffer.shift();
  }
  if (typeof __DEV__ !== "undefined" && __DEV__) {
    // Non-secret diagnostic trace for debugging startup/session transitions
    console.info(`[WeResume:${phase}] ${message}`, meta ?? {});
  }
}

export function getRecentStartupLogs(): StartupLogEntry[] {
  return [...startupLogBuffer];
}

export interface DecodedJwtClaims {
  sub: string;
  email: string | null;
  name: string | null;
  exp: number | null;
  isExpired: boolean;
}

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);

  if (typeof globalThis.atob === "function") {
    const binary = globalThis.atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }

  return Buffer.from(padded, "base64").toString("utf8");
}

export function decodeJwtClaims(token: string | null | undefined, nowSeconds = Math.floor(Date.now() / 1000)): DecodedJwtClaims | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const jsonText = decodeBase64Url(parts[1]);
    const payload = JSON.parse(jsonText) as Record<string, unknown>;
    const sub = typeof payload.sub === "string" && payload.sub.trim() ? payload.sub.trim() : null;
    if (!sub) return null;

    const email = typeof payload.email === "string" ? payload.email : null;
    const meta = (payload.user_metadata as Record<string, unknown> | undefined) ?? {};
    const name =
      typeof meta.full_name === "string"
        ? meta.full_name
        : typeof meta.name === "string"
          ? meta.name
          : email
            ? email.split("@")[0] ?? "WeResume User"
            : null;
    const exp = typeof payload.exp === "number" ? payload.exp : null;
    const isExpired = exp !== null ? exp <= nowSeconds : false;

    return { sub, email, name, exp, isExpired };
  } catch {
    return null;
  }
}

export function buildProfileFromJwtClaims(token: string): MobileUserProfile | null {
  const claims = decodeJwtClaims(token);
  if (!claims || claims.isExpired) return null;
  return {
    id: claims.sub,
    fullName: claims.name,
    email: claims.email,
    avatarUrl: null,
    headline: null,
    onboardingStep: 1,
    onboardingCompletedAt: null,
  };
}

export function resolveTargetRouteForSession(params: {
  hydrated: boolean;
  accessToken: string | null;
  user: MobileUserProfile | null;
  currentSegment: string | undefined;
}): string | null {
  if (!params.hydrated) return null;

  const inAuthGroup = params.currentSegment === "(auth)";
  const inAuthCallback = params.currentSegment === "auth";
  const inOnboardingGroup = params.currentSegment === "(onboarding)";
  const atRootIndex = !params.currentSegment || params.currentSegment === "index";

  if (inAuthCallback) {
    return null;
  }

  if (!params.accessToken) {
    return inAuthGroup ? null : "/(auth)/welcome";
  }

  if (!params.user) {
    return null;
  }

  if (!params.user.onboardingCompletedAt) {
    return inOnboardingGroup ? null : "/(onboarding)/target-role";
  }

  if (inAuthGroup || inOnboardingGroup || atRootIndex) {
    return "/(tabs)";
  }

  return null;
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
