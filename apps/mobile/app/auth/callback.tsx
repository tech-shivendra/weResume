import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text } from "react-native";
import { PrimaryButton } from "../../src/components/NovaButtons";
import { NovaScreen } from "../../src/components/NovaScreen";
import { completeAuthCallbackUrl } from "../../src/lib/supabase";
import { novaColors, novaFonts } from "../../src/theme/tokens";

export default function AuthCallbackScreen() {
  const router = useRouter();
  const url = Linking.useURL();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function handleIncomingUrl(incomingUrl: string | null) {
      if (!incomingUrl) return;
      const result = await completeAuthCallbackUrl(incomingUrl);
      if (!active) return;
      if (result.ok) {
        router.replace("/(tabs)");
      } else {
        setErrorMsg(result.error ?? "Authentication could not be completed.");
      }
    }

    if (url) {
      void handleIncomingUrl(url);
    } else {
      void Linking.getInitialURL().then((initial) => {
        if (active && initial) {
          void handleIncomingUrl(initial);
        }
      });
    }

    return () => {
      active = false;
    };
  }, [url, router]);

  return (
    <NovaScreen scroll={false} contentStyle={styles.center}>
        {errorMsg ? (
          <>
            <Text style={styles.title}>Sign-in incomplete</Text>
            <Text style={styles.subtitle}>{errorMsg}</Text>
            <PrimaryButton title="Back to Sign In" onPress={() => router.replace("/(auth)/sign-in")} />
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={novaColors.accent} />
            <Text style={styles.title}>Completing sign-in...</Text>
            <Text style={styles.subtitle}>Verifying your weResume session.</Text>
          </>
        )}
    </NovaScreen>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
  },
  title: {
    fontFamily: novaFonts.semiBold,
    fontSize: 20,
    color: novaColors.textPrimary,
    textAlign: "center",
  },
  subtitle: {
    fontFamily: novaFonts.regular,
    fontSize: 13,
    lineHeight: 19,
    color: novaColors.textSecondary,
    textAlign: "center",
  },
});
