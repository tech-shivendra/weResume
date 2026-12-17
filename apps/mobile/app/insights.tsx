import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { PrimaryButton, SecondaryButton } from "../src/components/WeResumeButtons";
import { WeResumeCard, WeResumeHeadline, WeResumeSubtitle } from "../src/components/WeResumeCard";
import { WeResumeScreen } from "../src/components/WeResumeScreen";
import { runGuardedUiAction } from "../src/lib/uiError";
import { weResumeApi } from "../src/services/apiClient";
import { weResumeColors, weResumeFonts } from "../src/theme/tokens";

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
    queryFn: weResumeApi.getInsights,
  });

  async function handleGeneratePlan(planType: "7_day" | "30_day" | "interview") {
    await runGuardedUiAction({
      lockRef: planLockRef,
      setBusy: setGenerating,
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not generate a roadmap right now. Please try again.",
      action: async () => {
        await weResumeApi.generateRoadmap(planType);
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
        await weResumeApi.toggleRoadmapTask(taskId, !completed);
        await queryClient.invalidateQueries({ queryKey: ["insights"] });
      },
    });
  }

  if (isLoading || !data) {
    return (
      <WeResumeScreen scroll={false} contentStyle={styles.center}>
        <ActivityIndicator color={weResumeColors.accent} size="large" />
      </WeResumeScreen>
    );
  }

  const skillGaps = (data.skillGaps as Array<Record<string, any>>) ?? [];
  const roadmaps = (data.roadmaps as Array<Record<string, any>>) ?? [];
  const portfolio = data.portfolioBuilder as { title: string; subtitle: string; label: string };

  return (
    <WeResumeScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Pressable onPress={() => router.back()}>
        <Text style={styles.accentLink}>‹  Back</Text>
      </Pressable>

      <WeResumeHeadline>Your growth map</WeResumeHeadline>
      <WeResumeSubtitle>Evidence-backed insights for your target role.</WeResumeSubtitle>

      {/* Skill profile card matching Figma 1:162 */}
      <WeResumeCard>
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
      </WeResumeCard>

      {/* Recommended next step */}
      <WeResumeCard>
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
      </WeResumeCard>

      {/* Active Roadmaps */}
      {roadmaps.slice(0, 2).map((map) => (
        <WeResumeCard key={map.id}>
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
        </WeResumeCard>
      ))}

      {/* AI Career Agent bridge */}
      <WeResumeCard>
        <Text style={styles.cardTitle}>Ask about your next move</Text>
        <Text style={styles.mutedText}>
          What am I missing for a {data.targetRole} role?
        </Text>
        <PrimaryButton
          title="Ask Career Copilot"
          onPress={() => router.push("/(tabs)/agent")}
        />
      </WeResumeCard>

      {/* Portfolio Maker — strictly COMING SOON per PRD 5.12 */}
      <WeResumeCard>
        <Text style={styles.cardTitle}>{portfolio.title}</Text>
        <Text style={styles.mutedText}>{portfolio.subtitle}</Text>
        <Text style={styles.comingSoon}>{portfolio.label}</Text>
      </WeResumeCard>
    </WeResumeScreen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  accentLink: { fontFamily: weResumeFonts.medium, fontSize: 12, color: weResumeColors.accent },
  cardTitle: { fontFamily: weResumeFonts.semiBold, fontSize: 14, color: weResumeColors.textPrimary },
  mutedText: { fontFamily: weResumeFonts.regular, fontSize: 11, lineHeight: 16, color: weResumeColors.textSecondary },
  skillRow: { gap: 1, paddingVertical: 2 },
  skillName: { fontFamily: weResumeFonts.medium, fontSize: 12.5, color: weResumeColors.textPrimary },
  skillEvidence: { fontFamily: weResumeFonts.regular, fontSize: 10.5 },
  statusStrong: { color: weResumeColors.success },
  statusDeveloping: { color: weResumeColors.accent },
  statusMissing: { color: weResumeColors.textSecondary },
  btnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  taskRow: { flexDirection: "row", gap: 10, paddingVertical: 5, borderTopColor: weResumeColors.borderSubtle, borderTopWidth: 1 },
  taskNum: { fontFamily: weResumeFonts.semiBold, fontSize: 12, color: weResumeColors.accent, width: 22 },
  taskCopy: { flex: 1, gap: 2 },
  completedText: { textDecorationLine: "line-through", color: weResumeColors.textSecondary },
  comingSoon: { fontFamily: weResumeFonts.semiBold, fontSize: 10, letterSpacing: 0.7, color: weResumeColors.accent },
  errorText: { fontFamily: weResumeFonts.medium, fontSize: 11.5, color: weResumeColors.danger },
});
