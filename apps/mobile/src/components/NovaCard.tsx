import React from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { novaColors, novaFonts, novaRadii, novaSpacing } from "../theme/tokens";

export function NovaCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function NovaEyebrow({ children }: { children: string }) {
  return <Text style={styles.eyebrow}>{children}</Text>;
}

export function NovaHeadline({ children }: { children: string }) {
  return <Text style={styles.headline}>{children}</Text>;
}

export function NovaSubtitle({ children }: { children: string }) {
  return <Text style={styles.subtitle}>{children}</Text>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: novaColors.surface,
    borderColor: novaColors.border,
    borderWidth: 1,
    borderRadius: novaRadii.card,
    padding: novaSpacing.cardPadding,
    gap: novaSpacing.elementGap,
  },
  eyebrow: {
    fontFamily: novaFonts.semiBold,
    fontSize: 10,
    letterSpacing: 0.6,
    color: novaColors.textSecondary,
    textTransform: "uppercase",
  },
  headline: {
    fontFamily: novaFonts.semiBold,
    fontSize: 25,
    lineHeight: 31,
    color: novaColors.textPrimary,
  },
  subtitle: {
    fontFamily: novaFonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: novaColors.textSecondary,
  },
});
