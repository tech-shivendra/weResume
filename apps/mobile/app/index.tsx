import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { novaColors, novaFonts } from "../src/theme/tokens";

/**
 * Explicit Expo Router root entry (`/`).
 * AuthRouterGate in _layout.tsx evaluates session/onboarding state and transitions
 * away from this screen cleanly without leaving an unmatched route.
 */
export default function RootIndexScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.wordmark}>weResume</Text>
      <ActivityIndicator color={novaColors.accent} size="large" style={styles.spinner} />
      <Text style={styles.caption}>Restoring your workspace...</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: novaColors.background,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  wordmark: {
    fontFamily: novaFonts.bold,
    fontSize: 28,
    color: novaColors.textPrimary,
    letterSpacing: -0.5,
  },
  spinner: {
    marginTop: 24,
  },
  caption: {
    marginTop: 12,
    fontFamily: novaFonts.regular,
    fontSize: 13,
    color: novaColors.textMuted,
  },
});
