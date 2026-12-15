import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { ApiServerModal } from "../../src/components/ApiServerModal";
import { PlatformMark, SecondaryButton } from "../../src/components/NovaButtons";
import { NovaCard, NovaEyebrow } from "../../src/components/NovaCard";
import { NovaScreen } from "../../src/components/NovaScreen";
import {
  hasStaleLiveConnectedAccount,
  invalidateGitHubDashboardQueries,
  mergeDashboardWithFallbackGuard,
  refreshDashboardIfInvalidated,
  refreshHomeDashboardSafely,
} from "../../src/lib/dashboardCacheSync";
import {
  formatCodingSnapshotDisplay,
  formatConnectedAccountStatusLabel,
  formatGitHubSnapshotDisplay,
  formatTimeAwareGreeting,
} from "../../src/lib/dashboardDisplay";
import { novaApi } from "../../src/services/apiClient";
import { novaColors, novaFonts, novaRadii } from "../../src/theme/tokens";

function formatTodayLabel(): string {
  return new Date()
    .toLocaleDateString("en-US", { weekday: "long", month: "long", day: "2-digit" })
    .toUpperCase();
}

export default function HomeDashboardScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [rubricOpen, setRubricOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const autoSyncedRef = useRef(false);
  const refreshLockRef = useRef<Promise<unknown> | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ["dashboard"],
    queryFn: async () => {
      const previous = queryClient.getQueryData<Record<string, any>>(["dashboard"]);
      const next = await novaApi.getDashboard();
      return mergeDashboardWithFallbackGuard(previous, next);
    },
  });

  useFocusEffect(
    useCallback(() => {
      refreshDashboardIfInvalidated(queryClient, refetch);
    }, [queryClient, refetch]),
  );

  useEffect(() => {
    if (autoSyncedRef.current || isLoading || !data) return;
    if (!hasStaleLiveConnectedAccount(data.connectedAccounts, 10)) {
      autoSyncedRef.current = true;
      return;
    }
    autoSyncedRef.current = true;
    void novaApi
      .syncAllAccounts(10)
      .then((res) => {
        if (res.syncedProviders.length > 0) {
          void invalidateGitHubDashboardQueries(queryClient);
        }
      })
      .catch(() => {});
  }, [data, isLoading, queryClient]);

  function handleRefreshDashboard() {
    return refreshHomeDashboardSafely({
      lockRef: refreshLockRef,
      queryClient,
      refetch,
      onStateChange: setManualRefreshing,
    });
  }

  if (isLoading && !data) {
    return (
      <NovaScreen scroll={false} contentStyle={styles.center}>
        <ActivityIndicator color={novaColors.accent} size="large" />
      </NovaScreen>
    );
  }

  if (!data) {
    return (
      <NovaScreen>
        <NovaCard>
          <Text style={styles.cardTitle}>Unable to load dashboard</Text>
          <Text style={styles.mutedText}>
            {error instanceof Error ? error.message : "Check your connection and try again."}
          </Text>
          <SecondaryButton title="Retry" onPress={() => void refetch()} />
          {__DEV__ ? (
            <SecondaryButton title="Developer Diagnostics" onPress={() => setServerModalOpen(true)} />
          ) : null}
        </NovaCard>
        <ApiServerModal
          visible={serverModalOpen}
          onClose={() => setServerModalOpen(false)}
          onSaved={() => void refetch()}
        />
      </NovaScreen>
    );
  }

  const readiness = data.readiness as {
    totalScore: number;
    summary: string;
    dimensions: Array<{ key: string; label: string; score: number; maxScore: number; explanation: string }>;
    missingEvidence: string[];
    disclaimer: string;
  };
  const accounts = (data.connectedAccounts as Array<Record<string, any>>) ?? [];
  const connectedOnly = accounts.filter(
    (a) => a.status === "connected" || a.status === "needs_attention",
  );
  const nextAction = data.nextBestAction as {
    title: string;
    description: string;
    route: string;
    ctaLabel: string;
  };

  const codingSnapshot = formatCodingSnapshotDisplay(data.snapshot);
  const githubSnapshot = formatGitHubSnapshotDisplay(data.snapshot);

  return (
    <NovaScreen refreshing={isRefetching || manualRefreshing} onRefresh={() => void handleRefreshDashboard()}>
      {isError ? (
        <NovaCard>
          <Text style={styles.mutedText}>
            Showing your last verified dashboard snapshot. Pull to refresh when back online.
          </Text>
        </NovaCard>
      ) : null}
      {/* Greeting header */}
      <View style={styles.greetingRow}>
        <View style={styles.greetingCopy}>
          <Text style={styles.dateLabel}>{formatTodayLabel()}</Text>
          <Text style={styles.greetingText}>{formatTimeAwareGreeting(data.greeting.firstName)}</Text>
        </View>
        <Pressable
          accessibilityLabel="Open profile"
          onPress={() => router.push("/(tabs)/profile")}
        >
          {data.greeting.avatarUrl ? (
            <Image source={{ uri: data.greeting.avatarUrl }} style={styles.avatar} />
          ) : (
            <View style={styles.avatarFallback}>
              <Text style={styles.avatarInitial}>
                {(data.greeting.firstName || "N").charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
        </Pressable>
      </View>

      {/* Career readiness score card */}
      <Pressable onPress={() => setRubricOpen(true)}>
        <NovaCard>
          <View style={styles.rowBetween}>
            <NovaEyebrow>CAREER READINESS</NovaEyebrow>
            <Text style={styles.accentLink}>Score rubric →</Text>
          </View>
          <View style={styles.scoreRow}>
            <Text style={styles.scoreBig}>{readiness.totalScore}</Text>
            <Text style={styles.scoreOutOf}>/100</Text>
          </View>
          <Text style={styles.scoreSummary}>{readiness.summary}</Text>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.max(4, Math.min(100, readiness.totalScore))}%` },
              ]}
            />
          </View>
          <Text style={styles.mutedText}>
            Target: {data.targetRole} · Tap to view verified breakdown
          </Text>
        </NovaCard>
      </Pressable>

      {/* Snapshot heading + Metric pair */}
      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>Your snapshot</Text>
        <Pressable onPress={() => router.push("/profile-details")}>
          <Text style={styles.accentLink}>See all  →</Text>
        </Pressable>
      </View>

      <View style={styles.metricPair}>
        <NovaCard style={styles.metricCard}>
          <NovaEyebrow>GITHUB</NovaEyebrow>
          <Text
            style={[
              styles.metricValue,
              githubSnapshot.displayValue === "Unavailable" && styles.metricValueUnavailable,
            ]}
            numberOfLines={1}
          >
            {githubSnapshot.displayValue}
          </Text>
          <Text style={styles.mutedText}>{githubSnapshot.subtitle}</Text>
        </NovaCard>
        <NovaCard style={styles.metricCard}>
          <NovaEyebrow>{data.snapshot.codingProblemsLabel}</NovaEyebrow>
          <Text
            style={[
              styles.metricValue,
              !codingSnapshot.isAvailable && styles.metricValueUnavailable,
            ]}
            numberOfLines={1}
          >
            {codingSnapshot.displayValue}
          </Text>
          <Text style={styles.mutedText}>{codingSnapshot.subtitle}</Text>
        </NovaCard>
      </View>

      {/* Quick navigation shortcuts to Growth Map & ATS Analyzer */}
      <View style={styles.quickRow}>
        <Pressable style={styles.quickCard} onPress={() => router.push("/insights")}>
          <Text style={styles.quickTitle}>Growth map</Text>
          <Text style={styles.quickSub}>Skill gaps & roadmap →</Text>
        </Pressable>
        <Pressable style={styles.quickCard} onPress={() => router.push("/ats")}>
          <Text style={styles.quickTitle}>ATS check</Text>
          <Text style={styles.quickSub}>Compare to job post →</Text>
        </Pressable>
      </View>

      {/* Connected platforms */}
      <NovaCard>
        <Text style={styles.cardTitle}>Connected accounts</Text>
        {connectedOnly.length === 0 ? (
          <Text style={styles.mutedText}>
            No platforms connected yet. Connect GitHub or a coding platform to verify your activity.
          </Text>
        ) : (
          connectedOnly.slice(0, 3).map((acc) => {
            const statusInfo = formatConnectedAccountStatusLabel(acc);
            return (
              <Pressable
                key={acc.id}
                onPress={() => router.push(statusInfo.needsAttention ? "/integrations" : "/(tabs)/profile")}
                style={styles.accountRow}
              >
                <PlatformMark provider={acc.provider} size={34} />
                <View style={styles.accountInfo}>
                  <Text style={styles.accountName}>
                    {acc.provider.charAt(0).toUpperCase() + acc.provider.slice(1)}
                  </Text>
                  <Text style={styles.mutedText}>
                    {acc.usernameOrUrl ? `${acc.usernameOrUrl} · ` : ""}
                    {acc.lastSyncedAt ? "synced recently" : "linked"}
                  </Text>
                </View>
                <Text style={statusInfo.needsAttention ? styles.statusWarning : styles.statusConnected}>
                  {statusInfo.label}
                </Text>
              </Pressable>
            );
          })
        )}
        <Pressable onPress={() => router.push("/integrations")}>
          <Text style={styles.accentAction}>+ Connect another platform</Text>
        </Pressable>
      </NovaCard>

      {/* Next best action */}
      <NovaCard>
        <Text style={styles.cardTitle}>{nextAction.title}</Text>
        <Text style={styles.mutedText}>{nextAction.description}</Text>
        <SecondaryButton
          title={nextAction.ctaLabel}
          onPress={() => router.push(nextAction.route as never)}
        />
      </NovaCard>

      {/* Readiness Rubric Modal */}
      <Modal visible={rubricOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Career Readiness Rubric</Text>
              <Pressable onPress={() => setRubricOpen(false)}>
                <Text style={styles.accentLink}>Close</Text>
              </Pressable>
            </View>
            <Text style={styles.mutedText}>{readiness.disclaimer}</Text>
            {readiness.dimensions.map((d) => (
              <View key={d.key} style={styles.dimItem}>
                <View style={styles.rowBetween}>
                  <Text style={styles.accountName}>{d.label}</Text>
                  <Text style={styles.statusConnected}>
                    {d.score}/{d.maxScore}
                  </Text>
                </View>
                <Text style={styles.mutedText}>{d.explanation}</Text>
              </View>
            ))}
            {readiness.missingEvidence.length > 0 ? (
              <View style={styles.missingBox}>
                <Text style={styles.accountName}>How to improve</Text>
                {readiness.missingEvidence.map((item, idx) => (
                  <Text key={idx} style={styles.mutedText}>
                    • {item}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </NovaScreen>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  greetingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  greetingCopy: {
    flex: 1,
    gap: 2,
  },
  dateLabel: {
    fontFamily: novaFonts.semiBold,
    fontSize: 9.5,
    color: novaColors.textSecondary,
    letterSpacing: 0.5,
  },
  greetingText: {
    fontFamily: novaFonts.semiBold,
    fontSize: 24,
    lineHeight: 30,
    color: novaColors.textPrimary,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  avatarFallback: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: novaColors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    fontFamily: novaFonts.bold,
    fontSize: 15,
    color: novaColors.white,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  scoreRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 5,
  },
  scoreBig: {
    fontFamily: novaFonts.semiBold,
    fontSize: 40,
    lineHeight: 46,
    color: novaColors.textPrimary,
  },
  scoreOutOf: {
    fontFamily: novaFonts.regular,
    fontSize: 13,
    color: novaColors.textSecondary,
    marginBottom: 8,
  },
  scoreSummary: {
    fontFamily: novaFonts.medium,
    fontSize: 11.5,
    color: novaColors.success,
  },
  progressTrack: {
    height: 6,
    borderRadius: 4,
    backgroundColor: novaColors.surfaceRaised,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 4,
    backgroundColor: novaColors.success,
  },
  sectionTitle: {
    fontFamily: novaFonts.semiBold,
    fontSize: 15,
    color: novaColors.textPrimary,
  },
  accentLink: {
    fontFamily: novaFonts.medium,
    fontSize: 11.5,
    color: novaColors.accent,
  },
  metricPair: {
    flexDirection: "row",
    gap: 10,
  },
  metricCard: {
    flex: 1,
  },
  metricValue: {
    fontFamily: novaFonts.semiBold,
    fontSize: 24,
    color: novaColors.textPrimary,
  },
  metricValueUnavailable: {
    fontSize: 16,
    lineHeight: 28,
    color: novaColors.textSecondary,
  },
  quickRow: {
    flexDirection: "row",
    gap: 10,
  },
  quickCard: {
    flex: 1,
    backgroundColor: novaColors.surfaceRaised,
    borderRadius: novaRadii.card,
    padding: 14,
    gap: 3,
  },
  quickTitle: {
    fontFamily: novaFonts.semiBold,
    fontSize: 13,
    color: novaColors.textPrimary,
  },
  quickSub: {
    fontFamily: novaFonts.medium,
    fontSize: 10.5,
    color: novaColors.accent,
  },
  cardTitle: {
    fontFamily: novaFonts.semiBold,
    fontSize: 14.5,
    color: novaColors.textPrimary,
  },
  mutedText: {
    fontFamily: novaFonts.regular,
    fontSize: 11,
    lineHeight: 16,
    color: novaColors.textSecondary,
  },
  accountRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 4,
  },
  accountInfo: {
    flex: 1,
  },
  accountName: {
    fontFamily: novaFonts.semiBold,
    fontSize: 13,
    color: novaColors.textPrimary,
  },
  statusConnected: {
    fontFamily: novaFonts.medium,
    fontSize: 11,
    color: novaColors.success,
  },
  statusWarning: {
    fontFamily: novaFonts.semiBold,
    fontSize: 11,
    color: novaColors.danger,
  },
  accentAction: {
    fontFamily: novaFonts.semiBold,
    fontSize: 11.5,
    color: novaColors.accent,
    paddingTop: 2,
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
    maxHeight: "85%",
  },
  dimItem: {
    borderBottomColor: novaColors.borderSubtle,
    borderBottomWidth: 1,
    paddingBottom: 8,
    gap: 2,
  },
  missingBox: {
    backgroundColor: novaColors.surfaceSoftTint,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
});
