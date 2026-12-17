import { useRouter } from "expo-router";
import React from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { figmaImages } from "../../src/assets/figmaAssets";
import { PrimaryButton } from "../../src/components/WeResumeButtons";
import { WeResumeCard } from "../../src/components/WeResumeCard";
import { WeResumeScreen } from "../../src/components/WeResumeScreen";
import { weResumeColors, weResumeFonts, weResumeRadii } from "../../src/theme/tokens";

export default function WelcomeScreen() {
  const router = useRouter();

  return (
    <WeResumeScreen safeAreaBottom>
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

      <WeResumeCard>
        <Text style={styles.cardTitle}>Your work, finally connected.</Text>
        <Text style={styles.cardBody}>
          Bring coding profiles, projects and experience together. Turn them into a career story that keeps getting better.
        </Text>
      </WeResumeCard>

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
    </WeResumeScreen>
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
    fontFamily: weResumeFonts.semiBold,
    fontSize: 34,
    lineHeight: 40,
    color: weResumeColors.textPrimary,
  },
  heroSubtitle: {
    fontFamily: weResumeFonts.regular,
    fontSize: 13,
    lineHeight: 19,
    color: weResumeColors.textSecondary,
  },
  heroVisual: {
    backgroundColor: weResumeColors.surfaceRaised,
    borderRadius: weResumeRadii.heroPanel,
    height: 188,
    padding: 18,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  visualEyebrow: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 10,
    letterSpacing: 1,
    color: weResumeColors.accent,
    marginBottom: 4,
  },
  visualLine: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 17,
    letterSpacing: 0.8,
    color: weResumeColors.textPrimary,
  },
  cardTitle: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 17,
    color: weResumeColors.textPrimary,
  },
  cardBody: {
    fontFamily: weResumeFonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: weResumeColors.textSecondary,
  },
  footerLinkWrap: {
    alignItems: "center",
    paddingVertical: 4,
  },
  footerLink: {
    fontFamily: weResumeFonts.regular,
    fontSize: 11.5,
    color: weResumeColors.textSecondary,
  },
});
