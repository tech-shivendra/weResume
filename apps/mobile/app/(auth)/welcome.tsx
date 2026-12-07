import { useRouter } from "expo-router";
import React from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { figmaImages } from "../../src/assets/figmaAssets";
import { PrimaryButton } from "../../src/components/NovaButtons";
import { NovaCard } from "../../src/components/NovaCard";
import { NovaScreen } from "../../src/components/NovaScreen";
import { novaColors, novaFonts, novaRadii } from "../../src/theme/tokens";

export default function WelcomeScreen() {
  const router = useRouter();

  return (
    <NovaScreen safeAreaBottom>
      <View style={styles.brandBlock}>
        <Image source={figmaImages.weResumeLogo} style={styles.brandLogo} resizeMode="contain" />
        <Text style={styles.heroTitle}>Your career.{"\n"}In focus.</Text>
        <Text style={styles.heroSubtitle}>
          One intelligent profile for everything you've built.
        </Text>
      </View>

      <View style={styles.heroVisual}>
        <Text style={styles.visualEyebrow}>CAREER INTELLIGENCE</Text>
        <Text style={styles.visualLine}>CONNECT</Text>
        <Text style={styles.visualLine}>UNDERSTAND</Text>
        <Text style={styles.visualLine}>MOVE FORWARD</Text>
      </View>

      <NovaCard>
        <Text style={styles.cardTitle}>Your work, finally connected.</Text>
        <Text style={styles.cardBody}>
          Bring coding profiles, projects and experience together. Turn them into a career story that keeps getting better.
        </Text>
      </NovaCard>

      <PrimaryButton
        title="Continue"
        onPress={() => router.push("/(auth)/sign-in")}
      />

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/(auth)/sign-in")}
        style={styles.footerLinkWrap}
      >
        <Text style={styles.footerLink}>
          Continue with LinkedIn  ·  Other sign-in options
        </Text>
      </Pressable>
    </NovaScreen>
  );
}

const styles = StyleSheet.create({
  brandBlock: {
    gap: 8,
  },
  brandLogo: {
    width: 132,
    height: 76,
    alignSelf: "flex-start",
    marginBottom: 4,
  },
  heroTitle: {
    fontFamily: novaFonts.semiBold,
    fontSize: 34,
    lineHeight: 40,
    color: novaColors.textPrimary,
  },
  heroSubtitle: {
    fontFamily: novaFonts.regular,
    fontSize: 13,
    lineHeight: 19,
    color: novaColors.textSecondary,
  },
  heroVisual: {
    backgroundColor: novaColors.surfaceRaised,
    borderRadius: novaRadii.heroPanel,
    height: 188,
    padding: 18,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  visualEyebrow: {
    fontFamily: novaFonts.semiBold,
    fontSize: 10,
    letterSpacing: 1,
    color: novaColors.accent,
    marginBottom: 4,
  },
  visualLine: {
    fontFamily: novaFonts.semiBold,
    fontSize: 17,
    letterSpacing: 0.8,
    color: novaColors.textPrimary,
  },
  cardTitle: {
    fontFamily: novaFonts.semiBold,
    fontSize: 17,
    color: novaColors.textPrimary,
  },
  cardBody: {
    fontFamily: novaFonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: novaColors.textSecondary,
  },
  footerLinkWrap: {
    alignItems: "center",
    paddingVertical: 4,
  },
  footerLink: {
    fontFamily: novaFonts.regular,
    fontSize: 11.5,
    color: novaColors.textSecondary,
  },
});
