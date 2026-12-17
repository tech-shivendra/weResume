import { decodeJwtClaims, logStartupEvent, withTimeout } from "./startupLogger";
import type { MobileUserProfile } from "../stores/authStore";

export interface StartupSessionAuthState {
  hydrated: boolean;
  accessToken: string | null;
  refreshToken: string | null;
  user: MobileUserProfile | null;
  cachedVerifiedProfile: MobileUserProfile | null;
}

export interface SupabaseRefreshSessionResult {
  accessToken: string;
  refreshToken: string | null;
  userId: string;
}

export interface RefreshAttemptResult {
  session: SupabaseRefreshSessionResult | null;
  permanentlyInvalid: boolean;
  error?: string;
}

export interface StartupSessionDeps {
  timeoutMs: number;
  getState: () => StartupSessionAuthState;
  setUser: (user: MobileUserProfile | null) => void;
  setVerifiedProfile: (user: MobileUserProfile) => Promise<void>;
  updateTokens: (accessToken: string, refreshToken?: string | null) => Promise<void>;
  clearSession: () => Promise<void>;
  fetchMe: () => Promise<{ profile: MobileUserProfile }>;
  verifySupabaseUser: (
    accessToken: string,
  ) => Promise<{ userId: string | null; permanentlyInvalid?: boolean; error?: string }>;
  refreshSupabaseSession: (refreshToken: string) => Promise<RefreshAttemptResult>;
  loadSupabaseProfile: (
    accessToken: string,
    userId: string,
  ) => Promise<{ profile: MobileUserProfile } | null>;
}

export type StartupRestoreOutcome =
  | { status: "hydrating" }
  | { status: "unauthenticated"; reason: string }
  | { status: "retry"; reason: string }
  | {
      status: "ready";
      user: MobileUserProfile;
      source: "in_memory" | "api_me" | "supabase_profile" | "verified_cache";
    };

export function isPermanentAuthRejection(input: { status?: number | null; message?: string | null }): boolean {
  const status = input.status ?? null;
  if (status === 401 || status === 403) {
    return true;
  }
  const msg = (input.message ?? "").toLowerCase();
  if (
    msg.includes("invalid refresh token") ||
    msg.includes("refresh token not found") ||
    msg.includes("already used") ||
    msg.includes("invalid_grant") ||
    msg.includes("revoked") ||
    msg.includes("session_not_found") ||
    msg.includes("user from sub claim in jwt does not exist") ||
    msg.includes("invalid jwt") ||
    msg.includes("unable to parse or verify signature") ||
    (status === 400 && (msg.includes("token") || msg.includes("refresh") || msg.includes("session")))
  ) {
    return true;
  }
  return false;
}

const inFlightRefreshes = new Map<string, Promise<RefreshAttemptResult>>();
let inFlightRestore: Promise<StartupRestoreOutcome> | null = null;
let backgroundSyncInFlight = false;

export function resetStartupSessionCoordinatorForTests(): void {
  inFlightRefreshes.clear();
  inFlightRestore = null;
  backgroundSyncInFlight = false;
}

/**
 * Deduplicates concurrent Supabase refresh calls for the same refresh token so parallel
 * startup/foreground/401 callers never trigger single-use refresh-token reuse revocation.
 */
export async function refreshSupabaseSessionSingleFlight(
  refreshToken: string,
  executor: (token: string) => Promise<RefreshAttemptResult>,
): Promise<RefreshAttemptResult> {
  const key = refreshToken.trim();
  if (!key) {
    return { session: null, permanentlyInvalid: true, error: "Missing refresh token." };
  }
  const existing = inFlightRefreshes.get(key);
  if (existing) {
    return existing;
  }
  const promise = executor(key).finally(() => {
    if (inFlightRefreshes.get(key) === promise) {
      inFlightRefreshes.delete(key);
    }
  });
  inFlightRefreshes.set(key, promise);
  return promise;
}

function getHttpStatus(err: unknown): number | null {
  if (err && typeof err === "object" && "status" in err && typeof (err as { status?: unknown }).status === "number") {
    return (err as { status: number }).status;
  }
  return null;
}

function applyProfileSafely(
  deps: StartupSessionDeps,
  profile: MobileUserProfile,
  expectedUserId?: string,
): Promise<void> {
  const latest = deps.getState();
  if (!latest.accessToken) {
    return Promise.resolve();
  }
  if (expectedUserId && profile.id !== expectedUserId) {
    return Promise.resolve();
  }
  if (latest.user && latest.user.id !== profile.id) {
    return Promise.resolve();
  }
  return deps.setVerifiedProfile(profile);
}

