import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { PrimaryButton, SecondaryButton } from "../src/components/NovaButtons";
import { NovaCard, NovaEyebrow, NovaHeadline, NovaSubtitle } from "../src/components/NovaCard";
import { NovaScreen } from "../src/components/NovaScreen";
import { runGuardedUiAction } from "../src/lib/uiError";
import { ApiError, novaApi } from "../src/services/apiClient";
import { novaColors, novaFonts, novaRadii } from "../src/theme/tokens";

export default function AtsAnalyzerScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ jd?: string; title?: string }>();

  const [jobTitle, setJobTitle] = useState(params.title ?? "");
  const [jobDescription, setJobDescription] = useState(params.jd ?? "");
  const [pickedPdfName, setPickedPdfName] = useState<string | null>(null);
  const [pickedPdfUri, setPickedPdfUri] = useState<string | null>(null);
  const [pickedPdfMimeType, setPickedPdfMimeType] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<Record<string, any> | null>(null);
  const analyzeLockRef = useRef(false);

  const resumesQuery = useQuery({
    queryKey: ["resumes"],
    queryFn: novaApi.getResumes,
  });

  const activeResume = resumesQuery.data?.resumes?.[0] ?? null;

  async function handlePickPdf() {
    const res = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true });
    if (!res.canceled && res.assets[0]) {
      setPickedPdfName(res.assets[0].name);
      setPickedPdfUri(res.assets[0].uri);
      setPickedPdfMimeType(res.assets[0].mimeType ?? null);
    }
  }

  async function handleAnalyze() {
    setErrorMsg(null);
    if (jobDescription.trim().length < 30) {
      setErrorMsg("Paste at least a short job description (30+ characters).");
      return;
    }

    await runGuardedUiAction({
      lockRef: analyzeLockRef,
      setBusy: setLoading,
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not run ATS analysis right now.",
      action: async () => {
        const res =
          pickedPdfUri && pickedPdfName
            ? await novaApi.analyzeAtsPdf({
                fileUri: pickedPdfUri,
                fileName: pickedPdfName,
                mimeType: pickedPdfMimeType,
                jobTitle: jobTitle.trim() || undefined,
                jobDescription: jobDescription.trim(),
              })
            : await novaApi.analyzeAts({
                resumeVersionId: activeResume?.activeVersion?.id,
                jobTitle: jobTitle.trim() || undefined,
                jobDescription: jobDescription.trim(),
              });

        if (!res?.analysis || typeof res.analysis !== "object") {
          throw new ApiError(502, "Server returned an incomplete ATS analysis response.", "INVALID_RESPONSE");
        }
        setAnalysis(res.analysis);
        await queryClient.invalidateQueries({ queryKey: ["ats-history"] });
      },
    });
  }

  async function handleApplyDraft() {
    if (!activeResume?.activeVersion || !analysis?.result?.recommendations?.length) return;
    await runGuardedUiAction({
      lockRef: analyzeLockRef,
      setBusy: setLoading,
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not save draft resume version.",
      action: async () => {
        const nextContent = structuredClone(activeResume.activeVersion.content);
        const rec = analysis.result.recommendations[0];
        if (rec?.suggestedBullet) {
          nextContent.summary = `${nextContent.summary} ${rec.suggestedBullet}`.trim();
        }
        await novaApi.createResumeVersion(activeResume.id, {
          changeSummary: `ATS draft improvement for ${jobTitle || "target JD"}`,
          content: nextContent,
          approvalState: "draft",
        });
        await queryClient.invalidateQueries({ queryKey: ["resumes"] });
        router.push(`/resume-preview?resumeId=${activeResume.id}`);
      },
    });
  }

  const res = analysis?.result as Record<string, any> | undefined;

  return (
    <NovaScreen>
      <Pressable onPress={() => router.back()}>
        <Text style={styles.accentLink}>‹  Back</Text>
      </Pressable>

      <NovaHeadline>ATS resume check</NovaHeadline>
      <NovaSubtitle>Understand how your resume aligns with a specific role.</NovaSubtitle>

      <NovaCard>
        <NovaEyebrow>INPUTS</NovaEyebrow>
        <Text style={styles.mutedText}>
          Source:{" "}
          {pickedPdfName
            ? `Uploaded PDF (${pickedPdfName})`
            : activeResume?.activeVersion
              ? `${activeResume.title} · v${activeVersionLabel(activeResume.activeVersion.versionNumber)}`
              : "Generate a resume or upload a PDF"}
        </Text>
        <SecondaryButton title={pickedPdfName ? "Change PDF" : "Upload PDF instead"} onPress={handlePickPdf} />
        <TextInput
          value={jobTitle}
          onChangeText={setJobTitle}
          placeholder="Target job title (e.g. Frontend Intern)"
          placeholderTextColor={novaColors.textMuted}
          style={styles.input}
        />
        <TextInput
          value={jobDescription}
          onChangeText={setJobDescription}
          placeholder="Paste the job description here..."
          placeholderTextColor={novaColors.textMuted}
          multiline
          numberOfLines={5}
          style={[styles.input, styles.textArea]}
        />
        {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
        <PrimaryButton title="Analyze alignment" onPress={handleAnalyze} loading={loading} />
      </NovaCard>

      {res ? (
        <>
          <NovaCard>
            <NovaEyebrow>{`ANALYSIS · ${(analysis?.jobTitle || "TARGET ROLE").toUpperCase()}`}</NovaEyebrow>
            <View style={styles.scoreRow}>
              <Text style={styles.scoreNum}>{analysis?.overallScore}</Text>
              <Text style={styles.scoreMax}>/100</Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.min(100, analysis?.overallScore ?? 0)}%` }]} />
            </View>
            <Text style={styles.disclaimer}>{res.disclaimer}</Text>
          </NovaCard>

          <NovaCard>
            <Text style={styles.cardTitle}>Score breakdown</Text>
            {Object.entries(res.categories ?? {}).map(([key, val]: [string, any]) => (
              <View key={key} style={styles.catRow}>
                <Text style={styles.catLabel}>{formatCatName(key)}</Text>
                <Text style={val.score >= 80 ? styles.goodText : styles.warnText}>
                  {val.score}%  ·  {val.label}
                </Text>
                <Text style={styles.mutedText}>{val.reason}</Text>
              </View>
            ))}
          </NovaCard>

          <NovaCard>
            <Text style={styles.cardTitle}>Missing or weak evidence</Text>
            {(res.missingSkills ?? []).length === 0 ? (
              <Text style={styles.mutedText}>No major keyword gaps found in this description.</Text>
            ) : (
              <Text style={styles.mutedText}>
                Missing keywords: {(res.missingSkills as string[]).join(", ")}
              </Text>
            )}
            {(res.recommendations ?? []).map((r: any, idx: number) => (
              <View key={idx} style={styles.recItem}>
                <Text style={styles.catLabel}>{r.title}</Text>
                <Text style={styles.mutedText}>{r.reason}</Text>
              </View>
            ))}
          </NovaCard>

          {activeResume ? (
            <NovaCard>
              <Text style={styles.cardTitle}>Improve this resume</Text>
              <Text style={styles.mutedText}>
                Create a new draft version incorporating suggested adjustments without overwriting your approved resume.
              </Text>
              <SecondaryButton title="Apply to new draft" onPress={handleApplyDraft} loading={loading} />
            </NovaCard>
          ) : null}
        </>
      ) : null}
    </NovaScreen>
  );
}

function activeVersionLabel(num: number): string {
  return String(num).padStart(2, "0");
}

function formatCatName(k: string): string {
  const map: Record<string, string> = {
    keywordAlignment: "Keyword alignment",
    requiredSkills: "Required skills",
    experienceRelevance: "Experience relevance",
    formattingAndStructure: "Formatting and structure",
  };
  return map[k] ?? k;
}

const styles = StyleSheet.create({
  accentLink: { fontFamily: novaFonts.medium, fontSize: 12, color: novaColors.accent },
  cardTitle: { fontFamily: novaFonts.semiBold, fontSize: 14, color: novaColors.textPrimary },
  mutedText: { fontFamily: novaFonts.regular, fontSize: 11.5, lineHeight: 16, color: novaColors.textSecondary },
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
  textArea: { minHeight: 110, textAlignVertical: "top" },
  errorText: { fontFamily: novaFonts.medium, fontSize: 11.5, color: novaColors.danger },
  scoreRow: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  scoreNum: { fontFamily: novaFonts.semiBold, fontSize: 40, color: novaColors.success },
  scoreMax: { fontFamily: novaFonts.regular, fontSize: 13, color: novaColors.textSecondary, marginBottom: 8 },
  track: { height: 7, borderRadius: 4, backgroundColor: novaColors.surfaceRaised, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4, backgroundColor: novaColors.success },
  disclaimer: { fontFamily: novaFonts.regular, fontSize: 10, color: novaColors.textSecondary },
  catRow: { gap: 2, paddingBottom: 6, borderBottomColor: novaColors.borderSubtle, borderBottomWidth: 1 },
  catLabel: { fontFamily: novaFonts.semiBold, fontSize: 12, color: novaColors.textPrimary },
  goodText: { fontFamily: novaFonts.medium, fontSize: 10.5, color: novaColors.success },
  warnText: { fontFamily: novaFonts.medium, fontSize: 10.5, color: novaColors.accent },
  recItem: { gap: 2, paddingTop: 4 },
});
