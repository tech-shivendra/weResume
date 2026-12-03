import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { create } from "zustand";

const TOKEN_KEY = "nova_access_token";

async function saveTokenSecurely(token: string | null) {
  if (Platform.OS === "web") {
    if (token) {
      globalThis.localStorage?.setItem(TOKEN_KEY, token);
    } else {
      globalThis.localStorage?.removeItem(TOKEN_KEY);
    }
    return;
  }
  if (token) {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  } else {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  }
}

async function loadTokenSecurely(): Promise<string | null> {
  if (Platform.OS === "web") {
    return globalThis.localStorage?.getItem(TOKEN_KEY) ?? null;
  }
  return SecureStore.getItemAsync(TOKEN_KEY);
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
  user: MobileUserProfile | null;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setSession: (token: string, user: MobileUserProfile | null) => Promise<void>;
  setUser: (user: MobileUserProfile | null) => void;
  clearSession: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  hydrated: false,
  hydrate: async () => {
    try {
      const token = await loadTokenSecurely();
      set({ accessToken: token, hydrated: true });
    } catch {
      set({ accessToken: null, hydrated: true });
    }
  },
  setSession: async (token, user) => {
    await saveTokenSecurely(token);
    set({ accessToken: token, user, hydrated: true });
  },
  setUser: (user) => set({ user }),
  clearSession: async () => {
    await saveTokenSecurely(null);
    set({ accessToken: null, user: null, hydrated: true });
  },
}));
