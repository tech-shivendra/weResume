import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import React, { useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { figmaImages } from "../../src/assets/figmaAssets";
import { PrimaryButton, SecondaryButton } from "../../src/components/NovaButtons";
import { NovaCard } from "../../src/components/NovaCard";
import { NovaScreen } from "../../src/components/NovaScreen";
import { ApiError, novaApi } from "../../src/services/apiClient";
import { useAuthStore } from "../../src/stores/authStore";
import { novaColors, novaFonts, novaRadii } from "../../src/theme/tokens";

export default function SignInScreen() {
  const { setSession } = useAuthStore();
  const [mode, setMode] = useState<"linkedin" | "email">("linkedin");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpRequested, setOtpRequested] = useState(false);
  const [devCodeHint, setDevCodeHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  async function handleLinkedInSignIn() {
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const redirectUrl = Linking.createURL("auth/callback");
      const { authorizationUrl } = await novaApi.startLinkedInAuth(redirectUrl);
      const res = await WebBrowser.openAuthSessionAsync(authorizationUrl, redirectUrl);
      if (res.type === "success" && res.url) {
        const parsed = Linking.parse(res.url);
        const token = typeof parsed.queryParams?.token === "string" ? parsed.queryParams.token : null;
        const refresh = typeof parsed.queryParams?.refresh_token === "string" ? parsed.queryParams.refresh_token : null;
        if (token) {
          await setSession(token, null, refresh);
          const me = await novaApi.getMe();
          await setSession(token, me.profile, refresh);
        }
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "LinkedIn OpenID sign-in is unavailable right now. You can sign in with email below.";
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp() {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim() || !email.includes("@")) {
      setErrorMsg("Enter a valid email address.");
      return;
    }
    setLoading(true);
    try {
      const res = await novaApi.requestEmailOtp(email.trim(), fullName.trim() || undefined);
      setOtpRequested(true);
      setDevCodeHint(res.devCode ?? null);
      setInfoMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not send verification code.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp() {
    setErrorMsg(null);
    if (!otpCode.trim()) {
      setErrorMsg("Enter the verification code sent to your email.");
      return;
    }
    setLoading(true);
    try {
      const res = await novaApi.verifyEmailOtp(email.trim(), otpCode.trim(), fullName.trim() || undefined);
      await setSession(res.accessToken, res.user, res.refreshToken ?? null);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Invalid or expired verification code.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <NovaScreen>
      <Image source={figmaImages.weResumeLogo} style={styles.brandLogo} resizeMode="contain" />

      <View style={styles.headlineWrap}>
        <Text style={styles.title}>Your next chapter starts here.</Text>
        <Text style={styles.subtitle}>
          Bring your work, skills and ambitions into one career profile.
        </Text>
      </View>

      <View style={styles.illustration}>
        <Text style={styles.illustrationEyebrow}>ONE PROFILE</Text>
        <Text style={styles.illustrationLine}>A clearer picture</Text>
        <Text style={styles.illustrationLine}>of your potential</Text>
      </View>

      {mode === "linkedin" ? (
        <>
          <NovaCard>
            <Text style={styles.cardTitle}>Continue with LinkedIn</Text>
            <Text style={styles.cardBody}>
              LinkedIn is used for sign-in. Additional profile details depend on granted permissions.
            </Text>
          </NovaCard>

          {errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          <PrimaryButton
            title="Continue with LinkedIn"
            onPress={handleLinkedInSignIn}
            loading={loading}
          />

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setErrorMsg(null);
              setMode("email");
            }}
            style={styles.switchWrap}
          >
            <Text style={styles.switchText}>Or continue with email</Text>
          </Pressable>
        </>
      ) : (
        <NovaCard>
          <Text style={styles.cardTitle}>Continue with email</Text>
          <Text style={styles.cardBody}>
            Enter your email for a one-time verification code. No password required.
          </Text>

          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="Full name (optional for returning users)"
            placeholderTextColor={novaColors.textMuted}
            style={styles.input}
            autoCapitalize="words"
          />

          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={novaColors.textMuted}
            style={styles.input}
            keyboardType="email-address"
            autoCapitalize="none"
          />

          {otpRequested ? (
            <>
              <TextInput
                value={otpCode}
                onChangeText={setOtpCode}
                placeholder="Enter 6-digit verification code"
                placeholderTextColor={novaColors.textMuted}
                style={styles.input}
                keyboardType="number-pad"
              />
              {devCodeHint ? (
                <Text style={styles.devNotice}>
                  Local dev mode code: {devCodeHint}
                </Text>
              ) : null}
              {infoMsg ? <Text style={styles.infoText}>{infoMsg}</Text> : null}
            </>
          ) : null}

          {errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          {!otpRequested ? (
            <PrimaryButton title="Send verification code" onPress={handleRequestOtp} loading={loading} />
          ) : (
            <View style={styles.otpActions}>
              <PrimaryButton title="Verify & continue" onPress={handleVerifyOtp} loading={loading} />
              <SecondaryButton title="Resend code" onPress={handleRequestOtp} disabled={loading} />
            </View>
          )}

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setErrorMsg(null);
              setMode("linkedin");
            }}
            style={styles.switchWrap}
          >
            <Text style={styles.switchText}>Back to LinkedIn sign-in</Text>
          </Pressable>
        </NovaCard>
      )}

      <Text style={styles.terms}>
        By continuing, you agree to our Terms and Privacy Policy.
      </Text>
    </NovaScreen>
  );
}

const styles = StyleSheet.create({
  brandLogo: {
    width: 124,
    height: 70,
    alignSelf: "flex-start",
  },
  headlineWrap: {
    gap: 8,
  },
  title: {
    fontFamily: novaFonts.semiBold,
    fontSize: 28,
    lineHeight: 34,
    color: novaColors.textPrimary,
  },
  subtitle: {
    fontFamily: novaFonts.regular,
    fontSize: 13,
    lineHeight: 19,
    color: novaColors.textSecondary,
  },
  illustration: {
    backgroundColor: novaColors.surfaceRaised,
    borderRadius: novaRadii.heroPanel,
    height: 164,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  illustrationEyebrow: {
    fontFamily: novaFonts.semiBold,
    fontSize: 10,
    letterSpacing: 1,
    color: novaColors.accent,
    marginBottom: 4,
  },
  illustrationLine: {
    fontFamily: novaFonts.semiBold,
    fontSize: 19,
    color: novaColors.textPrimary,
  },
  cardTitle: {
    fontFamily: novaFonts.semiBold,
    fontSize: 14,
    color: novaColors.textPrimary,
  },
  cardBody: {
    fontFamily: novaFonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: novaColors.textSecondary,
  },
  input: {
    backgroundColor: novaColors.background,
    borderColor: novaColors.border,
    borderWidth: 1,
    borderRadius: novaRadii.buttonSecondary,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: novaFonts.regular,
    fontSize: 13,
    color: novaColors.textPrimary,
  },
  otpActions: {
    gap: 10,
  },
  devNotice: {
    fontFamily: novaFonts.medium,
    fontSize: 11,
    color: novaColors.success,
  },
  infoText: {
    fontFamily: novaFonts.regular,
    fontSize: 11,
    color: novaColors.textSecondary,
  },
  errorBox: {
    backgroundColor: novaColors.dangerSoft,
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    fontFamily: novaFonts.medium,
    fontSize: 11.5,
    color: novaColors.danger,
  },
  switchWrap: {
    alignItems: "center",
    paddingVertical: 6,
  },
  switchText: {
    fontFamily: novaFonts.medium,
    fontSize: 12,
    color: novaColors.textSecondary,
  },
  terms: {
    fontFamily: novaFonts.regular,
    fontSize: 10.5,
    color: novaColors.textSecondary,
    textAlign: "center",
  },
});
