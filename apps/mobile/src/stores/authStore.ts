import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { create } from "zustand";

const TOKEN_KEY = "nova_access_token";
const REFRESH_KEY = "nova_refresh_token";
const API_URL_KEY = "weresume_api_base_url";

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
  apiBaseUrlOverride: string | null;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setSession: (token: string, user: MobileUserProfile | null, refreshToken?: string | null) => Promise<void>;
  setUser: (user: MobileUserProfile | null) => void;
  setApiBaseUrlOverride: (url: string | null) => Promise<void>;
  clearSession: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  refreshToken: null,
  user: null,
  apiBaseUrlOverride: null,
  hydrated: false,
  hydrate: async () => {
    try {
      const [token, refresh, apiUrl] = await Promise.all([
        loadItem(TOKEN_KEY),
        loadItem(REFRESH_KEY),
        loadItem(API_URL_KEY),
      ]);
      set({
        accessToken: token,
        refreshToken: refresh,
        apiBaseUrlOverride: apiUrl || null,
        hydrated: true,
      });
    } catch {
      set({ accessToken: null, refreshToken: null, apiBaseUrlOverride: null, hydrated: true });
    }
  },
  setSession: async (token, user, refreshToken = null) => {
    await saveItem(TOKEN_KEY, token);
    if (refreshToken !== undefined) {
      await saveItem(REFRESH_KEY, refreshToken);
    }
    set((prev) => ({
      accessToken: token,
      refreshToken: refreshToken !== undefined ? refreshToken : prev.refreshToken,
      user,
      hydrated: true,
    }));
  },
  setUser: (user) => set({ user }),
  setApiBaseUrlOverride: async (url) => {
    const clean = url?.trim() || null;
    await saveItem(API_URL_KEY, clean);
    set({ apiBaseUrlOverride: clean });
  },
  clearSession: async () => {
    await Promise.all([saveItem(TOKEN_KEY, null), saveItem(REFRESH_KEY, null)]);
    set({ accessToken: null, refreshToken: null, user: null, hydrated: true });
  },
}));
