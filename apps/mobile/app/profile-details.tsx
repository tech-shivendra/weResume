import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { WeResumeCard, WeResumeEyebrow, WeResumeHeadline, WeResumeSubtitle } from "../src/components/WeResumeCard";
import { WeResumeScreen } from "../src/components/WeResumeScreen";
import { weResumeApi } from "../src/services/apiClient";
import { weResumeColors, weResumeFonts } from "../src/theme/tokens";

export default function ProfileDetailsScreen() {
  const router = useRouter();
  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["career-profile"],
    queryFn: weResumeApi.getCareerProfile,
  });

  if (isLoading || !data) {
    return (
      <WeResumeScreen scroll={false} contentStyle={styles.center}>
        <ActivityIndicator color={weResumeColors.accent} size="large" />
      </WeResumeScreen>
    );
  }

  const projects = (data.projects as Array<Record<string, any>>) ?? [];
  const skills = (data.skills as Array<Record<string, any>>) ?? [];
  const experiences = (data.experiences as Array<Record<string, any>>) ?? [];
  const codingStats = (data.codingStats as Array<Record<string, any>>) ?? [];
  const evidence = (data.evidenceSources as Array<Record<string, any>>) ?? [];

  return (
    <WeResumeScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Pressable onPress={() => router.back()}>
        <Text style={styles.accentLink}>‹  Back</Text>
      </Pressable>

      <WeResumeHeadline>Unified career evidence</WeResumeHeadline>
      <WeResumeSubtitle>Every claim keeps its source platform and verification status.</WeResumeSubtitle>

      <WeResumeCard>
        <WeResumeEyebrow>{`PROJECTS (${projects.length})`}</WeResumeEyebrow>
        {projects.length === 0 ? (
          <Text style={styles.mutedText}>No projects recorded yet.</Text>
        ) : (
          projects.map((p) => (
            <View key={p.id} style={styles.item}>
              <Text style={styles.itemTitle}>
                {p.title} · <Text style={styles.badge}>{p.provenance}</Text>
              </Text>
              <Text style={styles.mutedText}>{p.description}</Text>
            </View>
          ))
        )}
      </WeResumeCard>

      <WeResumeCard>
        <WeResumeEyebrow>{`SKILLS (${skills.length})`}</WeResumeEyebrow>
        {skills.length === 0 ? (
          <Text style={styles.mutedText}>No skills recorded yet.</Text>
        ) : (
          skills.map((s) => (
            <Text key={s.id} style={styles.itemTitle}>
              {s.name} · {s.level} ({s.provenance})
            </Text>
          ))
        )}
      </WeResumeCard>

      <WeResumeCard>
        <WeResumeEyebrow>{`EXPERIENCE (${experiences.length})`}</WeResumeEyebrow>
        {experiences.length === 0 ? (
          <Text style={styles.mutedText}>No work or internship experience added yet.</Text>
        ) : (
          experiences.map((e) => (
            <View key={e.id} style={styles.item}>
              <Text style={styles.itemTitle}>{`${e.title} · ${e.company}`}</Text>
              <Text style={styles.mutedText}>{e.description}</Text>
            </View>
          ))
        )}
      </WeResumeCard>

      <WeResumeCard>
        <WeResumeEyebrow>{`CODING STATS (${codingStats.length})`}</WeResumeEyebrow>
        {codingStats.length === 0 ? (
          <Text style={styles.mutedText}>No coding statistics synced yet.</Text>
        ) : (
          codingStats.map((c) => (
            <Text key={c.id} style={styles.mutedText}>
              {c.provider.toUpperCase()} ({c.handle}): {JSON.stringify(c.metrics)}
            </Text>
          ))
        )}
      </WeResumeCard>

      <WeResumeCard>
        <WeResumeEyebrow>{`PROVENANCE AUDIT (${evidence.length})`}</WeResumeEyebrow>
        {evidence.slice(0, 8).map((ev) => (
          <Text key={ev.id} style={styles.mutedText}>
            • {ev.entityType} via {ev.provider} ({ev.confidenceStatus})
          </Text>
        ))}
      </WeResumeCard>
    </WeResumeScreen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  accentLink: { fontFamily: weResumeFonts.medium, fontSize: 12, color: weResumeColors.accent },
  item: { gap: 2, paddingBottom: 6, borderBottomColor: weResumeColors.borderSubtle, borderBottomWidth: 1 },
  itemTitle: { fontFamily: weResumeFonts.semiBold, fontSize: 12.5, color: weResumeColors.textPrimary },
  badge: { fontFamily: weResumeFonts.medium, fontSize: 10.5, color: weResumeColors.success },
  mutedText: { fontFamily: weResumeFonts.regular, fontSize: 11, lineHeight: 16, color: weResumeColors.textSecondary },
});
