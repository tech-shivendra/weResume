import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
  useFonts,
} from "@expo-google-fonts/poppins";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { novaApi } from "../src/services/apiClient";
import { useAuthStore } from "../src/stores/authStore";
import { novaColors } from "../src/theme/tokens";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15000,
    },
  },
});

function AuthRouterGate() {
  const router = useRouter();
  const segments = useSegments();
  const { accessToken, user, hydrated, hydrate, setUser, clearSession } = useAuthStore();

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated || !accessToken || user) return;
    let active = true;
    novaApi
      .getMe()
      .then((res) => {
        if (active) setUser(res.profile);
      })
      .catch(() => {
        if (active) void clearSession();
      });
    return () => {
      active = false;
    };
  }, [hydrated, accessToken, user, setUser, clearSession]);

  useEffect(() => {
    if (!hydrated) return;
    const inAuthGroup = segments[0] === "(auth)";
    const inOnboardingGroup = segments[0] === "(onboarding)";

    if (!accessToken) {
      if (!inAuthGroup) {
        router.replace("/(auth)/welcome");
      }
      return;
    }

    if (user && !user.onboardingCompletedAt) {
      if (!inOnboardingGroup) {
        router.replace("/(onboarding)/target-role");
      }
      return;
    }

    if (user && user.onboardingCompletedAt && (inAuthGroup || inOnboardingGroup)) {
      router.replace("/(tabs)");
    }
  }, [hydrated, accessToken, user, segments, router]);

  return null;
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });

  if (!fontsLoaded) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator color={novaColors.accent} size="large" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <AuthRouterGate />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: novaColors.background } }}>
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(onboarding)" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="integrations" />
          <Stack.Screen name="insights" />
          <Stack.Screen name="ats" />
          <Stack.Screen name="resume-preview" />
          <Stack.Screen name="profile-details" />
        </Stack>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    backgroundColor: novaColors.background,
    alignItems: "center",
    justifyContent: "center",
  },
});
