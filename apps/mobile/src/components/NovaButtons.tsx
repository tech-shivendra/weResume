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
import { novaColors, novaFonts, novaRadii, platformBrandColors } from "../theme/tokens";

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
        <ActivityIndicator color={novaColors.white} size="small" />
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
        <ActivityIndicator color={novaColors.textPrimary} size="small" />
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
    bg: novaColors.surfaceRaised,
    fg: novaColors.textPrimary,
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
    backgroundColor: novaColors.accent,
    height: 50,
    borderRadius: novaRadii.buttonPrimary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  primaryLabel: {
    fontFamily: novaFonts.semiBold,
    fontSize: 14,
    color: novaColors.white,
  },
  secondaryBtn: {
    backgroundColor: novaColors.surfaceRaised,
    height: 40,
    borderRadius: novaRadii.buttonSecondary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    alignSelf: "flex-start",
  },
  secondaryLabel: {
    fontFamily: novaFonts.semiBold,
    fontSize: 12,
    color: novaColors.textPrimary,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: novaRadii.pill,
  },
  pillActive: {
    backgroundColor: novaColors.accent,
  },
  pillInactive: {
    backgroundColor: novaColors.surfaceRaised,
  },
  pillText: {
    fontFamily: novaFonts.medium,
    fontSize: 11,
  },
  pillTextActive: {
    color: novaColors.white,
  },
  pillTextInactive: {
    color: novaColors.textPrimary,
  },
  platformMark: {
    alignItems: "center",
    justifyContent: "center",
  },
  platformMarkText: {
    fontFamily: novaFonts.bold,
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.55,
  },
});
