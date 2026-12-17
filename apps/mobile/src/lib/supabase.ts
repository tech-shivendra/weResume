import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as Linking from "expo-linking";
import { weResumeApi } from "../services/apiClient";
import { useAuthStore, type MobileUserProfile } from "../stores/authStore";
import {
  isPermanentAuthRejection,
  refreshSupabaseSessionSingleFlight,
  type RefreshAttemptResult,
} from "./startupSession";

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? "";
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return (
    Boolean(supabaseUrl) &&
    Boolean(supabaseAnonKey) &&
    !supabaseUrl.includes("your-project.supabase.co") &&
    !supabaseAnonKey.includes("your-supabase")
  );
}

export function getMobileSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });
  }
  return cachedClient;
}

export function buildFallbackUserProfile(user: {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown>;
}): MobileUserProfile {
  const meta = user.user_metadata ?? {};
  const fullName =
    typeof meta.full_name === "string"
      ? meta.full_name
      : typeof meta.name === "string"
        ? meta.name
        : null;
  const avatarUrl = typeof meta.avatar_url === "string" ? meta.avatar_url : null;
  return {
    id: user.id,
    fullName,
    email: user.email ?? null,
    avatarUrl,
    headline: null,
    onboardingStep: 1,
    onboardingCompletedAt: null,
  };
}

export async function finalizeAuthenticatedSession(params: {
  accessToken: string;
  refreshToken?: string | null;
  fallbackUser?: MobileUserProfile | null;
}): Promise<void> {
  const store = useAuthStore.getState();
  await store.setSession(params.accessToken, null, params.refreshToken ?? null);

  let resolvedAuthUserId: string | null = params.fallbackUser?.id ?? null;
  let resolvedAuthEmail: string | null = params.fallbackUser?.email ?? null;

  const client = createAuthedSupabaseClient(params.accessToken);
  if (client) {
    try {
      const { data } = await client.auth.getUser(params.accessToken);
      const authUser = data.user;
      if (authUser) {
        resolvedAuthUserId = authUser.id;
        resolvedAuthEmail = authUser.email ?? resolvedAuthEmail;
      }
      const isLinkedInUser =
        authUser?.app_metadata?.provider === "linkedin_oidc" ||
        authUser?.identities?.some((id) => id.provider === "linkedin_oidc");
      if (authUser && isLinkedInUser) {
        const meta = (authUser.user_metadata ?? {}) as Record<string, unknown>;
        await client.from("connected_accounts").upsert(
          {
            user_id: authUser.id,
            provider: "linkedin",
            external_user_id: authUser.id,
            username_or_url: authUser.email ?? null,
            auth_mode: "oauth",
            status: "connected",
            scopes: ["openid", "profile", "email"],
            metadata: {
              name: typeof meta.full_name === "string" ? meta.full_name : typeof meta.name === "string" ? meta.name : null,
              email: authUser.email ?? null,
              avatarUrl: typeof meta.avatar_url === "string" ? meta.avatar_url : null,
              note: "LinkedIn OpenID connected automatically at sign-in.",
            },
            last_synced_at: new Date().toISOString(),
            last_error: null,
          },
          { onConflict: "user_id,provider" },
        );
      }
    } catch {
      // Non-fatal if connected_accounts sync fails silently during sign-in
    }
  }

  try {
    const me = await weResumeApi.getMe();
    await store.setSession(params.accessToken, me.profile, params.refreshToken ?? null, { verifiedProfile: true });
    return;
  } catch {
    // Fall back to direct Supabase profiles lookup before trusting new-user defaults
  }

  try {
    const loaded = await loadOnboardingViaSupabase({
      accessToken: params.accessToken,
      userId: resolvedAuthUserId,
      email: resolvedAuthEmail,
    });
    if (loaded?.profile) {
      const hasPersistedCompletion = loaded.profile.onboardingCompletedAt !== null || !params.fallbackUser;
      await store.setSession(params.accessToken, loaded.profile, params.refreshToken ?? null, {
        verifiedProfile: hasPersistedCompletion || Boolean(loaded.profile.id),
      });
      return;
    }
  } catch {
    // Fall back to minimal verified auth user object only if profile lookup failed cleanly
  }

  if (params.fallbackUser) {
    await store.setSession(params.accessToken, params.fallbackUser, params.refreshToken ?? null);
  }
}

export function parseAuthCallbackParams(rawUrl: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parsed = Linking.parse(rawUrl);

  if (parsed.queryParams) {
    for (const [k, v] of Object.entries(parsed.queryParams)) {
      if (typeof v === "string") out[k] = v;
      else if (Array.isArray(v) && typeof v[0] === "string") out[k] = v[0];
    }
  }

  const hashIndex = rawUrl.indexOf("#");
  if (hashIndex !== -1) {
    const fragment = rawUrl.slice(hashIndex + 1);
    const search = new URLSearchParams(fragment);
    search.forEach((value, key) => {
      if (!out[key]) out[key] = value;
    });
  }

  return out;
}

