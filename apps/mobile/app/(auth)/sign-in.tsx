import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import React, { useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { figmaImages } from "../../src/assets/figmaAssets";
import { ApiServerModal } from "../../src/components/ApiServerModal";
import { PrimaryButton, SecondaryButton } from "../../src/components/WeResumeButtons";
import { WeResumeCard } from "../../src/components/WeResumeCard";
import { WeResumeScreen } from "../../src/components/WeResumeScreen";
import {
  buildFallbackUserProfile,
  completeAuthCallbackUrl,
  finalizeAuthenticatedSession,
  getMobileSupabaseClient,
  isSupabaseConfigured,
} from "../../src/lib/supabase";
import {
  ApiError,
  getApiBaseUrl,
  isNetworkError,
  weResumeApi,
} from "../../src/services/apiClient";
import { useAuthStore } from "../../src/stores/authStore";
import { weResumeColors, weResumeFonts, weResumeRadii } from "../../src/theme/tokens";

WebBrowser.maybeCompleteAuthSession();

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
  const [serverModalOpen, setServerModalOpen] = useState(false);

  const activeApiUrl = getApiBaseUrl();

  async function handleLinkedInSignIn() {
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    const redirectUrl = Linking.createURL("auth/callback");

    try {
      let authorizationUrl: string | null = null;
      const supabase = getMobileSupabaseClient();

      // Prefer Supabase HTTPS LinkedIn OIDC so physical devices work without a localhost callback
      if (supabase && isSupabaseConfigured()) {
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: "linkedin_oidc",
          options: {
            redirectTo: redirectUrl,
            skipBrowserRedirect: true,
            scopes: "openid profile email",
          },
        });
        if (!error && data?.url) {
          authorizationUrl = data.url;
        }
      }

      if (!authorizationUrl) {
        try {
          const res = await weResumeApi.startLinkedInAuth(redirectUrl);
          authorizationUrl = res.authorizationUrl;
        } catch (err) {
          if (!isNetworkError(err) && !(err instanceof ApiError && err.status === 501)) {
            throw err;
          }
        }
      }

      if (!authorizationUrl) {
        throw new ApiError(
          0,
          `LinkedIn sign-in could not start via Supabase or ${activeApiUrl}. Check your connection or try email login.`,
          "NETWORK_UNREACHABLE",
        );
      }

      const browserResult = await WebBrowser.openAuthSessionAsync(authorizationUrl, redirectUrl);
      if (browserResult.type === "success" && browserResult.url) {
        const completed = await completeAuthCallbackUrl(browserResult.url);
        if (!completed.ok) {
          setErrorMsg(completed.error || "LinkedIn sign-in did not return a valid session.");
        }
      } else if (browserResult.type === "cancel" || browserResult.type === "dismiss") {
        setInfoMsg("LinkedIn sign-in was cancelled.");
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "LinkedIn sign-in failed. Please try email login or check your API Server URL.",
        );
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp() {
    setErrorMsg(null);
    setInfoMsg(null);
    const normalizedEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();
    if (!normalizedEmail || !normalizedEmail.includes("@")) {
      setErrorMsg("Enter a valid email address.");
      return;
    }

    setLoading(true);
    try {
      const redirectUrl = Linking.createURL("auth/callback");
      const supabase = getMobileSupabaseClient();

      if (supabase && isSupabaseConfigured()) {
        const { error } = await supabase.auth.signInWithOtp({
          email: normalizedEmail,
          options: {
            shouldCreateUser: true,
            emailRedirectTo: redirectUrl,
            ...(cleanName ? { data: { full_name: cleanName } } : {}),
          },
        });
        if (error) {
          throw new ApiError(error.status ?? 400, error.message);
        }
        setOtpRequested(true);
        setDevCodeHint(null);
        setInfoMsg(
          "Check your inbox for a verification link or 6-digit code. Tapping the link in your email or entering the code below both work.",
        );
        return;
      }

      const res = await weResumeApi.requestEmailOtp(normalizedEmail, cleanName || undefined, redirectUrl);
      setOtpRequested(true);
      setDevCodeHint(res.devCode ?? null);
      setInfoMsg(res.message);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not send verification email. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp() {
    setErrorMsg(null);
    const normalizedEmail = email.trim().toLowerCase();
    const cleanCode = otpCode.trim();
    const cleanName = fullName.trim();

    if (!cleanCode) {
      setErrorMsg("Enter the verification code sent to your email, or tap the confirmation link in the email.");
      return;
    }

    setLoading(true);
    try {
      const supabase = getMobileSupabaseClient();
      if (supabase && isSupabaseConfigured()) {
        let verifiedSession: { access_token: string; refresh_token?: string | null; user: any } | null = null;
        let lastErrorMessage = "Invalid or expired verification code.";

        for (const otpType of ["email", "signup", "magiclink"] as const) {
          const { data, error } = await supabase.auth.verifyOtp({
            email: normalizedEmail,
            token: cleanCode,
            type: otpType,
          });
          if (!error && data.session && data.user) {
            verifiedSession = {
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
              user: data.user,
            };
            break;
          }
          if (error?.message) {
            lastErrorMessage = error.message;
          }
        }

        if (!verifiedSession) {
          throw new ApiError(401, lastErrorMessage);
        }

        await finalizeAuthenticatedSession({
          accessToken: verifiedSession.access_token,
          refreshToken: verifiedSession.refresh_token ?? null,
          fallbackUser: buildFallbackUserProfile({
            ...verifiedSession.user,
            user_metadata: {
              ...(verifiedSession.user.user_metadata ?? {}),
              ...(cleanName ? { full_name: cleanName } : {}),
            },
          }),
        });
        return;
      }

      const res = await weResumeApi.verifyEmailOtp(normalizedEmail, cleanCode, cleanName || undefined);
      await setSession(res.accessToken, res.user, res.refreshToken ?? null, { verifiedProfile: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Invalid or expired verification code.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <WeResumeScreen safeAreaBottom>
      <Image source={figmaImages.weResumeLogo} style={styles.brandLogo} resizeMode="contain" />

      <View style={styles.headlineWrap}>
        <Text style={styles.title}>Your next chapter starts here.</Text>
        <Text style={styles.subtitle}>
          Bring your work, skills and ambitions into one career profile.
        </Text>
      </View>

      {mode === "linkedin" ? (
        <View style={styles.illustration}>
          <Text style={styles.illustrationEyebrow}>ONE PROFILE</Text>
          <Text style={styles.illustrationLine}>A clearer picture</Text>
          <Text style={styles.illustrationLine}>of your potential</Text>
        </View>
      ) : null}

      {mode === "linkedin" ? (
        <>
          <WeResumeCard>
            <Text style={styles.cardTitle}>Continue with LinkedIn</Text>
            <Text style={styles.cardBody}>
              LinkedIn is used for sign-in. Additional profile details depend on granted permissions.
            </Text>
          </WeResumeCard>

          {errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          {infoMsg ? <Text style={styles.infoText}>{infoMsg}</Text> : null}

          <PrimaryButton
            title="Continue with LinkedIn"
            onPress={handleLinkedInSignIn}
            loading={loading}
          />

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setErrorMsg(null);
              setInfoMsg(null);
              setMode("email");
            }}
            style={styles.switchWrap}
          >
            <Text style={styles.switchText}>Or continue with email</Text>
          </Pressable>
        </>
      ) : (
        <WeResumeCard>
          <Text style={styles.cardTitle}>Continue with email</Text>
          <Text style={styles.cardBody}>
            Enter your email for a one-time verification code or confirmation link. No password required.
          </Text>

          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="Full name (optional for returning users)"
            placeholderTextColor={weResumeColors.textMuted}
            style={styles.input}
            autoCapitalize="words"
          />

          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={weResumeColors.textMuted}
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
                placeholderTextColor={weResumeColors.textMuted}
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
              setInfoMsg(null);
              setMode("linkedin");
            }}
            style={styles.switchWrap}
          >
            <Text style={styles.switchText}>Back to LinkedIn sign-in</Text>
          </Pressable>
        </WeResumeCard>
      )}

      <Pressable accessibilityRole="button" onPress={() => setServerModalOpen(true)} style={styles.serverLinkWrap}>
        <Text style={styles.serverLinkText}>API Server: {activeApiUrl.replace("/api/v1", "")} (Change)</Text>
      </Pressable>

      <Text style={styles.terms}>
        By continuing, you agree to our Terms and Privacy Policy.
      </Text>

      <ApiServerModal
        visible={serverModalOpen}
        onClose={() => setServerModalOpen(false)}
        onSaved={() => setErrorMsg(null)}
      />
    </WeResumeScreen>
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
    fontFamily: weResumeFonts.semiBold,
    fontSize: 28,
    lineHeight: 34,
    color: weResumeColors.textPrimary,
  },
  subtitle: {
    fontFamily: weResumeFonts.regular,
    fontSize: 13,
    lineHeight: 19,
    color: weResumeColors.textSecondary,
  },
  illustration: {
    backgroundColor: weResumeColors.surfaceRaised,
    borderRadius: weResumeRadii.heroPanel,
    height: 164,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  illustrationEyebrow: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 10,
    letterSpacing: 1,
    color: weResumeColors.accent,
    marginBottom: 4,
  },
  illustrationLine: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 19,
    color: weResumeColors.textPrimary,
  },
  cardTitle: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 14,
    color: weResumeColors.textPrimary,
  },
  cardBody: {
    fontFamily: weResumeFonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: weResumeColors.textSecondary,
  },
  input: {
    backgroundColor: weResumeColors.background,
    borderColor: weResumeColors.border,
    borderWidth: 1,
    borderRadius: weResumeRadii.buttonSecondary,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: weResumeFonts.regular,
    fontSize: 13,
    color: weResumeColors.textPrimary,
  },
  otpActions: {
    gap: 10,
  },
  devNotice: {
    fontFamily: weResumeFonts.medium,
    fontSize: 11,
    color: weResumeColors.success,
  },
  infoText: {
    fontFamily: weResumeFonts.regular,
    fontSize: 11,
    color: weResumeColors.textSecondary,
  },
  errorBox: {
    backgroundColor: weResumeColors.dangerSoft,
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    fontFamily: weResumeFonts.medium,
    fontSize: 11.5,
    color: weResumeColors.danger,
  },
  switchWrap: {
    alignItems: "center",
    paddingVertical: 6,
  },
  switchText: {
    fontFamily: weResumeFonts.medium,
    fontSize: 12,
    color: weResumeColors.textSecondary,
  },
  serverLinkWrap: {
    alignItems: "center",
    paddingVertical: 4,
  },
  serverLinkText: {
    fontFamily: weResumeFonts.regular,
    fontSize: 11,
    color: weResumeColors.textMuted,
    textDecorationLine: "underline",
  },
  terms: {
    fontFamily: weResumeFonts.regular,
    fontSize: 10.5,
    color: weResumeColors.textSecondary,
    textAlign: "center",
  },
});
