import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as Linking from "expo-linking";
import { novaApi } from "../services/apiClient";
import { useAuthStore, type MobileUserProfile } from "../stores/authStore";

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
  const { setSession } = useAuthStore.getState();
  await setSession(params.accessToken, params.fallbackUser ?? null, params.refreshToken ?? null);

  try {
    const me = await novaApi.getMe();
    await setSession(params.accessToken, me.profile, params.refreshToken ?? null);
  } catch {
    // Preserve Supabase session if the optional local/remote Express API isn't reachable yet.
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
