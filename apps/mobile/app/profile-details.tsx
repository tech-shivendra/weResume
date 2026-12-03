import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { NovaCard, NovaEyebrow, NovaHeadline, NovaSubtitle } from "../src/components/NovaCard";
import { NovaScreen } from "../src/components/NovaScreen";
import { novaApi } from "../src/services/apiClient";
import { novaColors, novaFonts } from "../src/theme/tokens";

export default function ProfileDetailsScreen() {
  const router = useRouter();
  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["career-profile"],
    queryFn: novaApi.getCareerProfile,
  });

  if (isLoading || !data) {
    return (
      <NovaScreen scroll={false} contentStyle={styles.center}>
        <ActivityIndicator color={novaColors.accent} size="large" />
      </NovaScreen>
    );
  }

  const projects = (data.projects as Array<Record<string, any>>) ?? [];
  const skills = (data.skills as Array<Record<string, any>>) ?? [];
  const experiences = (data.experiences as Array<Record<string, any>>) ?? [];
  const codingStats = (data.codingStats as Array<Record<string, any>>) ?? [];
  const evidence = (data.evidenceSources as Array<Record<string, any>>) ?? [];

  return (
    <NovaScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Pressable onPress={() => router.back()}>
        <Text style={styles.accentLink}>‹  Back</Text>
      </Pressable>

      <NovaHeadline>Unified career evidence</NovaHeadline>
      <NovaSubtitle>Every claim keeps its source platform and verification status.</NovaSubtitle>

      <NovaCard>
        <NovaEyebrow>{`PROJECTS (${projects.length})`}</NovaEyebrow>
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
      </NovaCard>

      <NovaCard>
        <NovaEyebrow>{`SKILLS (${skills.length})`}</NovaEyebrow>
        {skills.length === 0 ? (
          <Text style={styles.mutedText}>No skills recorded yet.</Text>
        ) : (
          skills.map((s) => (
            <Text key={s.id} style={styles.itemTitle}>
              {s.name} · {s.level} ({s.provenance})
            </Text>
          ))
        )}
      </NovaCard>

      <NovaCard>
        <NovaEyebrow>{`EXPERIENCE (${experiences.length})`}</NovaEyebrow>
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
      </NovaCard>

      <NovaCard>
        <NovaEyebrow>{`CODING STATS (${codingStats.length})`}</NovaEyebrow>
        {codingStats.length === 0 ? (
          <Text style={styles.mutedText}>No coding statistics synced yet.</Text>
        ) : (
          codingStats.map((c) => (
            <Text key={c.id} style={styles.mutedText}>
              {c.provider.toUpperCase()} ({c.handle}): {JSON.stringify(c.metrics)}
            </Text>
          ))
        )}
      </NovaCard>

      <NovaCard>
        <NovaEyebrow>{`PROVENANCE AUDIT (${evidence.length})`}</NovaEyebrow>
        {evidence.slice(0, 8).map((ev) => (
          <Text key={ev.id} style={styles.mutedText}>
            • {ev.entityType} via {ev.provider} ({ev.confidenceStatus})
          </Text>
        ))}
      </NovaCard>
    </NovaScreen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  accentLink: { fontFamily: novaFonts.medium, fontSize: 12, color: novaColors.accent },
  item: { gap: 2, paddingBottom: 6, borderBottomColor: novaColors.borderSubtle, borderBottomWidth: 1 },
  itemTitle: { fontFamily: novaFonts.semiBold, fontSize: 12.5, color: novaColors.textPrimary },
  badge: { fontFamily: novaFonts.medium, fontSize: 10.5, color: novaColors.success },
  mutedText: { fontFamily: novaFonts.regular, fontSize: 11, lineHeight: 16, color: novaColors.textSecondary },
});
