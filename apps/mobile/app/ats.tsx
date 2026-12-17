import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { PrimaryButton, SecondaryButton } from "../src/components/WeResumeButtons";
import { WeResumeCard, WeResumeEyebrow, WeResumeHeadline, WeResumeSubtitle } from "../src/components/WeResumeCard";
import { WeResumeScreen } from "../src/components/WeResumeScreen";
import { runGuardedUiAction } from "../src/lib/uiError";
import { ApiError, weResumeApi } from "../src/services/apiClient";
import { weResumeColors, weResumeFonts, weResumeRadii } from "../src/theme/tokens";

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
    queryFn: weResumeApi.getResumes,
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
            ? await weResumeApi.analyzeAtsPdf({
                fileUri: pickedPdfUri,
                fileName: pickedPdfName,
                mimeType: pickedPdfMimeType,
                jobTitle: jobTitle.trim() || undefined,
                jobDescription: jobDescription.trim(),
              })
            : await weResumeApi.analyzeAts({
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
        await weResumeApi.createResumeVersion(activeResume.id, {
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
    <WeResumeScreen>
      <Pressable onPress={() => router.back()}>
        <Text style={styles.accentLink}>‹  Back</Text>
      </Pressable>

      <WeResumeHeadline>ATS resume check</WeResumeHeadline>
      <WeResumeSubtitle>Understand how your resume aligns with a specific role.</WeResumeSubtitle>

      <WeResumeCard>
        <WeResumeEyebrow>INPUTS</WeResumeEyebrow>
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
          placeholderTextColor={weResumeColors.textMuted}
          style={styles.input}
        />
        <TextInput
          value={jobDescription}
          onChangeText={setJobDescription}
          placeholder="Paste the job description here..."
          placeholderTextColor={weResumeColors.textMuted}
          multiline
          numberOfLines={5}
          style={[styles.input, styles.textArea]}
        />
        {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
        <PrimaryButton title="Analyze alignment" onPress={handleAnalyze} loading={loading} />
      </WeResumeCard>

      {res ? (
        <>
          <WeResumeCard>
            <WeResumeEyebrow>{`ANALYSIS · ${(analysis?.jobTitle || "TARGET ROLE").toUpperCase()}`}</WeResumeEyebrow>
            <View style={styles.scoreRow}>
              <Text style={styles.scoreNum}>{analysis?.overallScore}</Text>
              <Text style={styles.scoreMax}>/100</Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.min(100, analysis?.overallScore ?? 0)}%` }]} />
            </View>
            <Text style={styles.disclaimer}>{res.disclaimer}</Text>
          </WeResumeCard>

          <WeResumeCard>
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
          </WeResumeCard>

          <WeResumeCard>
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
          </WeResumeCard>

          {activeResume ? (
            <WeResumeCard>
              <Text style={styles.cardTitle}>Improve this resume</Text>
              <Text style={styles.mutedText}>
                Create a new draft version incorporating suggested adjustments without overwriting your approved resume.
              </Text>
              <SecondaryButton title="Apply to new draft" onPress={handleApplyDraft} loading={loading} />
            </WeResumeCard>
          ) : null}
        </>
      ) : null}
    </WeResumeScreen>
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
  accentLink: { fontFamily: weResumeFonts.medium, fontSize: 12, color: weResumeColors.accent },
  cardTitle: { fontFamily: weResumeFonts.semiBold, fontSize: 14, color: weResumeColors.textPrimary },
  mutedText: { fontFamily: weResumeFonts.regular, fontSize: 11.5, lineHeight: 16, color: weResumeColors.textSecondary },
  input: {
    backgroundColor: weResumeColors.background,
    borderColor: weResumeColors.border,
    borderWidth: 1,
    borderRadius: weResumeRadii.buttonSecondary,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontFamily: weResumeFonts.regular,
    fontSize: 12.5,
    color: weResumeColors.textPrimary,
  },
  textArea: { minHeight: 110, textAlignVertical: "top" },
  errorText: { fontFamily: weResumeFonts.medium, fontSize: 11.5, color: weResumeColors.danger },
  scoreRow: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  scoreNum: { fontFamily: weResumeFonts.semiBold, fontSize: 40, color: weResumeColors.success },
  scoreMax: { fontFamily: weResumeFonts.regular, fontSize: 13, color: weResumeColors.textSecondary, marginBottom: 8 },
  track: { height: 7, borderRadius: 4, backgroundColor: weResumeColors.surfaceRaised, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4, backgroundColor: weResumeColors.success },
  disclaimer: { fontFamily: weResumeFonts.regular, fontSize: 10, color: weResumeColors.textSecondary },
  catRow: { gap: 2, paddingBottom: 6, borderBottomColor: weResumeColors.borderSubtle, borderBottomWidth: 1 },
  catLabel: { fontFamily: weResumeFonts.semiBold, fontSize: 12, color: weResumeColors.textPrimary },
  goodText: { fontFamily: weResumeFonts.medium, fontSize: 10.5, color: weResumeColors.success },
  warnText: { fontFamily: weResumeFonts.medium, fontSize: 10.5, color: weResumeColors.accent },
  recItem: { gap: 2, paddingTop: 4 },
});
