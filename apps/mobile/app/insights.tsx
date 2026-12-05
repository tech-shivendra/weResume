import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { PrimaryButton, SecondaryButton } from "../src/components/NovaButtons";
import { NovaCard, NovaHeadline, NovaSubtitle } from "../src/components/NovaCard";
import { NovaScreen } from "../src/components/NovaScreen";
import { runGuardedUiAction } from "../src/lib/uiError";
import { novaApi } from "../src/services/apiClient";
import { novaColors, novaFonts } from "../src/theme/tokens";

export default function CareerInsightsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [generating, setGenerating] = useState(false);
  const [togglingTask, setTogglingTask] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const planLockRef = useRef(false);
  const taskLockRef = useRef(false);

  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["insights"],
    queryFn: novaApi.getInsights,
  });

  async function handleGeneratePlan(planType: "7_day" | "30_day" | "interview") {
    await runGuardedUiAction({
      lockRef: planLockRef,
      setBusy: setGenerating,
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not generate a roadmap right now. Please try again.",
      action: async () => {
        await novaApi.generateRoadmap(planType);
        await queryClient.invalidateQueries({ queryKey: ["insights"] });
      },
    });
  }

  async function handleToggleTask(taskId: string, completed: boolean) {
    await runGuardedUiAction({
      lockRef: taskLockRef,
      setBusy: setTogglingTask,
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not update roadmap task right now.",
      action: async () => {
        await novaApi.toggleRoadmapTask(taskId, !completed);
        await queryClient.invalidateQueries({ queryKey: ["insights"] });
      },
    });
  }

  if (isLoading || !data) {
    return (
      <NovaScreen scroll={false} contentStyle={styles.center}>
        <ActivityIndicator color={novaColors.accent} size="large" />
      </NovaScreen>
    );
  }

  const skillGaps = (data.skillGaps as Array<Record<string, any>>) ?? [];
  const roadmaps = (data.roadmaps as Array<Record<string, any>>) ?? [];
  const portfolio = data.portfolioBuilder as { title: string; subtitle: string; label: string };

  return (
    <NovaScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Pressable onPress={() => router.back()}>
        <Text style={styles.accentLink}>‹  Back</Text>
      </Pressable>

      <NovaHeadline>Your growth map</NovaHeadline>
      <NovaSubtitle>Evidence-backed insights for your target role.</NovaSubtitle>

      {/* Skill profile card matching Figma 1:162 */}
      <NovaCard>
        <Text style={styles.cardTitle}>{data.targetRole}</Text>
        {skillGaps.slice(0, 6).map((item) => (
          <View key={item.skill} style={styles.skillRow}>
            <Text style={styles.skillName}>{item.skill}</Text>
            <Text
              style={[
                styles.skillEvidence,
                item.status === "strong"
                  ? styles.statusStrong
                  : item.status === "developing"
                    ? styles.statusDeveloping
                    : styles.statusMissing,
              ]}
            >
              {item.evidenceSummary}
            </Text>
          </View>
        ))}
      </NovaCard>

      {/* Recommended next step */}
      <NovaCard>
        <Text style={styles.cardTitle}>{data.recommendedProject.title}</Text>
        <Text style={styles.mutedText}>{data.recommendedProject.description}</Text>
        {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
        <View style={styles.btnRow}>
          <SecondaryButton
            title="7-day sprint"
            onPress={() => void handleGeneratePlan("7_day")}
            loading={generating}
          />
          <SecondaryButton
            title="30-day roadmap"
            onPress={() => void handleGeneratePlan("30_day")}
            loading={generating}
          />
          <SecondaryButton
            title="Interview prep"
            onPress={() => void handleGeneratePlan("interview")}
            loading={generating}
          />
        </View>
      </NovaCard>

      {/* Active Roadmaps */}
      {roadmaps.slice(0, 2).map((map) => (
        <NovaCard key={map.id}>
          <Text style={styles.cardTitle}>{map.title}</Text>
          {(map.tasks as Array<Record<string, any>>).map((t) => (
            <Pressable
              key={t.id}
              onPress={() => void handleToggleTask(t.id, t.completed)}
              disabled={togglingTask}
              style={styles.taskRow}
            >
              <Text style={styles.taskNum}>
                {t.completed ? "✓" : String(t.sortOrder).padStart(2, "0")}
              </Text>
              <View style={styles.taskCopy}>
                <Text style={[styles.skillName, t.completed && styles.completedText]}>{t.title}</Text>
                <Text style={styles.mutedText}>{t.description}</Text>
              </View>
            </Pressable>
          ))}
        </NovaCard>
      ))}

      {/* AI Career Agent bridge */}
      <NovaCard>
        <Text style={styles.cardTitle}>Ask about your next move</Text>
        <Text style={styles.mutedText}>
          What am I missing for a {data.targetRole} role?
        </Text>
        <PrimaryButton
          title="Ask Career Copilot"
          onPress={() => router.push("/(tabs)/agent")}
        />
      </NovaCard>

      {/* Portfolio Maker — strictly COMING SOON per PRD 5.12 */}
      <NovaCard>
        <Text style={styles.cardTitle}>{portfolio.title}</Text>
        <Text style={styles.mutedText}>{portfolio.subtitle}</Text>
        <Text style={styles.comingSoon}>{portfolio.label}</Text>
      </NovaCard>
    </NovaScreen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  accentLink: { fontFamily: novaFonts.medium, fontSize: 12, color: novaColors.accent },
  cardTitle: { fontFamily: novaFonts.semiBold, fontSize: 14, color: novaColors.textPrimary },
  mutedText: { fontFamily: novaFonts.regular, fontSize: 11, lineHeight: 16, color: novaColors.textSecondary },
  skillRow: { gap: 1, paddingVertical: 2 },
  skillName: { fontFamily: novaFonts.medium, fontSize: 12.5, color: novaColors.textPrimary },
  skillEvidence: { fontFamily: novaFonts.regular, fontSize: 10.5 },
  statusStrong: { color: novaColors.success },
  statusDeveloping: { color: novaColors.accent },
  statusMissing: { color: novaColors.textSecondary },
  btnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  taskRow: { flexDirection: "row", gap: 10, paddingVertical: 5, borderTopColor: novaColors.borderSubtle, borderTopWidth: 1 },
  taskNum: { fontFamily: novaFonts.semiBold, fontSize: 12, color: novaColors.accent, width: 22 },
  taskCopy: { flex: 1, gap: 2 },
  completedText: { textDecorationLine: "line-through", color: novaColors.textSecondary },
  comingSoon: { fontFamily: novaFonts.semiBold, fontSize: 10, letterSpacing: 0.7, color: novaColors.accent },
  errorText: { fontFamily: novaFonts.medium, fontSize: 11.5, color: novaColors.danger },
});
