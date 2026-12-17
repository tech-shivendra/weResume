import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { weResumeColors, weResumeFonts } from "../src/theme/tokens";

/**
 * Explicit Expo Router root entry (`/`).
 * AuthRouterGate in _layout.tsx evaluates session/onboarding state and transitions
 * away from this screen cleanly without leaving an unmatched route.
 */
export default function RootIndexScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.wordmark}>WeResume</Text>
      <ActivityIndicator color={weResumeColors.accent} size="large" style={styles.spinner} />
      <Text style={styles.caption}>Restoring your workspace...</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: weResumeColors.background,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  wordmark: {
    fontFamily: weResumeFonts.bold,
    fontSize: 28,
    color: weResumeColors.textPrimary,
    letterSpacing: -0.5,
  },
  spinner: {
    marginTop: 24,
  },
  caption: {
    marginTop: 12,
    fontFamily: weResumeFonts.regular,
    fontSize: 13,
    color: weResumeColors.textMuted,
  },
});
