import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
  useFonts,
} from "@expo-google-fonts/poppins";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import {
  logStartupEvent,
  resolveTargetRouteForSession,
  withTimeout,
} from "../src/lib/startupLogger";
import { restoreStartupSession } from "../src/lib/startupSession";
import {
  completeAuthCallbackUrl,
  isAuthCallbackUrl,
  loadOnboardingViaSupabase,
  refreshSupabaseSessionSafely,
  verifySupabaseUserToken,
} from "../src/lib/supabase";
import { weResumeApi } from "../src/services/apiClient";
import { useAuthStore } from "../src/stores/authStore";
import { weResumeColors, weResumeFonts, weResumeRadii } from "../src/theme/tokens";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15000,
    },
  },
});

const STARTUP_FONT_TIMEOUT_MS = 2500;
const SESSION_VERIFY_TIMEOUT_MS = 4000;

function AuthRouterGate() {
  const router = useRouter();
  const segments = useSegments();
  const { accessToken, user, hydrated, hydrate, setSession, clearSession } = useAuthStore();

  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [retryCounter, setRetryCounter] = useState(0);
  const handledUrlRef = useRef<string | null>(null);

  useEffect(() => {
    logStartupEvent("booting", "Starting AuthStore hydration");
    void withTimeout(hydrate(), SESSION_VERIFY_TIMEOUT_MS, "SecureStore hydration").catch((err) => {
      logStartupEvent("hydrating", "Hydration timeout fallback triggered", {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, [hydrate]);

  useEffect(() => {
    const processUrl = (url: string | null) => {
      if (!url || !isAuthCallbackUrl(url) || handledUrlRef.current === url) return;
      handledUrlRef.current = url;
      logStartupEvent("auth_callback", "Handling incoming OAuth callback deep link");
      void completeAuthCallbackUrl(url).catch((err) => {
        logStartupEvent("auth_callback", "Deep link callback processing failed", {
          error: err instanceof Error ? err.message : String(err),
        });
      });
    };

    const sub = Linking.addEventListener("url", ({ url }) => processUrl(url));
    void Linking.getInitialURL().then(processUrl);
    return () => sub.remove();
  }, []);

  // Re-validate or refresh stale tokens whenever Android brings the app back to foreground.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      const store = useAuthStore.getState();
      if (nextState === "active" && store.hydrated && store.accessToken && store.refreshToken) {
        logStartupEvent("lifecycle", "App resumed to foreground; validating session silently");
        void refreshSupabaseSessionSafely(store.refreshToken)
          .then((res) => {
            const latest = useAuthStore.getState();
            if (!latest.accessToken) return;
            if (res.session) {
              const preservedUser =
                latest.user && latest.user.id === res.session.userId
                  ? latest.user
                  : latest.cachedVerifiedProfile && latest.cachedVerifiedProfile.id === res.session.userId
                    ? latest.cachedVerifiedProfile
                    : null;
              return setSession(res.session.accessToken, preservedUser, res.session.refreshToken ?? latest.refreshToken);
            }
            if (res.permanentlyInvalid) {
              return clearSession();
            }
            return undefined;
          })
          .catch(() => {});
      }
    });
    return () => sub.remove();
  }, [clearSession, setSession]);

  const restoreActiveSession = useCallback(async () => {
    if (!hydrated || !accessToken || user) return;

    setVerifying(true);
    setRecoveryError(null);

    try {
      const outcome = await restoreStartupSession({
        timeoutMs: SESSION_VERIFY_TIMEOUT_MS,
        getState: () => {
          const s = useAuthStore.getState();
          return {
            hydrated: s.hydrated,
            accessToken: s.accessToken,
            refreshToken: s.refreshToken,
            user: s.user,
            cachedVerifiedProfile: s.cachedVerifiedProfile,
          };
        },
        setUser: (profile) => useAuthStore.getState().setUser(profile),
        setVerifiedProfile: (profile) => useAuthStore.getState().setVerifiedProfile(profile),
        updateTokens: async (token, nextRefresh) => {
          const s = useAuthStore.getState();
          await s.setSession(token, s.user, nextRefresh !== undefined ? nextRefresh : s.refreshToken);
        },
        clearSession: () => useAuthStore.getState().clearSession(),
        fetchMe: () => weResumeApi.getMe(),
        verifySupabaseUser: (token) => verifySupabaseUserToken(token),
        refreshSupabaseSession: (token) => refreshSupabaseSessionSafely(token),
        loadSupabaseProfile: (token, userId) =>
          loadOnboardingViaSupabase({ accessToken: token, userId }),
      });

      if (outcome.status === "retry") {
        setRecoveryError(outcome.reason);
      } else {
        setRecoveryError(null);
      }
    } finally {
      setVerifying(false);
    }
  }, [hydrated, accessToken, user]);

  useEffect(() => {
    void restoreActiveSession();
  }, [restoreActiveSession, retryCounter]);

  useEffect(() => {
    const nextRoute = resolveTargetRouteForSession({
      hydrated,
      accessToken,
      user,
      currentSegment: segments[0],
    });
    if (nextRoute) {
      logStartupEvent("lifecycle", `Navigating to ${nextRoute}`, {
        fromSegment: segments[0] ?? "(root)",
      });
      router.replace(nextRoute as never);
    }
  }, [hydrated, accessToken, user, segments, router]);

  if (hydrated && accessToken && !user && recoveryError) {
    return (
      <View style={styles.recoveryOverlay}>
        <View style={styles.recoveryCard}>
          <Text style={styles.recoveryBrand}>WeResume</Text>
          <Text style={styles.recoveryTitle}>Connection paused startup</Text>
          <Text style={styles.recoveryBody}>{recoveryError}</Text>
          <Pressable
            style={styles.retryButton}
            onPress={() => {
              setRecoveryError(null);
              setRetryCounter((c) => c + 1);
            }}
          >
            <Text style={styles.retryButtonText}>{verifying ? "Checking..." : "Retry"}</Text>
          </Pressable>
          <Pressable
            style={styles.signOutButton}
            onPress={() => {
              setRecoveryError(null);
              void clearSession();
            }}
          >
            <Text style={styles.signOutButtonText}>Sign out and start fresh</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return null;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });
  const [fontWaitExpired, setFontWaitExpired] = useState(false);

  useEffect(() => {
    if (fontsLoaded || fontError) return;
    const timer = setTimeout(() => {
      logStartupEvent("booting", "Font load exceeded startup budget; proceeding with system fallback");
      setFontWaitExpired(true);
    }, STARTUP_FONT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError && !fontWaitExpired) {
    return (
      <View style={styles.loader}>
        <Text style={styles.recoveryBrand}>WeResume</Text>
        <ActivityIndicator color={weResumeColors.accent} size="large" style={{ marginTop: 18 }} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <View style={styles.root}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: weResumeColors.background } }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="(auth)" />
            <Stack.Screen name="auth/callback" />
            <Stack.Screen name="(onboarding)" />
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="integrations" />
            <Stack.Screen name="insights" />
            <Stack.Screen name="ats" />
            <Stack.Screen name="resume-preview" />
            <Stack.Screen name="profile-details" />
          </Stack>
          <AuthRouterGate />
        </View>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: weResumeColors.background,
  },
  loader: {
    flex: 1,
    backgroundColor: weResumeColors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  recoveryOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: weResumeColors.background,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    zIndex: 50,
  },
  recoveryCard: {
    width: "100%",
    maxWidth: 380,
    backgroundColor: weResumeColors.surface,
    borderRadius: weResumeRadii.card,
    borderWidth: 1,
    borderColor: weResumeColors.border,
    padding: 24,
    gap: 12,
    alignItems: "center",
  },
  recoveryBrand: {
    fontFamily: weResumeFonts.bold,
    fontSize: 22,
    color: weResumeColors.textPrimary,
  },
  recoveryTitle: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 18,
    color: weResumeColors.textPrimary,
    textAlign: "center",
  },
  recoveryBody: {
    fontFamily: weResumeFonts.regular,
    fontSize: 13,
    color: weResumeColors.textMuted,
    textAlign: "center",
    lineHeight: 19,
  },
  retryButton: {
    width: "100%",
    backgroundColor: weResumeColors.accent,
    borderRadius: weResumeRadii.buttonPrimary,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 4,
  },
  retryButtonText: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 15,
    color: weResumeColors.white,
  },
  signOutButton: {
    paddingVertical: 10,
  },
  signOutButtonText: {
    fontFamily: weResumeFonts.medium,
    fontSize: 13,
    color: weResumeColors.textMuted,
  },
});