function scheduleBackgroundAuthoritativeSync(
  deps: StartupSessionDeps,
  verifiedToken: string,
  verifiedUserId: string,
): void {
  if (backgroundSyncInFlight) return;
  backgroundSyncInFlight = true;
  void (async () => {
    try {
      const me = await deps.fetchMe();
      await applyProfileSafely(deps, me.profile, verifiedUserId);
      return;
    } catch {
      // Fall back to direct Supabase profiles query
    }
    try {
      const loaded = await deps.loadSupabaseProfile(verifiedToken, verifiedUserId);
      if (loaded?.profile) {
        await applyProfileSafely(deps, loaded.profile, verifiedUserId);
      }
    } catch {
      // Retain preserved verified profile cache; next focus/retry will re-sync
    } finally {
      backgroundSyncInFlight = false;
    }
  })();
}

async function runRestorePipeline(deps: StartupSessionDeps): Promise<StartupRestoreOutcome> {
  const initial = deps.getState();
  if (!initial.hydrated) {
    return { status: "hydrating" };
  }
  if (!initial.accessToken && !initial.refreshToken) {
    return { status: "unauthenticated", reason: "No stored session tokens." };
  }
  if (initial.user) {
    return { status: "ready", user: initial.user, source: "in_memory" };
  }

  logStartupEvent("verifying_session", "Resolving authenticated user profile");

  let apiMeError: unknown = null;
  if (initial.accessToken) {
    const mePromise = deps.fetchMe();
    // Attach late-resolution handler so a Render cold-start /me reply after timeout still
    // promotes authoritative profile state without triggering a second request.
    const lateSessionToken = initial.accessToken;
    mePromise
      .then((lateMe) => {
        const current = deps.getState();
        if (!current.accessToken) return;
        const currentClaim = decodeJwtClaims(current.accessToken);
        const origClaim = decodeJwtClaims(lateSessionToken);
        if (origClaim?.sub && lateMe.profile.id !== origClaim.sub) return;
        if (currentClaim?.sub && lateMe.profile.id !== currentClaim.sub) return;
        void applyProfileSafely(deps, lateMe.profile, lateMe.profile.id);
      })
      .catch(() => {});

    try {
      const meRes = await withTimeout(mePromise, deps.timeoutMs, "Session profile check");
      await deps.setVerifiedProfile(meRes.profile);
      logStartupEvent("ready", "Session restored from API /me");
      return { status: "ready", user: meRes.profile, source: "api_me" };
    } catch (err) {
      apiMeError = err;
      if (getHttpStatus(err) === 401) {
        logStartupEvent("unauthenticated", "Session rejected (401); clearing stored tokens");
        await deps.clearSession();
        return { status: "unauthenticated", reason: "Session rejected by API (401)." };
      }
      logStartupEvent("verifying_session", "Primary /me failed; verifying via Supabase Auth", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Always read latest tokens from store because /me may have refreshed them before timing out.
  const latest = deps.getState();
  if (!latest.accessToken && !latest.refreshToken) {
    return { status: "unauthenticated", reason: "Session cleared during restore." };
  }

  const claims = latest.accessToken ? decodeJwtClaims(latest.accessToken) : null;
  let verifiedUserId: string | null = null;
  let verifiedToken: string | null = null;

  const attemptRefresh = async (tokenToUse: string): Promise<StartupRestoreOutcome | SupabaseRefreshSessionResult> => {
    try {
      const refreshRes = await withTimeout(
        refreshSupabaseSessionSingleFlight(tokenToUse, deps.refreshSupabaseSession),
        deps.timeoutMs,
        "Supabase refreshSession",
      );
      if (refreshRes.session) {
        await deps.updateTokens(refreshRes.session.accessToken, refreshRes.session.refreshToken ?? tokenToUse);
        return refreshRes.session;
      }
      if (refreshRes.permanentlyInvalid) {
        await deps.clearSession();
        logStartupEvent("unauthenticated", "Refresh token invalid or revoked; clearing session");
        return { status: "unauthenticated", reason: refreshRes.error || "Session expired or revoked." };
      }
      return {
        status: "retry",
        reason: refreshRes.error || "Could not refresh your session right now. Check your connection.",
      };
    } catch (refreshErr) {
      if (isPermanentAuthRejection({ status: getHttpStatus(refreshErr), message: String(refreshErr) })) {
        await deps.clearSession();
        return { status: "unauthenticated", reason: "Session expired or revoked." };
      }
      return {
        status: "retry",
        reason:
          refreshErr instanceof Error
            ? refreshErr.message
            : "Connection paused while refreshing your session.",
      };
    }
  };

  if (!latest.accessToken || !claims || claims.isExpired) {
    if (!latest.refreshToken) {
      await deps.clearSession();
      return { status: "unauthenticated", reason: "Stored session expired without refresh token." };
    }
    const refreshedOrOutcome = await attemptRefresh(latest.refreshToken);
    if ("status" in refreshedOrOutcome) {
      return refreshedOrOutcome;
    }
    verifiedUserId = refreshedOrOutcome.userId;
    verifiedToken = refreshedOrOutcome.accessToken;
  } else {
    try {
      const authCheck = await withTimeout(
        deps.verifySupabaseUser(latest.accessToken),
        deps.timeoutMs,
        "Supabase auth.getUser",
      );
      if (authCheck.userId) {
        verifiedUserId = authCheck.userId;
        verifiedToken = latest.accessToken;
      } else if (authCheck.permanentlyInvalid) {
        if (!latest.refreshToken) {
          await deps.clearSession();
          return { status: "unauthenticated", reason: authCheck.error || "Session invalid." };
        }
        const refreshedOrOutcome = await attemptRefresh(latest.refreshToken);
        if ("status" in refreshedOrOutcome) {
          return refreshedOrOutcome;
        }
        verifiedUserId = refreshedOrOutcome.userId;
        verifiedToken = refreshedOrOutcome.accessToken;
      } else if (latest.refreshToken) {
        const refreshedOrOutcome = await attemptRefresh(latest.refreshToken);
        if ("status" in refreshedOrOutcome) {
          return refreshedOrOutcome;
        }
        verifiedUserId = refreshedOrOutcome.userId;
        verifiedToken = refreshedOrOutcome.accessToken;
      }
    } catch (verifyErr) {
      if (isPermanentAuthRejection({ status: getHttpStatus(verifyErr), message: String(verifyErr) })) {
        await deps.clearSession();
        return { status: "unauthenticated", reason: "Stored credentials rejected." };
      }
      // Transient timeout verifying non-expired token: try refresh if possible, otherwise retry offline.
      if (latest.refreshToken) {
        const refreshedOrOutcome = await attemptRefresh(latest.refreshToken);
        if ("status" in refreshedOrOutcome) {
          return refreshedOrOutcome;
        }
        verifiedUserId = refreshedOrOutcome.userId;
        verifiedToken = refreshedOrOutcome.accessToken;
      } else {
        return {
          status: "retry",
          reason:
            verifyErr instanceof Error
              ? verifyErr.message
              : "Could not verify your session offline. Check your connection.",
        };
      }
    }
  }

  if (!verifiedUserId || !verifiedToken) {
    const reason =
      apiMeError instanceof Error
        ? apiMeError.message
        : "Could not verify your session offline. Check your connection.";
    return { status: "retry", reason };
  }

  // Session is now server-verified by Supabase Auth. Query authoritative profile + onboarding state.
  try {
    const loaded = await withTimeout(
      deps.loadSupabaseProfile(verifiedToken, verifiedUserId),
      deps.timeoutMs,
      "Supabase profile fallback",
    );
    if (loaded?.profile) {
      if (loaded.profile.id !== verifiedUserId) {
        return { status: "retry", reason: "Profile identity mismatch; please retry." };
      }
      await deps.setVerifiedProfile(loaded.profile);
      logStartupEvent("ready", "Session restored via authoritative Supabase profile");
      return { status: "ready", user: loaded.profile, source: "supabase_profile" };
    }
  } catch (profileErr) {
    logStartupEvent("verifying_session", "Supabase profile query delayed/failed after auth verification", {
      error: profileErr instanceof Error ? profileErr.message : String(profileErr),
    });
  }

  // Only after Supabase Auth server verification succeeded: preserve locally persisted verified
  // onboarding state for this exact user ID instead of overwriting onboardingCompletedAt with null.
  const cached = deps.getState().cachedVerifiedProfile;
  if (cached && cached.id === verifiedUserId) {
    deps.setUser(cached);
    scheduleBackgroundAuthoritativeSync(deps, verifiedToken, verifiedUserId);
    logStartupEvent("ready", "Preserved verified onboarding profile while authoritative sync finishes");
    return { status: "ready", user: cached, source: "verified_cache" };
  }

  const reason =
    apiMeError instanceof Error
      ? apiMeError.message
      : "Could not load your profile right now. Check your connection and retry.";
  logStartupEvent("offline_retry", "Entered recoverable startup retry state", { reason });
  return { status: "retry", reason };
}

export async function restoreStartupSession(deps: StartupSessionDeps): Promise<StartupRestoreOutcome> {
  if (inFlightRestore) {
    return inFlightRestore;
  }
  inFlightRestore = runRestorePipeline(deps).finally(() => {
    inFlightRestore = null;
  });
  return inFlightRestore;
}
