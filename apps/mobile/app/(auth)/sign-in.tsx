import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import React, { useState } from "react";
import { Image, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { figmaImages } from "../../src/assets/figmaAssets";
import { PrimaryButton, SecondaryButton } from "../../src/components/NovaButtons";
import { NovaCard } from "../../src/components/NovaCard";
import { NovaScreen } from "../../src/components/NovaScreen";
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
  normalizeApiBaseUrl,
  novaApi,
} from "../../src/services/apiClient";
import { useAuthStore } from "../../src/stores/authStore";
import { novaColors, novaFonts, novaRadii } from "../../src/theme/tokens";

WebBrowser.maybeCompleteAuthSession();

export default function SignInScreen() {
  const { setSession, apiBaseUrlOverride, setApiBaseUrlOverride } = useAuthStore();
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
  const [serverUrlDraft, setServerUrlDraft] = useState(apiBaseUrlOverride ?? getApiBaseUrl());
  const [serverStatusMsg, setServerStatusMsg] = useState<string | null>(null);
  const [testingServer, setTestingServer] = useState(false);

  const activeApiUrl = getApiBaseUrl();

  async function openServerConfigModal() {
    setServerUrlDraft(apiBaseUrlOverride ?? getApiBaseUrl());
    setServerStatusMsg(null);
    setServerModalOpen(true);
  }

  async function handleSaveServerUrl() {
    setTestingServer(true);
    setServerStatusMsg(null);
    try {
      const normalized = normalizeApiBaseUrl(serverUrlDraft);
      if (!normalized || !/^https?:\/\/.+/i.test(normalized)) {
        setServerStatusMsg("Enter a valid http:// or https:// server URL.");
        return;
      }
      const health = await novaApi.checkHealth(normalized);
      await setApiBaseUrlOverride(normalized);
      setServerStatusMsg(
        `Connected (${health.databaseMode ?? "ok"} mode). LinkedIn: ${
          health.features?.linkedinOidcConfigured ? "ready" : "off"
        }.`,
      );
      setErrorMsg(null);
      setServerModalOpen(false);
    } catch (err) {
      setServerStatusMsg(
        err instanceof Error
          ? `${err.message}. Check that the API is running and reachable from this device.`
          : "Could not reach that server URL.",
      );
    } finally {
      setTestingServer(false);
    }
  }

  async function handleResetServerUrl() {
    await setApiBaseUrlOverride(null);
    setServerUrlDraft(getApiBaseUrl());
    setServerStatusMsg("Reset to default server URL.");
  }

  async function handleLinkedInSignIn() {
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    const redirectUrl = Linking.createURL("auth/callback");

    try {
      let authorizationUrl: string | null = null;
      let backendNetworkFailure = false;

      try {
        const res = await novaApi.startLinkedInAuth(redirectUrl);
        authorizationUrl = res.authorizationUrl;
      } catch (err) {
        if (isNetworkError(err) || (err instanceof ApiError && err.status === 501)) {
          backendNetworkFailure = true;
        } else {
          throw err;
        }
      }

      if (!authorizationUrl && backendNetworkFailure) {
        const supabase = getMobileSupabaseClient();
        if (supabase) {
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
      }

      if (!authorizationUrl) {
        throw new ApiError(
          0,
          `Cannot reach weResume API at ${activeApiUrl}. Configure Server URL below or use Continue with email.`,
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

      const res = await novaApi.requestEmailOtp(normalizedEmail, cleanName || undefined, redirectUrl);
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

      const res = await novaApi.verifyEmailOtp(normalizedEmail, cleanCode, cleanName || undefined);
      await setSession(res.accessToken, res.user, res.refreshToken ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Invalid or expired verification code.");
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
        <NovaCard>
          <Text style={styles.cardTitle}>Continue with email</Text>
          <Text style={styles.cardBody}>
            Enter your email for a one-time verification code or confirmation link. No password required.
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
              setInfoMsg(null);
              setMode("linkedin");
            }}
            style={styles.switchWrap}
          >
            <Text style={styles.switchText}>Back to LinkedIn sign-in</Text>
          </Pressable>
        </NovaCard>
      )}

      <Pressable accessibilityRole="button" onPress={openServerConfigModal} style={styles.serverLinkWrap}>
        <Text style={styles.serverLinkText}>API Server: {activeApiUrl.replace("/api/v1", "")} (Change)</Text>
      </Pressable>

      <Text style={styles.terms}>
        By continuing, you agree to our Terms and Privacy Policy.
      </Text>

      <Modal visible={serverModalOpen} transparent animationType="fade" onRequestClose={() => setServerModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.cardTitle}>weResume API Server</Text>
            <Text style={styles.cardBody}>
              Enter your running weResume API URL (for example an https:// deployment or local Wi-Fi URL like
              http://192.168.1.5:4000). Email login works directly with Supabase even offline.
            </Text>
            <TextInput
              value={serverUrlDraft}
              onChangeText={setServerUrlDraft}
              placeholder="https://your-api.example.com"
              placeholderTextColor={novaColors.textMuted}
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {serverStatusMsg ? <Text style={styles.infoText}>{serverStatusMsg}</Text> : null}
            <PrimaryButton title="Test & Save" onPress={handleSaveServerUrl} loading={testingServer} />
            <SecondaryButton title="Reset to Default" onPress={handleResetServerUrl} disabled={testingServer} />
            <Pressable
              accessibilityRole="button"
              onPress={() => setServerModalOpen(false)}
              style={styles.switchWrap}
            >
              <Text style={styles.switchText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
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
  serverLinkWrap: {
    alignItems: "center",
    paddingVertical: 4,
  },
  serverLinkText: {
    fontFamily: novaFonts.regular,
    fontSize: 11,
    color: novaColors.textMuted,
    textDecorationLine: "underline",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(37, 25, 35, 0.45)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    backgroundColor: novaColors.surface,
    borderRadius: novaRadii.card,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: novaColors.border,
  },
  terms: {
    fontFamily: novaFonts.regular,
    fontSize: 10.5,
    color: novaColors.textSecondary,
    textAlign: "center",
  },
});
