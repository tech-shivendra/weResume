import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { invalidateGitHubDashboardQueries } from "../lib/dashboardCacheSync";
import { formatLeetCodeAnalyticsDisplay, formatMetricTileValue } from "../lib/dashboardDisplay";
import { resolveGitHubIntelligenceAccessState } from "../lib/githubIntelligenceState";
import { runGuardedUiAction } from "../lib/uiError";
import { ApiError, weResumeApi } from "../services/apiClient";
import { weResumeColors, weResumeFonts, weResumeRadii } from "../theme/tokens";
import { SecondaryButton } from "./WeResumeButtons";
import { WeResumeCard, WeResumeEyebrow } from "./WeResumeCard";

export interface GitHubAndLeetCodeDashboardsProps {
  onReconnectGitHub?: () => void;
}

export function GitHubAndLeetCodeDashboards({ onReconnectGitHub }: GitHubAndLeetCodeDashboardsProps = {}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [syncingRepos, setSyncingRepos] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [togglingRepo, setTogglingRepo] = useState(false);
  const [showAllRepos, setShowAllRepos] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedRepoId, setExpandedRepoId] = useState<string | null>(null);
  const toggleLockRef = useRef(false);
  const syncLockRef = useRef(false);

  const ghQuery = useQuery({
    queryKey: ["github-repositories"],
    queryFn: weResumeApi.getGitHubRepositories,
  });

  const profileQuery = useQuery({
    queryKey: ["career-profile"],
    queryFn: weResumeApi.getCareerProfile,
  });

  const gh = ghQuery.data;
  const access = resolveGitHubIntelligenceAccessState(gh);
  const codingStats = (profileQuery.data?.codingStats as Array<Record<string, any>>) ?? [];
  const leetCodeStat = codingStats.find((s) => s.provider === "leetcode");

  async function handleSyncRepos() {
    if (!access.isLiveSyncAvailable || syncLockRef.current) {
      return;
    }
    syncLockRef.current = true;
    setErrorMsg(null);
    setSyncingRepos(true);
    try {
      await weResumeApi.syncGitHubRepositories();
      await invalidateGitHubDashboardQueries(queryClient);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not sync GitHub repositories.");
    } finally {
      syncLockRef.current = false;
      setSyncingRepos(false);
    }
  }

  async function handleAnalyzeRepo(repoId: string) {
    if (!access.isLiveSyncAvailable) {
      return;
    }
    setErrorMsg(null);
    setAnalyzingId(repoId);
    try {
      await weResumeApi.analyzeGitHubRepository(repoId);
      setExpandedRepoId(repoId);
      await invalidateGitHubDashboardQueries(queryClient);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Repository analysis failed.");
    } finally {
      setAnalyzingId(null);
    }
  }

  async function handleToggleFlag(
    repoId: string,
    field: "includedInProfile" | "includedInResume",
    nextVal: boolean,
  ) {
    await runGuardedUiAction({
      lockRef: toggleLockRef,
      setBusy: setTogglingRepo,
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not update repository selection. Please try again.",
      action: async () => {
        await weResumeApi.updateGitHubRepositorySelection(repoId, { [field]: nextVal });
        await invalidateGitHubDashboardQueries(queryClient);
      },
    });
  }

  const dash = gh?.dashboard;
  const repos = gh?.repositories ?? [];
  const visibleRepos = showAllRepos ? repos : repos.slice(0, 8);
  const lcMetrics = (leetCodeStat?.metrics as Record<string, any>) ?? null;
  const lcDisplay = lcMetrics
    ? formatLeetCodeAnalyticsDisplay({
        provider: leetCodeStat?.provider ?? "leetcode",
        metrics: lcMetrics,
        verificationStatus: leetCodeStat?.verificationStatus ?? null,
      })
    : null;

  return (
    <View style={styles.container}>
      {access.showCard ? (
        <WeResumeCard>
          <View style={styles.rowBetween}>
            <View style={styles.flex}>
              <WeResumeEyebrow>GITHUB INTELLIGENCE ENGINE</WeResumeEyebrow>
              <Text style={styles.sectionTitle}>Repository Analytics & AI Reports</Text>
            </View>
            {access.isLiveSyncAvailable ? (
              <Pressable
                onPress={() => void handleSyncRepos()}
                disabled={syncingRepos}
                style={styles.refreshChipBtn}
              >
                <Text style={styles.accentLink}>{syncingRepos ? "Syncing..." : "Refresh repos"}</Text>
              </Pressable>
            ) : (
              <View style={styles.cachedPill}>
                <Text style={styles.cachedPillText}>Read-only cache</Text>
              </View>
            )}
          </View>

          {access.isReadOnlyCachedMode && access.statusBanner ? (
            <View style={styles.cachedBanner}>
              <Text style={styles.cachedBannerTitle}>{access.statusBanner}</Text>
              {access.disabledLiveActionHint ? (
                <Text style={styles.cachedBannerText}>{access.disabledLiveActionHint}</Text>
              ) : null}
              <View style={styles.bannerActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onReconnectGitHub?.()}
                  disabled={!onReconnectGitHub}
                  style={styles.reconnectButton}
                >
                  <Text style={styles.reconnectButtonText}>Reconnect GitHub</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push("/profile-details")}
                  style={styles.projectsLinkBtn}
                >
                  <Text style={styles.accentLink}>View linked projects →</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

          {dash ? (
            <View style={styles.metricsRow}>
              <View style={styles.metricTile}>
                <Text style={styles.metricValue}>{dash.totalRepositories ?? 0}</Text>
                <Text style={styles.metricLabel}>Total Repos</Text>
              </View>
              <View style={styles.metricTile}>
                <Text style={styles.metricValue}>{dash.publicRepositories ?? 0}</Text>
                <Text style={styles.metricLabel}>Public</Text>
              </View>
              <View style={styles.metricTile}>
                <Text style={styles.metricValue}>{dash.privateRepositories ?? 0}</Text>
                <Text style={styles.metricLabel}>Private</Text>
              </View>
              <View style={styles.metricTile}>
                <Text style={styles.metricValue}>{dash.projectsAnalyzed ?? 0}</Text>
                <Text style={styles.metricLabel}>Analyzed</Text>
              </View>
            </View>
          ) : null}

          {Array.isArray(dash?.technologiesDiscovered) && dash.technologiesDiscovered.length > 0 ? (
            <Text style={styles.techSummary}>
              Discovered technologies:{" "}
              {dash.technologiesDiscovered
                .slice(0, 8)
                .map((t: { name: string }) => t.name)
                .join(", ")}
            </Text>
          ) : null}

          {repos.length === 0 ? (
            access.isLiveSyncAvailable ? (
              <SecondaryButton
                title="Discover & index my repositories"
                onPress={() => void handleSyncRepos()}
                loading={syncingRepos}
              />
            ) : (
              <Text style={styles.techSummary}>
                No cached repositories stored yet. Reconnect GitHub to discover repositories.
              </Text>
            )
          ) : (
            <>
              {visibleRepos.map((repo) => {
                const isExpanded = expandedRepoId === repo.id;
                const isAnalyzing = analyzingId === repo.id;
                const report = repo.analysisReport as Record<string, any> | null;
                const savedFiles = Array.isArray(repo.fileTreeSummary)
                  ? (repo.fileTreeSummary as string[])
                  : [];

                return (
                  <View key={repo.id} style={styles.repoCard}>
                    <View style={styles.rowBetween}>
                      <View style={styles.flex}>
                        <Text style={styles.repoName}>{repo.fullName}</Text>
                        <Text style={styles.repoMeta}>
                          {repo.visibility.toUpperCase()} · Role: {repo.userRole} · {repo.primaryLanguage ?? "Multi"} · ★ {repo.stars}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => void handleAnalyzeRepo(repo.id)}
                        disabled={isAnalyzing || !access.isLiveSyncAvailable}
                        style={[
                          styles.analyzeChip,
                          !access.isLiveSyncAvailable && styles.analyzeChipDisabled,
                        ]}
                      >
                        {isAnalyzing ? (
                          <ActivityIndicator size="small" color={weResumeColors.white} />
                        ) : (
                          <Text
                            style={[
                              styles.analyzeChipText,
                              !access.isLiveSyncAvailable && styles.analyzeChipTextDisabled,
                            ]}
                          >
                            {!access.isLiveSyncAvailable
                              ? "Reconnect to analyze"
                              : report
                                ? "Re-analyze"
                                : "Analyze code"}
                          </Text>
                        )}
                      </Pressable>
                    </View>

                    {repo.description ? (
                      <Text style={styles.repoMeta} numberOfLines={2}>
                        {repo.description}
                      </Text>
                    ) : null}

                    <View style={styles.toggleRow}>
                      <Pressable
                        onPress={() => void handleToggleFlag(repo.id, "includedInProfile", !repo.includedInProfile)}
                        disabled={togglingRepo}
                        style={[styles.toggleChip, repo.includedInProfile && styles.toggleChipActive]}
                      >
                        <Text
                          style={[styles.toggleText, repo.includedInProfile && styles.toggleTextActive]}
                        >
                          {repo.includedInProfile ? "In Profile ✓" : "Include Profile"}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void handleToggleFlag(repo.id, "includedInResume", !repo.includedInResume)}
                        disabled={togglingRepo}
                        style={[styles.toggleChip, repo.includedInResume && styles.toggleChipActive]}
                      >
                        <Text
                          style={[styles.toggleText, repo.includedInResume && styles.toggleTextActive]}
                        >
                          {repo.includedInResume ? "In Resume ✓" : "Include Resume"}
                        </Text>
                      </Pressable>
                      {report || savedFiles.length > 0 ? (
                        <Pressable onPress={() => setExpandedRepoId(isExpanded ? null : repo.id)}>
                          <Text style={styles.accentLink}>
                            {isExpanded ? "Hide report" : report ? "View report" : "View details"}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>

                    {isExpanded && (report || savedFiles.length > 0) ? (
                      <View style={styles.reportBox}>
                        {report ? (
                          <>
                            <Text style={styles.reportLine}>
                              Stack: {(report.technologies ?? []).join(", ") || "N/A"}
                            </Text>
                            <Text style={styles.reportLine}>
                              Contribution: {(report.userContribution ?? []).join("; ")}
                            </Text>
                            <Text style={styles.reportLine}>
                              Complexity: {report.complexityAssessment}
                            </Text>
                            {Array.isArray(report.resumeHighlights) && report.resumeHighlights.length > 0 ? (
                              <Text style={styles.reportHighlight}>
                                Resume highlight: {report.resumeHighlights[0]}
                              </Text>
                            ) : null}
                          </>
                        ) : null}
                        {savedFiles.length > 0 ? (
                          <Text style={styles.repoMeta}>
                            Saved files ({savedFiles.length}): {savedFiles.slice(0, 6).join(", ")}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })}

              {repos.length > 8 ? (
                <Pressable onPress={() => setShowAllRepos((v) => !v)} style={styles.showMoreBtn}>
                  <Text style={styles.accentLink}>
                    {showAllRepos ? "Show fewer repositories" : `Show all ${repos.length} cached repositories`}
                  </Text>
                </Pressable>
              ) : null}
            </>
          )}
        </WeResumeCard>
      ) : null}

      {lcDisplay ? (
        <WeResumeCard>
          <WeResumeEyebrow>LEETCODE PERFORMANCE ANALYTICS</WeResumeEyebrow>
          <Text style={styles.sectionTitle}>{leetCodeStat?.handle}</Text>
          <View style={styles.metricsRow}>
            {[
              { label: "Total Solved", raw: lcDisplay.totalSolved },
              { label: "Easy", raw: lcDisplay.easySolved },
              { label: "Medium", raw: lcDisplay.mediumSolved },
              { label: "Hard", raw: lcDisplay.hardSolved },
            ].map((item) => {
              const formatted = formatMetricTileValue(item.raw);
              return (
                <View key={item.label} style={styles.metricTile}>
                  <Text
                    style={[styles.metricValue, formatted.isUnavailable && styles.metricValueUnavailable]}
                    numberOfLines={1}
                  >
                    {formatted.text}
                  </Text>
                  <Text style={styles.metricLabel}>{item.label}</Text>
                </View>
              );
            })}
          </View>
          <Text style={styles.techSummary}>
            Contest rating: {lcDisplay.ratingText} · Ranking: {lcDisplay.rankingText}
          </Text>
        </WeResumeCard>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 14 },
  flex: { flex: 1 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 },
  refreshChipBtn: { flexShrink: 0, marginLeft: "auto", paddingVertical: 4 },
  cachedPill: {
    backgroundColor: weResumeColors.warningSoft,
    borderRadius: weResumeRadii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  cachedPillText: { fontFamily: weResumeFonts.semiBold, fontSize: 10.5, color: weResumeColors.warning },
  cachedBanner: {
    backgroundColor: weResumeColors.warningSoft,
    borderRadius: weResumeRadii.buttonSecondary,
    borderWidth: 1,
    borderColor: weResumeColors.border,
    padding: 12,
    gap: 6,
  },
  cachedBannerTitle: { fontFamily: weResumeFonts.semiBold, fontSize: 12, color: weResumeColors.textPrimary },
  cachedBannerText: { fontFamily: weResumeFonts.regular, fontSize: 11, color: weResumeColors.textSecondary, lineHeight: 16 },
  bannerActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 2 },
  reconnectButton: {
    backgroundColor: weResumeColors.accent,
    borderRadius: weResumeRadii.actionChip,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  reconnectButtonText: { fontFamily: weResumeFonts.semiBold, fontSize: 11, color: weResumeColors.white },
  projectsLinkBtn: { paddingVertical: 4 },
  showMoreBtn: { alignSelf: "flex-start", paddingVertical: 4 },
  sectionTitle: { fontFamily: weResumeFonts.semiBold, fontSize: 15, color: weResumeColors.textPrimary },
  accentLink: { fontFamily: weResumeFonts.semiBold, fontSize: 11.5, color: weResumeColors.accent },
  errorText: { fontFamily: weResumeFonts.medium, fontSize: 11, color: weResumeColors.danger },
  metricsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metricTile: {
    flexBasis: "47%",
    flexGrow: 1,
    minWidth: 118,
    backgroundColor: weResumeColors.surfaceSoftTint,
    borderRadius: weResumeRadii.buttonSecondary,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: "center",
    gap: 2,
  },
  metricValue: { fontFamily: weResumeFonts.semiBold, fontSize: 15, color: weResumeColors.textPrimary },
  metricValueUnavailable: {
    fontFamily: weResumeFonts.medium,
    fontSize: 12,
    color: weResumeColors.textSecondary,
  },
  metricLabel: { fontFamily: weResumeFonts.regular, fontSize: 10, color: weResumeColors.textSecondary },
  techSummary: { fontFamily: weResumeFonts.regular, fontSize: 11, color: weResumeColors.textSecondary, lineHeight: 16 },
  repoCard: {
    backgroundColor: weResumeColors.surfaceSoftTint,
    borderRadius: weResumeRadii.buttonSecondary,
    borderWidth: 1,
    borderColor: weResumeColors.borderSubtle,
    padding: 10,
    gap: 8,
  },
  repoName: { fontFamily: weResumeFonts.semiBold, fontSize: 12, color: weResumeColors.textPrimary },
  repoMeta: { fontFamily: weResumeFonts.regular, fontSize: 10, color: weResumeColors.textSecondary },
  analyzeChip: {
    backgroundColor: weResumeColors.accent,
    borderRadius: weResumeRadii.actionChip,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  analyzeChipDisabled: {
    backgroundColor: weResumeColors.surfaceRaised,
    borderWidth: 1,
    borderColor: weResumeColors.border,
  },
  analyzeChipText: { fontFamily: weResumeFonts.semiBold, fontSize: 10, color: weResumeColors.white },
  analyzeChipTextDisabled: { color: weResumeColors.textSecondary },
  toggleRow: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" },
  toggleChip: {
    backgroundColor: weResumeColors.surface,
    borderWidth: 1,
    borderColor: weResumeColors.border,
    borderRadius: weResumeRadii.actionChip,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  toggleChipActive: { backgroundColor: weResumeColors.successSoft, borderColor: weResumeColors.success },
  toggleText: { fontFamily: weResumeFonts.medium, fontSize: 10, color: weResumeColors.textSecondary },
  toggleTextActive: { color: weResumeColors.success },
  reportBox: {
    backgroundColor: weResumeColors.surface,
    borderRadius: weResumeRadii.actionChip,
    padding: 8,
    gap: 4,
  },
  reportLine: { fontFamily: weResumeFonts.regular, fontSize: 10.5, color: weResumeColors.textPrimary, lineHeight: 15 },
  reportHighlight: { fontFamily: weResumeFonts.medium, fontSize: 10.5, color: weResumeColors.success, lineHeight: 15 },
});
