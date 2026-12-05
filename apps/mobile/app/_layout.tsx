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
  buildProfileFromJwtClaims,
  logStartupEvent,
  resolveTargetRouteForSession,
  withTimeout,
} from "../src/lib/startupLogger";
import {
  buildFallbackUserProfile,
  completeAuthCallbackUrl,
  getMobileSupabaseClient,
  isAuthCallbackUrl,
  loadOnboardingViaSupabase,
} from "../src/lib/supabase";
import { ApiError, novaApi } from "../src/services/apiClient";
import { useAuthStore } from "../src/stores/authStore";
import { novaColors, novaFonts, novaRadii } from "../src/theme/tokens";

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
  const { accessToken, refreshToken, user, hydrated, hydrate, setSession, setUser, clearSession } =
    useAuthStore();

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
      if (nextState === "active" && hydrated && accessToken) {
        logStartupEvent("lifecycle", "App resumed to foreground; validating session silently");
        const client = getMobileSupabaseClient();
        if (client && refreshToken) {
          void client.auth
            .refreshSession({ refresh_token: refreshToken })
            .then(({ data }) => {
              if (data.session?.access_token && data.session.user) {
                void setSession(
                  data.session.access_token,
                  useAuthStore.getState().user ?? buildFallbackUserProfile(data.session.user),
                  data.session.refresh_token ?? refreshToken,
                );
              }
            })
            .catch(() => {});
        }
      }
    });
    return () => sub.remove();
  }, [hydrated, accessToken, refreshToken, setSession]);

  const restoreActiveSession = useCallback(async () => {
    if (!hydrated || !accessToken || user) return;

    setVerifying(true);
    setRecoveryError(null);
    logStartupEvent("verifying_session", "Resolving authenticated user profile");

    try {
      const meRes = await withTimeout(novaApi.getMe(), SESSION_VERIFY_TIMEOUT_MS, "Session profile check");
      setUser(meRes.profile);
      logStartupEvent("ready", "Session restored from API /me");
      return;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logStartupEvent("unauthenticated", "Session rejected (401); clearing stored tokens");
        await clearSession();
        return;
      }

      logStartupEvent("verifying_session", "Primary /me failed; attempting Supabase fallback", {
        error: err instanceof Error ? err.message : String(err),
      });

      // Fallback 1: Direct Supabase onboarding/profile lookup
      try {
        const loaded = await withTimeout(
          loadOnboardingViaSupabase(),
          SESSION_VERIFY_TIMEOUT_MS,
          "Supabase profile fallback",
        );
        if (loaded?.profile) {
          setUser(loaded.profile);
          logStartupEvent("ready", "Session restored via Supabase cloud fallback");
          return;
        }
      } catch {
        // Continue to next fallback
      }

      // Fallback 2: Supabase Auth user endpoint or refresh token exchange
      const client = getMobileSupabaseClient();
      if (client) {
        try {
          const authRes = await withTimeout(
            client.auth.getUser(accessToken),
            3000,
            "Supabase auth.getUser",
          );
          if (authRes.data.user) {
            setUser(buildFallbackUserProfile(authRes.data.user));
            logStartupEvent("ready", "Session restored from Supabase auth user claims");
            return;
          }
          if (refreshToken) {
            const refreshed = await withTimeout(
              client.auth.refreshSession({ refresh_token: refreshToken }),
              3500,
              "Supabase refreshSession",
            );
            if (refreshed.data.session?.access_token && refreshed.data.user) {
              await setSession(
                refreshed.data.session.access_token,
                buildFallbackUserProfile(refreshed.data.user),
                refreshed.data.session.refresh_token ?? refreshToken,
              );
              logStartupEvent("ready", "Session refreshed from stored refresh token");
              return;
            }
          }
        } catch {
          // Continue to local JWT claim fallback
        }
      }

      // Fallback 3: Local non-expired JWT claim decode so an offline boot never deadlocks.
      const jwtProfile = buildProfileFromJwtClaims(accessToken);
      if (jwtProfile) {
        setUser(jwtProfile);
        logStartupEvent("ready", "Session restored from non-expired local JWT claims");
        return;
      }

      const reason =
        err instanceof Error ? err.message : "Could not verify your session offline. Check your connection.";
      setRecoveryError(reason);
      logStartupEvent("offline_retry", "Entered recoverable startup retry state", { reason });
    } finally {
      setVerifying(false);
    }
  }, [hydrated, accessToken, refreshToken, user, setUser, setSession, clearSession]);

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
          <Text style={styles.recoveryBrand}>weResume</Text>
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
        <Text style={styles.recoveryBrand}>weResume</Text>
        <ActivityIndicator color={novaColors.accent} size="large" style={{ marginTop: 18 }} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <View style={styles.root}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: novaColors.background } }}>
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
    backgroundColor: novaColors.background,
  },
  loader: {
    flex: 1,
    backgroundColor: novaColors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  recoveryOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: novaColors.background,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    zIndex: 50,
  },
  recoveryCard: {
    width: "100%",
    maxWidth: 380,
    backgroundColor: novaColors.surface,
    borderRadius: novaRadii.card,
    borderWidth: 1,
    borderColor: novaColors.border,
    padding: 24,
    gap: 12,
    alignItems: "center",
  },
  recoveryBrand: {
    fontFamily: novaFonts.bold,
    fontSize: 22,
    color: novaColors.textPrimary,
  },
  recoveryTitle: {
    fontFamily: novaFonts.semiBold,
    fontSize: 18,
    color: novaColors.textPrimary,
    textAlign: "center",
  },
  recoveryBody: {
    fontFamily: novaFonts.regular,
    fontSize: 13,
    color: novaColors.textMuted,
    textAlign: "center",
    lineHeight: 19,
  },
  retryButton: {
    width: "100%",
    backgroundColor: novaColors.accent,
    borderRadius: novaRadii.buttonPrimary,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 4,
  },
  retryButtonText: {
    fontFamily: novaFonts.semiBold,
    fontSize: 15,
    color: novaColors.white,
  },
  signOutButton: {
    paddingVertical: 10,
  },
  signOutButtonText: {
    fontFamily: novaFonts.medium,
    fontSize: 13,
    color: novaColors.textMuted,
  },
});
