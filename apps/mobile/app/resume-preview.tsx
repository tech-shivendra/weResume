import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Print from "expo-print";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { FilterPill, PrimaryButton } from "../src/components/WeResumeButtons";
import { WeResumeCard, WeResumeEyebrow } from "../src/components/WeResumeCard";
import { WeResumeScreen } from "../src/components/WeResumeScreen";
import { promptDeleteResume } from "../src/lib/resumeActions";
import { runGuardedUiAction } from "../src/lib/uiError";
import { weResumeApi } from "../src/services/apiClient";
import { weResumeColors, weResumeFonts } from "../src/theme/tokens";

function buildPrintableHtml(content: Record<string, any>): string {
  const esc = (v: unknown) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      body { font-family: Helvetica, Arial, sans-serif; color: #251923; padding: 32px; line-height: 1.45; }
      h1 { margin: 0; font-size: 22px; letter-spacing: 0.8px; }
      .role { color: #e96858; font-weight: 600; font-size: 13px; margin: 4px 0; }
      .meta { color: #756d68; font-size: 11px; margin-bottom: 14px; }
      hr { border: none; border-top: 1px solid #ded5c9; margin: 14px 0; }
      h2 { font-size: 11px; letter-spacing: 0.7px; margin: 14px 0 6px; }
      p, li { font-size: 11px; color: #3a3238; margin: 2px 0; }
      .item-title { font-weight: 600; font-size: 11.5px; margin-top: 6px; }
    </style>
  </head>
  <body>
    <h1>${esc(content.header?.fullName).toUpperCase()}</h1>
    <div class="role">${esc(content.header?.headline)}</div>
    <div class="meta">${[content.header?.email, content.header?.location].filter(Boolean).map(esc).join("  ·  ")}</div>
    <hr />
    <h2>PROFESSIONAL SUMMARY</h2>
    <p>${esc(content.summary)}</p>
    ${
      content.experiences?.length
        ? `<h2>EXPERIENCE</h2>${content.experiences
            .map(
              (e: any) =>
                `<div class="item-title">${esc(e.title)} · ${esc(e.company)}</div><p>${(e.bullets || []).map(esc).join(" ")}</p>`,
            )
            .join("")}`
        : ""
    }
    ${
      content.projects?.length
        ? `<h2>PROJECTS</h2>${content.projects
            .map(
              (p: any) =>
                `<div class="item-title">${esc(p.title)} · ${(p.techStack || []).map(esc).join(", ")}</div><p>${(p.bullets || []).map(esc).join(" ")}</p>`,
            )
            .join("")}`
        : ""
    }
    <h2>TECHNICAL SKILLS</h2>
    <p>${(content.skills || []).map((s: any) => esc(s.name)).join(" · ")}</p>
    ${
      content.education?.length
        ? `<h2>EDUCATION</h2>${content.education
            .map((ed: any) => `<div class="item-title">${esc(ed.degree)}</div><p>${esc(ed.institution)}</p>`)
            .join("")}`
        : ""
    }
  </body>
</html>`;
}

export default function ResumePreviewScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ resumeId?: string }>();
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [approvingSuggestion, setApprovingSuggestion] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const approveLockRef = useRef(false);
  const deleteLockRef = useRef(false);

  const resumesQuery = useQuery({
    queryKey: ["resumes"],
    queryFn: weResumeApi.getResumes,
  });

  const resumeId = params.resumeId || resumesQuery.data?.resumes?.[0]?.id;

  const detailQuery = useQuery({
    queryKey: ["resume-detail", resumeId],
    queryFn: () => weResumeApi.getResumeDetail(resumeId!),
    enabled: Boolean(resumeId),
  });

  const resume = detailQuery.data?.resume;
  const versions = detailQuery.data?.versions ?? [];
  const suggestions = (detailQuery.data?.suggestions ?? []).filter((s) => s.status === "pending");
  const activeVersion =
    versions.find((v) => v.id === (selectedVersionId || resume?.activeVersionId)) ?? versions[0];

  async function handleExportPdf() {
    if (!activeVersion) return;
    setExporting(true);
    try {
      const html = buildPrintableHtml(activeVersion.content);
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: "Export on-device WeResume PDF" });
      } else {
        Alert.alert("On-device PDF Ready", `Saved device resume PDF to ${uri}`);
      }
    } catch {
      Alert.alert("Export failed", "Could not generate PDF on this device.");
    } finally {
      setExporting(false);
    }
  }

  async function handleApproveSuggestion(suggestionId: string) {
    if (!resume) return;
    await runGuardedUiAction({
      lockRef: approveLockRef,
      setBusy: setApprovingSuggestion,
      setError: setActionError,
      showAlert: Alert.alert,
      fallbackMessage: "Could not approve this resume suggestion right now.",
      action: async () => {
        await weResumeApi.resolveSuggestion(resume.id, suggestionId, { action: "accept" });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["resume-detail", resume.id] }),
          queryClient.invalidateQueries({ queryKey: ["resumes"] }),
        ]);
      },
    });
  }

  if (resumesQuery.isLoading || detailQuery.isLoading) {
    return (
      <WeResumeScreen scroll={false} contentStyle={styles.center}>
        <ActivityIndicator color={weResumeColors.accent} size="large" />
      </WeResumeScreen>
    );
  }

  if (!resume || !activeVersion) {
    return (
      <WeResumeScreen>
        <Pressable onPress={() => router.back()}>
          <Text style={styles.accentLink}>‹  Back</Text>
        </Pressable>
        <WeResumeCard>
          <Text style={styles.docName}>No resume created yet</Text>
          <Text style={styles.docBody}>Generate a resume from the Resume tab first.</Text>
        </WeResumeCard>
      </WeResumeScreen>
    );
  }

  const c = activeVersion.content as Record<string, any>;

  return (
    <WeResumeScreen>
      <Pressable onPress={() => router.back()}>
        <Text style={styles.accentLink}>‹  Back</Text>
      </Pressable>

      <View style={styles.headerRow}>
        <Text style={styles.pageTitle}>Resume preview</Text>
        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete resume"
            hitSlop={8}
            style={styles.headerActionBtn}
            onPress={() =>
              promptDeleteResume({
                resumeId: resume.id,
                resumeTitle: resume.title || `${activeVersion.targetRole} Resume`,
                lockRef: deleteLockRef,
                setBusy: setDeleting,
                setError: setActionError,
                deleteResume: weResumeApi.deleteResume,
                alertFn: Alert.alert,
                onDeleted: async () => {
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ["resumes"] }),
                    queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
                    queryClient.invalidateQueries({ queryKey: ["career-profile"] }),
                  ]);
                  router.back();
                },
              })
            }
            disabled={deleting || exporting}
          >
            <Text style={styles.deleteBtn}>{deleting ? "Deleting..." : "Delete"}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Export PDF on device"
            hitSlop={8}
            style={styles.headerActionBtn}
            onPress={handleExportPdf}
            disabled={exporting || deleting}
          >
            <Text style={styles.pdfBtn}>{exporting ? "Exporting…" : "PDF (Device) ↗"}</Text>
          </Pressable>
        </View>
      </View>
      {actionError ? <Text style={styles.errorText}>{actionError}</Text> : null}

      <Text style={styles.subtitle}>
        {activeVersion.targetRole} · Version {String(activeVersion.versionNumber).padStart(2, "0")} ({activeVersion.approvalState})
      </Text>

      {versions.length > 1 ? (
        <View style={styles.versionRow}>
          {versions.map((v) => (
            <FilterPill
              key={v.id}
              label={`v${String(v.versionNumber).padStart(2, "0")}`}
              active={v.id === activeVersion.id}
              onPress={() => setSelectedVersionId(v.id)}
            />
          ))}
        </View>
      ) : null}

      {/* Resume Document Card matching Figma 3:74 */}
      <WeResumeCard>
        <Text style={styles.docName}>{(c.header?.fullName || "WeResume Candidate").toUpperCase()}</Text>
        <Text style={styles.docRole}>{c.header?.headline || activeVersion.targetRole}</Text>
        <Text style={styles.docMeta}>
          {[c.header?.email, c.header?.location, ...(c.header?.links ?? []).map((l: any) => l.label)]
            .filter(Boolean)
            .join("  ·  ")}
        </Text>

        <View style={styles.divider} />

        <Text style={styles.docHeading}>PROFESSIONAL SUMMARY</Text>
        <Text style={styles.docBody}>{c.summary}</Text>

        {c.experiences?.length ? (
          <>
            <Text style={styles.docHeading}>EXPERIENCE</Text>
            {c.experiences.map((exp: any, i: number) => (
              <View key={exp.id ?? i} style={styles.itemBlock}>
                <Text style={styles.docItemTitle}>{`${exp.title}  ·  ${exp.company}`}</Text>
                <Text style={styles.docBody}>{(exp.bullets ?? []).join(" ")}</Text>
              </View>
            ))}
          </>
        ) : null}

        {c.projects?.length ? (
          <>
            <Text style={styles.docHeading}>PROJECTS</Text>
            {c.projects.map((p: any, i: number) => (
              <View key={p.id ?? i} style={styles.itemBlock}>
                <Text style={styles.docItemTitle}>
                  {`${p.title}${p.techStack?.length ? `  ·  ${p.techStack.join(", ")}` : ""}`}
                </Text>
                <Text style={styles.docBody}>{(p.bullets ?? []).join(" ")}</Text>
              </View>
            ))}
          </>
        ) : null}

        {c.skills?.length ? (
          <>
            <Text style={styles.docHeading}>TECHNICAL SKILLS</Text>
            <Text style={styles.docBody}>{c.skills.map((s: any) => s.name).join(" · ")}</Text>
          </>
        ) : null}

        {c.education?.length ? (
          <>
            <Text style={styles.docHeading}>EDUCATION</Text>
            {c.education.map((ed: any, i: number) => (
              <View key={ed.id ?? i} style={styles.itemBlock}>
                <Text style={styles.docItemTitle}>
                  {ed.degree}{ed.fieldOfStudy ? ` · ${ed.fieldOfStudy}` : ""}
                </Text>
                <Text style={styles.docBody}>
                  {ed.institution}{ed.endYear ? ` · ${ed.endYear}` : ""}
                </Text>
              </View>
            ))}
          </>
        ) : null}
      </WeResumeCard>

      {suggestions.length > 0 ? (
        <WeResumeCard>
          <WeResumeEyebrow>PENDING APPROVAL</WeResumeEyebrow>
          <Text style={styles.docItemTitle}>{suggestions[0]!.title}</Text>
          <Text style={styles.docBody}>
            Evidence: {suggestions[0]!.sourceLabel}
          </Text>
          {actionError ? <Text style={styles.errorText}>{actionError}</Text> : null}
          <PrimaryButton
            title="Approve & save new version"
            onPress={() => void handleApproveSuggestion(suggestions[0]!.id)}
            loading={approvingSuggestion}
            disabled={approvingSuggestion}
          />
        </WeResumeCard>
      ) : null}
    </WeResumeScreen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flexShrink: 0,
    marginLeft: "auto",
  },
  headerActionBtn: {
    paddingVertical: 6,
    paddingHorizontal: 4,
    minHeight: 36,
    justifyContent: "center",
  },
  deleteBtn: {
    fontFamily: weResumeFonts.medium,
    fontSize: 12,
    color: weResumeColors.danger,
  },
  pageTitle: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 23,
    lineHeight: 28,
    color: weResumeColors.textPrimary,
    flexShrink: 1,
  },
  pdfBtn: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 12,
    color: weResumeColors.accent,
  },
  subtitle: {
    fontFamily: weResumeFonts.regular,
    fontSize: 11.5,
    color: weResumeColors.textSecondary,
  },
  accentLink: {
    fontFamily: weResumeFonts.medium,
    fontSize: 12,
    color: weResumeColors.accent,
  },
  versionRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
  },
  docName: {
    fontFamily: weResumeFonts.bold,
    fontSize: 19,
    color: weResumeColors.textPrimary,
  },
  docRole: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 11.5,
    color: weResumeColors.accent,
  },
  docMeta: {
    fontFamily: weResumeFonts.regular,
    fontSize: 9.5,
    color: weResumeColors.textSecondary,
  },
  divider: {
    height: 1,
    backgroundColor: weResumeColors.border,
    marginVertical: 4,
  },
  docHeading: {
    fontFamily: weResumeFonts.bold,
    fontSize: 10,
    color: weResumeColors.textPrimary,
    marginTop: 4,
  },
  itemBlock: {
    gap: 2,
  },
  docItemTitle: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 11.5,
    color: weResumeColors.textPrimary,
  },
  docBody: {
    fontFamily: weResumeFonts.regular,
    fontSize: 10,
    lineHeight: 15,
    color: weResumeColors.textSecondary,
  },
  errorText: {
    fontFamily: weResumeFonts.medium,
    fontSize: 11.5,
    color: weResumeColors.danger,
  },
});