export function isAuthCallbackUrl(rawUrl: string): boolean {
  const params = parseAuthCallbackParams(rawUrl);
  return Boolean(
    rawUrl.includes("auth/callback") ||
      params.access_token ||
      params.token ||
      params.code ||
      params.token_hash ||
      params.error ||
      params.error_description,
  );
}

export async function completeAuthCallbackUrl(
  rawUrl: string,
): Promise<{ ok: boolean; error?: string }> {
  const params = parseAuthCallbackParams(rawUrl);

  const rawError = params.error_description || params.error;
  if (rawError) {
    return {
      ok: false,
      error: decodeURIComponent(rawError),
    };
  }

  if (params.token) {
    await finalizeAuthenticatedSession({
      accessToken: params.token,
      refreshToken: params.refresh_token ?? null,
    });
    return { ok: true };
  }

  if (params.access_token) {
    const client = getMobileSupabaseClient();
    let fallbackUser: MobileUserProfile | null = null;
    if (client) {
      const { data } = await client.auth.getUser(params.access_token);
      if (data.user) {
        fallbackUser = buildFallbackUserProfile(data.user);
      }
    }
    await finalizeAuthenticatedSession({
      accessToken: params.access_token,
      refreshToken: params.refresh_token ?? null,
      fallbackUser,
    });
    return { ok: true };
  }

  const client = getMobileSupabaseClient();
  if (params.code && client) {
    const { data, error } = await client.auth.exchangeCodeForSession(params.code);
    if (error || !data.session || !data.user) {
      return { ok: false, error: error?.message || "Could not complete authentication code." };
    }
    await finalizeAuthenticatedSession({
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      fallbackUser: buildFallbackUserProfile(data.user),
    });
    return { ok: true };
  }

  if (params.token_hash && params.type && client) {
    const { data, error } = await client.auth.verifyOtp({
      token_hash: params.token_hash,
      type: params.type as "email" | "signup" | "magiclink" | "recovery" | "invite",
    });
    if (error || !data.session || !data.user) {
      return { ok: false, error: error?.message || "Verification link expired or invalid." };
    }
    await finalizeAuthenticatedSession({
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      fallbackUser: buildFallbackUserProfile(data.user),
    });
    return { ok: true };
  }

  return { ok: false, error: "Authentication response did not include a valid session." };
}

function createAuthedSupabaseClient(accessToken: string): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

export async function resolveAuthedSupabaseContext(override?: {
  accessToken?: string | null;
  userId?: string | null;
  email?: string | null;
}): Promise<{
  client: SupabaseClient;
  userId: string;
  email: string | null;
} | null> {
  const { accessToken: storeToken, user } = useAuthStore.getState();
  const accessToken = override?.accessToken ?? storeToken;
  if (!accessToken) return null;
  const client = createAuthedSupabaseClient(accessToken);
  if (!client) return null;

  let userId = override?.userId ?? user?.id ?? null;
  let email = override?.email ?? user?.email ?? null;
  if (!userId) {
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data.user) return null;
    userId = data.user.id;
    email = data.user.email ?? null;
  }

  return { client, userId, email };
}

export async function verifySupabaseUserToken(
  accessToken: string,
): Promise<{ userId: string | null; permanentlyInvalid?: boolean; error?: string }> {
  const client = getMobileSupabaseClient();
  if (!client) {
    return { userId: null, error: "Supabase client unavailable." };
  }
  const { data, error } = await client.auth.getUser(accessToken);
  if (data.user?.id) {
    return { userId: data.user.id };
  }
  if (error) {
    return {
      userId: null,
      permanentlyInvalid: isPermanentAuthRejection({
        status: (error as { status?: number }).status ?? null,
        message: error.message,
      }),
      error: error.message,
    };
  }
  return { userId: null, permanentlyInvalid: true, error: "User session missing." };
}

export async function refreshSupabaseSessionSafely(refreshToken: string): Promise<RefreshAttemptResult> {
  return refreshSupabaseSessionSingleFlight(refreshToken, async (token) => {
    const client = getMobileSupabaseClient();
    if (!client) {
      return { session: null, permanentlyInvalid: false, error: "Supabase client unavailable." };
    }
    const { data, error } = await client.auth.refreshSession({ refresh_token: token });
    if (data.session?.access_token && data.user?.id) {
      return {
        session: {
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token ?? token,
          userId: data.user.id,
        },
        permanentlyInvalid: false,
      };
    }
    const msg = error?.message || "Could not refresh Supabase session.";
    return {
      session: null,
      permanentlyInvalid: isPermanentAuthRejection({
        status: (error as { status?: number } | null)?.status ?? null,
        message: msg,
      }),
      error: msg,
    };
  });
}

