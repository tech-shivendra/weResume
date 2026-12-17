import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { create } from "zustand";

const TOKEN_KEY = "nova_access_token";
const REFRESH_KEY = "nova_refresh_token";
const API_URL_KEY = "weresume_api_base_url";
const CACHED_PROFILE_KEY = "weresume_verified_profile";

function parseCachedProfile(raw: string | null): MobileUserProfile | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<MobileUserProfile> | null;
    if (!parsed || typeof parsed.id !== "string" || !parsed.id.trim()) {
      return null;
    }
    const onboardingCompletedAt =
      typeof parsed.onboardingCompletedAt === "string"
        ? parsed.onboardingCompletedAt
        : parsed.onboardingCompletedAt === null
          ? null
          : null;
    return {
      id: parsed.id,
      fullName: typeof parsed.fullName === "string" ? parsed.fullName : null,
      email: typeof parsed.email === "string" ? parsed.email : null,
      avatarUrl: typeof parsed.avatarUrl === "string" ? parsed.avatarUrl : null,
      headline: typeof parsed.headline === "string" ? parsed.headline : null,
      onboardingStep: typeof parsed.onboardingStep === "number" ? parsed.onboardingStep : 1,
      onboardingCompletedAt,
    };
  } catch {
    return null;
  }
}

async function saveItem(key: string, value: string | null) {
  if (Platform.OS === "web") {
    if (value) globalThis.localStorage?.setItem(key, value);
    else globalThis.localStorage?.removeItem(key);
    return;
  }
  if (value) await SecureStore.setItemAsync(key, value);
  else await SecureStore.deleteItemAsync(key);
}

async function loadItem(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    return globalThis.localStorage?.getItem(key) ?? null;
  }
  return SecureStore.getItemAsync(key);
}

export interface MobileUserProfile {
  id: string;
  fullName: string | null;
  email: string | null;
  avatarUrl: string | null;
  headline: string | null;
  onboardingStep: number;
  onboardingCompletedAt: string | null;
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: MobileUserProfile | null;
  cachedVerifiedProfile: MobileUserProfile | null;
  apiBaseUrlOverride: string | null;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setSession: (
    token: string,
    user: MobileUserProfile | null,
    refreshToken?: string | null,
    options?: { verifiedProfile?: boolean },
  ) => Promise<void>;
  setUser: (user: MobileUserProfile | null) => void;
  setVerifiedProfile: (user: MobileUserProfile) => Promise<void>;
  setApiBaseUrlOverride: (url: string | null) => Promise<void>;
  clearSession: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  refreshToken: null,
  user: null,
  cachedVerifiedProfile: null,
  apiBaseUrlOverride: null,
  hydrated: false,
  hydrate: async () => {
    try {
      const [token, refresh, apiUrl, cachedProfileRaw] = await Promise.all([
        loadItem(TOKEN_KEY),
        loadItem(REFRESH_KEY),
        loadItem(API_URL_KEY),
        loadItem(CACHED_PROFILE_KEY),
      ]);
      const cachedVerifiedProfile = token ? parseCachedProfile(cachedProfileRaw) : null;
      set({
        accessToken: token,
        refreshToken: refresh,
        cachedVerifiedProfile,
        apiBaseUrlOverride: apiUrl || null,
        hydrated: true,
      });
    } catch {
      set({
        accessToken: null,
        refreshToken: null,
        cachedVerifiedProfile: null,
        apiBaseUrlOverride: null,
        hydrated: true,
      });
    }
  },
  setSession: async (token, user, refreshToken = null, options) => {
    await saveItem(TOKEN_KEY, token);
    if (refreshToken !== undefined) {
      await saveItem(REFRESH_KEY, refreshToken);
    }
    const shouldPersistVerified = Boolean(options?.verifiedProfile && user?.id);
    if (shouldPersistVerified && user) {
      await saveItem(CACHED_PROFILE_KEY, JSON.stringify(user));
    }
    set((prev) => ({
      accessToken: token,
      refreshToken: refreshToken !== undefined ? refreshToken : prev.refreshToken,
      user,
      cachedVerifiedProfile: shouldPersistVerified ? user : prev.cachedVerifiedProfile,
      hydrated: true,
    }));
  },
  setUser: (user) => set({ user }),
  setVerifiedProfile: async (profile) => {
    if (profile?.id) {
      await saveItem(CACHED_PROFILE_KEY, JSON.stringify(profile));
    }
    set({
      user: profile,
      cachedVerifiedProfile: profile,
    });
  },
  setApiBaseUrlOverride: async (url) => {
    const clean = url?.trim() || null;
    await saveItem(API_URL_KEY, clean);
    set({ apiBaseUrlOverride: clean });
  },
  clearSession: async () => {
    await Promise.all([saveItem(TOKEN_KEY, null), saveItem(REFRESH_KEY, null), saveItem(CACHED_PROFILE_KEY, null)]);
    set({ accessToken: null, refreshToken: null, user: null, cachedVerifiedProfile: null, hydrated: true });
  },
}));
