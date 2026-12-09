import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { GitHubAndLeetCodeDashboards } from "../src/components/GitHubAndLeetCodeDashboards";
import { IntegrationsHubIllustration } from "../src/components/IntegrationsHubIllustration";
import { PlatformMark, PrimaryButton, SecondaryButton } from "../src/components/NovaButtons";
import { NovaEyebrow, NovaHeadline, NovaSubtitle } from "../src/components/NovaCard";
import { NovaScreen } from "../src/components/NovaScreen";
import { runGuardedUiAction } from "../src/lib/uiError";
import { ApiError, novaApi } from "../src/services/apiClient";
import { novaColors, novaFonts, novaRadii } from "../src/theme/tokens";

export default function IntegrationsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Record<string, any> | null>(null);
  const [handleOrUrl, setHandleOrUrl] = useState("");
  const [includePrivateRepos, setIncludePrivateRepos] = useState(false);
  const [solvedCount, setSolvedCount] = useState("");
  const [easySolved, setEasySolved] = useState("");
  const [mediumSolved, setMediumSolved] = useState("");
  const [hardSolved, setHardSolved] = useState("");
  const [ranking, setRanking] = useState("");
  const [rating, setRating] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const syncAllLockRef = useRef(false);

  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["integrations"],
    queryFn: novaApi.getIntegrations,
  });

  async function handleSyncAll() {
    setSyncBanner(null);
    await runGuardedUiAction({
      lockRef: syncAllLockRef,
      setBusy: setSyncingAll,
      setError: setSyncError,
      showAlert: Alert.alert,
      fallbackMessage: "Could not sync connected profiles right now.",
      action: async () => {
        const res = await novaApi.syncAllAccounts();
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["integrations"] }),
          queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
          queryClient.invalidateQueries({ queryKey: ["career-profile"] }),
          queryClient.invalidateQueries({ queryKey: ["resumes"] }),
        ]);
        return res;
      },
      onSuccess: (res) => {
        setSyncBanner(
          res.syncedProviders.length > 0
            ? `Synced latest skills & stats from ${res.syncedProviders.join(", ")}.`
            : "All live connected profiles are up to date.",
        );
      },
    });
  }

  function openConnectModal(item: Record<string, any>) {
    setSelected(item);
    setHandleOrUrl(item.account?.usernameOrUrl ?? "");
    setIncludePrivateRepos(false);
    setSolvedCount("");
    setEasySolved("");
    setMediumSolved("");
    setHardSolved("");
    setRanking("");
    setRating("");
    setErrorMsg(null);
  }

  async function handleConnect(forcePublicGitHub = false) {
    if (!selected) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const returnUrl = Linking.createURL("integrations");
      const payload: Record<string, unknown> = {
        handleOrUrl: handleOrUrl.trim() || undefined,
        redirectTo: returnUrl,
      };
      if (forcePublicGitHub) {
        payload.authMode = "public_handle";
      } else if (selected.provider === "github" && includePrivateRepos) {
        payload.includePrivateRepos = true;
      }
      if (
        !selected.supportsLiveSync &&
        (solvedCount.trim() || easySolved.trim() || mediumSolved.trim() || hardSolved.trim() || rating.trim() || ranking.trim())
      ) {
        payload.manualStats = {
          ...(solvedCount.trim() ? { solvedCount: Number(solvedCount) } : {}),
          ...(easySolved.trim() ? { easySolved: Number(easySolved) } : {}),
          ...(mediumSolved.trim() ? { mediumSolved: Number(mediumSolved) } : {}),
          ...(hardSolved.trim() ? { hardSolved: Number(hardSolved) } : {}),
          ...(rating.trim() ? { rating: Number(rating) } : {}),
          ...(ranking.trim() ? { ranking: Number(ranking) } : {}),
        };
      }

      const res = await novaApi.connectIntegration(selected.provider, payload);
      if (res.requiresRedirect && res.authorizationUrl) {
        await WebBrowser.openAuthSessionAsync(res.authorizationUrl, returnUrl);
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["integrations"] }),
        queryClient.invalidateQueries({ queryKey: ["github-repositories"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["career-profile"] }),
        queryClient.invalidateQueries({ queryKey: ["ai-context"] }),
      ]);
      setSelected(null);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Connection failed. Check your input and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const integrations = data?.integrations ?? [];
  const comingSoon = data?.comingSoon ?? [];

  return (
    <NovaScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Pressable onPress={() => router.back()}>
        <Text style={styles.backLink}>‹  Back</Text>
      </Pressable>

      <NovaHeadline>Bring your tools together</NovaHeadline>
      <NovaSubtitle>Connect once. Skills, repos, and coding stats auto-update across your profile.</NovaSubtitle>

      {syncBanner ? <Text style={styles.syncBannerText}>{syncBanner}</Text> : null}
      {syncError ? <Text style={styles.errorText}>{syncError}</Text> : null}

      <PrimaryButton
        title="Sync all connected live profiles"
        onPress={() => void handleSyncAll()}
        loading={syncingAll}
        disabled={syncingAll}
      />

      <IntegrationsHubIllustration />

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Explore apps</Text>
        <NovaEyebrow>{`${integrations.length || 8} AVAILABLE`}</NovaEyebrow>
      </View>

      {isLoading ? (
        <ActivityIndicator color={novaColors.accent} />
      ) : (
        <View style={styles.grid}>
          {integrations.map((item) => {
            const status = item.account?.status as string | undefined;
            const isConnected = status === "connected";
            const isPending = status === "pending";
            return (
              <Pressable
                key={item.provider}
                onPress={() => openConnectModal(item)}
                style={styles.appCard}
              >
                <PlatformMark provider={item.provider} size={34} />
                <View style={styles.appDetails}>
                  <Text style={styles.appName} numberOfLines={2}>
                    {item.displayName}
                  </Text>
                  <View
                    style={[
                      styles.actionPill,
                      isConnected
                        ? styles.pillConnected
                        : isPending
                          ? styles.pillPending
                          : styles.pillDefault,
                    ]}
                  >
                    <Text
                      style={[
                        styles.actionText,
                        isConnected
                          ? styles.textConnected
                          : isPending
                            ? styles.textPending
                            : styles.textDefault,
                      ]}
                    >
                      {item.account?.syncState === "failed"
                        ? "Failed"
                        : item.account?.syncState === "permission_required"
                          ? "Re-auth needed"
                          : isConnected
                            ? "Up to date"
                            : isPending
                              ? "Pending"
                              : "Connect"}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      <GitHubAndLeetCodeDashboards />

      {comingSoon.length > 0 ? (
        <>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Roadmap integrations</Text>
            <NovaEyebrow>COMING SOON</NovaEyebrow>
          </View>
          <View style={styles.grid}>
            {comingSoon.map((cs) => (
              <View key={cs.provider} style={[styles.appCard, { opacity: 0.78 }]}>
                <View
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    backgroundColor: cs.badgeColor ?? novaColors.surfaceRaised,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: cs.badgeTextColor ?? "#fff", fontFamily: novaFonts.bold, fontSize: 12 }}>
                    {cs.shortCode}
                  </Text>
                </View>
                <View style={styles.appDetails}>
                  <Text style={styles.appName} numberOfLines={2}>
                    {cs.displayName}
                  </Text>
                  <View style={[styles.actionPill, styles.pillPending]}>
                    <Text style={[styles.actionText, styles.textPending]}>Coming Soon</Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        </>
      ) : null}

      <Modal visible={Boolean(selected)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            {selected ? (
              <>
                <View style={styles.modalHeader}>
                  <View style={styles.modalTitleRow}>
                    <PlatformMark provider={selected.provider} size={36} />
                    <Text style={styles.sectionTitle}>{selected.displayName}</Text>
                  </View>
                  <Pressable onPress={() => setSelected(null)}>
                    <Text style={styles.backLink}>Close</Text>
                  </Pressable>
                </View>

                <Text style={styles.modalLabel}>Data requested</Text>
                <Text style={styles.modalBody}>{selected.dataRequestedSummary}</Text>
                <Text style={styles.noticeText}>{selected.permissionNotice}</Text>

                <TextInput
                  value={handleOrUrl}
                  onChangeText={setHandleOrUrl}
                  placeholder={
                    selected.provider === "github"
                      ? "GitHub username (e.g. octocat) or OAuth"
                      : `${selected.displayName} username or profile URL`
                  }
                  placeholderTextColor={novaColors.textMuted}
                  autoCapitalize="none"
                  style={styles.input}
                />

                {selected.provider === "github" && !handleOrUrl.trim() ? (
                  <Pressable
                    onPress={() => setIncludePrivateRepos((v) => !v)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                      paddingVertical: 6,
                    }}
                  >
                    <View
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: 5,
                        borderWidth: 1.5,
                        borderColor: includePrivateRepos ? novaColors.success : novaColors.textSecondary,
                        backgroundColor: includePrivateRepos ? novaColors.success : "transparent",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {includePrivateRepos ? <Text style={{ color: "#fff", fontSize: 11 }}>✓</Text> : null}
                    </View>
                    <Text style={styles.noticeText}>
                      Also authorize read access to my private repositories (optional repo scope)
                    </Text>
                  </Pressable>
                ) : null}

                {!selected.supportsLiveSync ? (
                  <>
                    <View style={styles.optionalRow}>
                      <TextInput
                        value={solvedCount}
                        onChangeText={setSolvedCount}
                        placeholder="Total solved count"
                        placeholderTextColor={novaColors.textMuted}
                        keyboardType="number-pad"
                        style={[styles.input, styles.halfInput]}
                      />
                      <TextInput
                        value={rating}
                        onChangeText={setRating}
                        placeholder="Contest rating"
                        placeholderTextColor={novaColors.textMuted}
                        keyboardType="number-pad"
                        style={[styles.input, styles.halfInput]}
                      />
                    </View>
                    {selected.provider === "leetcode" ? (
                      <View style={styles.optionalRow}>
                        <TextInput
                          value={easySolved}
                          onChangeText={setEasySolved}
                          placeholder="Easy"
                          placeholderTextColor={novaColors.textMuted}
                          keyboardType="number-pad"
                          style={[styles.input, styles.halfInput]}
                        />
                        <TextInput
                          value={mediumSolved}
                          onChangeText={setMediumSolved}
                          placeholder="Medium"
                          placeholderTextColor={novaColors.textMuted}
                          keyboardType="number-pad"
                          style={[styles.input, styles.halfInput]}
                        />
                        <TextInput
                          value={hardSolved}
                          onChangeText={setHardSolved}
                          placeholder="Hard"
                          placeholderTextColor={novaColors.textMuted}
                          keyboardType="number-pad"
                          style={[styles.input, styles.halfInput]}
                        />
                        <TextInput
                          value={ranking}
                          onChangeText={setRanking}
                          placeholder="Rank"
                          placeholderTextColor={novaColors.textMuted}
                          keyboardType="number-pad"
                          style={[styles.input, styles.halfInput]}
                        />
                      </View>
                    ) : null}
                  </>
                ) : null}

                {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

                <PrimaryButton
                  title={
                    selected.provider === "github"
                      ? handleOrUrl.trim()
                        ? "Verify & sync GitHub username"
                        : "Authorize with GitHub OAuth"
                      : `Connect ${selected.displayName}`
                  }
                  onPress={() => void handleConnect(selected.provider === "github" && Boolean(handleOrUrl.trim()))}
                  loading={submitting}
                />

                {selected.account ? (
                  <SecondaryButton
                    title="Manage in Profile"
                    onPress={() => {
                      setSelected(null);
                      router.push("/(tabs)/profile");
                    }}
                  />
                ) : null}
              </>
            ) : null}
          </View>
        </View>
      </Modal>
    </NovaScreen>
  );
}

const styles = StyleSheet.create({
  backLink: {
    fontFamily: novaFonts.medium,
    fontSize: 12.5,
    color: novaColors.accent,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontFamily: novaFonts.semiBold,
    fontSize: 16,
    color: novaColors.textPrimary,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  appCard: {
    flexBasis: "47%",
    flexGrow: 1,
    minWidth: 144,
    backgroundColor: novaColors.surfaceCardAlt,
    borderColor: novaColors.borderSubtle,
    borderWidth: 1,
    borderRadius: novaRadii.buttonPrimary,
    padding: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  appDetails: {
    flex: 1,
    flexShrink: 1,
    gap: 5,
  },
  appName: {
    fontFamily: novaFonts.semiBold,
    fontSize: 11.5,
    lineHeight: 15,
    color: novaColors.textPrimary,
  },
  actionPill: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: novaRadii.actionChip,
  },
  pillDefault: {
    backgroundColor: novaColors.accentSoft,
  },
  pillConnected: {
    backgroundColor: novaColors.successSoft,
  },
  pillPending: {
    backgroundColor: novaColors.warningSoft,
  },
  actionText: {
    fontFamily: novaFonts.semiBold,
    fontSize: 10,
  },
  textDefault: {
    color: novaColors.accent,
  },
  textConnected: {
    color: novaColors.success,
  },
  textPending: {
    color: novaColors.warning,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(37, 25, 35, 0.45)",
    justifyContent: "flex-end",
  },
  modalCard: {
    backgroundColor: novaColors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 12,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  modalLabel: {
    fontFamily: novaFonts.semiBold,
    fontSize: 12,
    color: novaColors.textPrimary,
  },
  modalBody: {
    fontFamily: novaFonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: novaColors.textPrimary,
  },
  noticeText: {
    fontFamily: novaFonts.regular,
    fontSize: 11,
    lineHeight: 16,
    color: novaColors.textSecondary,
  },
  input: {
    backgroundColor: novaColors.background,
    borderColor: novaColors.border,
    borderWidth: 1,
    borderRadius: novaRadii.buttonSecondary,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontFamily: novaFonts.regular,
    fontSize: 12.5,
    color: novaColors.textPrimary,
  },
  optionalRow: {
    flexDirection: "row",
    gap: 10,
  },
  halfInput: {
    flex: 1,
  },
  errorText: {
    fontFamily: novaFonts.medium,
    fontSize: 11.5,
    color: novaColors.danger,
  },
  syncBannerText: {
    fontFamily: novaFonts.medium,
    fontSize: 12,
    color: novaColors.success,
  },
});