export function mapSupabaseProfileRow(row: Record<string, any>, fallbackEmail?: string | null): MobileUserProfile {
  return {
    id: String(row.id),
    fullName: (row.full_name as string | null | undefined) ?? null,
    email: (row.email as string | null | undefined) ?? fallbackEmail ?? null,
    avatarUrl: (row.avatar_url as string | null | undefined) ?? null,
    headline: (row.headline as string | null | undefined) ?? null,
    onboardingStep: typeof row.onboarding_step === "number" ? row.onboarding_step : 1,
    onboardingCompletedAt: (row.onboarding_completed_at as string | null | undefined) ?? null,
  };
}

export async function loadOnboardingViaSupabase(override?: {
  accessToken?: string | null;
  userId?: string | null;
  email?: string | null;
}): Promise<{
  profile: MobileUserProfile;
  preferences: Record<string, unknown>;
} | null> {
  const ctx = await resolveAuthedSupabaseContext(override);
  if (!ctx) return null;

  const [{ data: profileRow, error: profileError }, { data: prefsRow }] = await Promise.all([
    ctx.client.from("profiles").select("*").eq("id", ctx.userId).maybeSingle(),
    ctx.client.from("user_preferences").select("*").eq("user_id", ctx.userId).maybeSingle(),
  ]);

  if (profileError) {
    throw new Error(profileError.message || "Could not load user profile from Supabase.");
  }

  const state = useAuthStore.getState();
  const preservedCached =
    state.cachedVerifiedProfile && state.cachedVerifiedProfile.id === ctx.userId
      ? state.cachedVerifiedProfile
      : null;
  const inMemory = state.user && state.user.id === ctx.userId ? state.user : null;

  const newUserFallback: MobileUserProfile =
    inMemory ??
    preservedCached ?? {
      id: ctx.userId,
      fullName: null,
      email: ctx.email,
      avatarUrl: null,
      headline: null,
      onboardingStep: 1,
      onboardingCompletedAt: null,
    };

  return {
    profile: profileRow ? mapSupabaseProfileRow(profileRow, ctx.email) : newUserFallback,
    preferences: prefsRow
      ? {
          targetRole: prefsRow.target_role,
          customRole: prefsRow.custom_role,
          experienceLevel: prefsRow.experience_level,
          customExperience: prefsRow.custom_experience,
          country: prefsRow.country,
          preferredCity: prefsRow.preferred_city,
          workMode: prefsRow.work_mode,
          employmentType: prefsRow.employment_type,
        }
      : {},
  };
}

export async function saveOnboardingViaSupabase(input: {
  fullName?: string;
  headline?: string;
  onboardingStep?: number;
  onboardingCompleted?: boolean;
  preferences?: {
    targetRole: string;
    customRole: string | null;
    experienceLevel: string;
    customExperience: string | null;
    country: string;
    preferredCity: string | null;
    workMode: string;
    employmentType: string | null;
  };
}): Promise<MobileUserProfile> {
  const ctx = await resolveAuthedSupabaseContext();
  if (!ctx) {
    throw new Error("Missing active Supabase session.");
  }

  const profilePatch: Record<string, unknown> = {
    id: ctx.userId,
    email: ctx.email,
    ...(input.fullName !== undefined ? { full_name: input.fullName } : {}),
    ...(input.headline !== undefined ? { headline: input.headline } : {}),
    ...(input.onboardingStep !== undefined ? { onboarding_step: input.onboardingStep } : {}),
    ...(input.onboardingCompleted ? { onboarding_completed_at: new Date().toISOString() } : {}),
  };

  const { data: savedProfile, error: profileErr } = await ctx.client
    .from("profiles")
    .upsert(profilePatch, { onConflict: "id" })
    .select("*")
    .single();
  if (profileErr || !savedProfile) {
    throw new Error(profileErr?.message || "Could not save profile to Supabase.");
  }

  if (input.preferences) {
    const { error: prefErr } = await ctx.client.from("user_preferences").upsert(
      {
        user_id: ctx.userId,
        target_role: input.preferences.targetRole,
        custom_role: input.preferences.customRole,
        experience_level: input.preferences.experienceLevel,
        custom_experience: input.preferences.customExperience,
        country: input.preferences.country,
        preferred_city: input.preferences.preferredCity,
        work_mode: input.preferences.workMode,
        employment_type: input.preferences.employmentType,
      },
      { onConflict: "user_id" },
    );
    if (prefErr) {
      throw new Error(prefErr.message);
    }
  }

  await ctx.client.from("career_profiles").upsert({ user_id: ctx.userId }, { onConflict: "user_id" });

  const mapped = mapSupabaseProfileRow(savedProfile, ctx.email);
  await useAuthStore.getState().setVerifiedProfile?.(mapped);
  return mapped;
}
