import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { weResumeColors, weResumeFonts, weResumeRadii, platformBrandColors } from "../theme/tokens";

export function PrimaryButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  style,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primaryBtn,
        (disabled || loading) && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={weResumeColors.white} size="small" />
      ) : (
        <Text style={styles.primaryLabel}>{title}</Text>
      )}
    </Pressable>
  );
}

export function SecondaryButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  style,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.secondaryBtn,
        (disabled || loading) && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={weResumeColors.textPrimary} size="small" />
      ) : (
        <Text style={styles.secondaryLabel}>{title}</Text>
      )}
    </Pressable>
  );
}

export function FilterPill({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.pill, active ? styles.pillActive : styles.pillInactive]}
    >
      <Text style={[styles.pillText, active ? styles.pillTextActive : styles.pillTextInactive]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function PlatformMark({ provider, size = 36 }: { provider: string; size?: number }) {
  const brand = platformBrandColors[provider] ?? {
    bg: weResumeColors.surfaceRaised,
    fg: weResumeColors.textPrimary,
    code: provider.slice(0, 2).toUpperCase(),
  };

  return (
    <View
      style={[
        styles.platformMark,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.3),
          backgroundColor: brand.bg,
        },
      ]}
    >
      <Text
        style={[
          styles.platformMarkText,
          { color: brand.fg, fontSize: brand.code.length > 2 ? 10 : 12 },
        ]}
      >
        {brand.code}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  primaryBtn: {
    backgroundColor: weResumeColors.accent,
    height: 50,
    borderRadius: weResumeRadii.buttonPrimary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  primaryLabel: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 14,
    color: weResumeColors.white,
  },
  secondaryBtn: {
    backgroundColor: weResumeColors.surfaceRaised,
    height: 40,
    borderRadius: weResumeRadii.buttonSecondary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    alignSelf: "flex-start",
  },
  secondaryLabel: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 12,
    color: weResumeColors.textPrimary,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: weResumeRadii.pill,
  },
  pillActive: {
    backgroundColor: weResumeColors.accent,
  },
  pillInactive: {
    backgroundColor: weResumeColors.surfaceRaised,
  },
  pillText: {
    fontFamily: weResumeFonts.medium,
    fontSize: 11,
  },
  pillTextActive: {
    color: weResumeColors.white,
  },
  pillTextInactive: {
    color: weResumeColors.textPrimary,
  },
  platformMark: {
    alignItems: "center",
    justifyContent: "center",
  },
  platformMarkText: {
    fontFamily: weResumeFonts.bold,
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.55,
  },
});
