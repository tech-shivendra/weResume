import React from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { weResumeColors, weResumeFonts, weResumeRadii, weResumeSpacing } from "../theme/tokens";

export function WeResumeCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function WeResumeEyebrow({ children }: { children: string }) {
  return <Text style={styles.eyebrow}>{children}</Text>;
}

export function WeResumeHeadline({ children }: { children: string }) {
  return <Text style={styles.headline}>{children}</Text>;
}

export function WeResumeSubtitle({ children }: { children: string }) {
  return <Text style={styles.subtitle}>{children}</Text>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: weResumeColors.surface,
    borderColor: weResumeColors.border,
    borderWidth: 1,
    borderRadius: weResumeRadii.card,
    padding: weResumeSpacing.cardPadding,
    gap: weResumeSpacing.elementGap,
  },
  eyebrow: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 10,
    letterSpacing: 0.6,
    color: weResumeColors.textSecondary,
    textTransform: "uppercase",
  },
  headline: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 25,
    lineHeight: 31,
    color: weResumeColors.textPrimary,
  },
  subtitle: {
    fontFamily: weResumeFonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: weResumeColors.textSecondary,
  },
});
