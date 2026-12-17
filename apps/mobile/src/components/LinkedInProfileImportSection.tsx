import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { completeAuthCallbackUrl, isAuthCallbackUrl } from "../lib/supabase";
import { ApiError, formatConnectivityError, weResumeApi } from "../services/apiClient";
import { weResumeColors, weResumeFonts, weResumeRadii } from "../theme/tokens";
import { FilterPill, PlatformMark, PrimaryButton, SecondaryButton } from "./WeResumeButtons";

type CardUiState =
  | "Not Connected"
  | "Connecting"
  | "Connected"
  | "Importing"
  | "Review Required"
  | "Completed"
  | "Failed";

const CATEGORY_LABELS: Record<string, string> = {
  personal_info: "Personal info",
  professional_summary: "Professional summary",
  technical_skill: "Technical skills",
  soft_skill: "Soft skills",
  experience: "Work experience",
  education: "Education",
  project: "Projects",
  achievement: "Achievements",
  certification: "Certifications",
  language: "Languages",
};

function formatRecordHeadline(record: Record<string, any>): string {
  const v = record.normalizedValue;
  switch (record.category) {
    case "personal_info":
      return [v?.fullName, v?.headline].filter(Boolean).join(" · ") || "Personal info";
    case "professional_summary":
      return typeof v === "string" ? v : String(v ?? "");
    case "technical_skill":
    case "soft_skill":
      return `${v?.name ?? ""}${v?.kind ? ` (${v.kind})` : ""}`;
    case "experience":
      return `${v?.title ?? ""} at ${v?.company ?? ""}`;
    case "education":
      return `${v?.institution ?? ""}${v?.degree ? ` · ${v.degree}` : ""}`;
    case "project":
      return v?.title ?? "Project";
    case "achievement":
    case "certification":
      return `${v?.title ?? ""}${v?.issuer || v?.issuerOrEvent ? ` · ${v.issuer ?? v.issuerOrEvent}` : ""}`;
    case "language":
      return `${v?.name ?? ""}${v?.proficiency ? ` (${v.proficiency})` : ""}`;
    default:
      return String(record.originalValue ?? "");
  }
}

function formatRecordSubtext(record: Record<string, any>): string | null {
  const v = record.normalizedValue;
  switch (record.category) {
    case "experience":
      return [
        [v?.startDate, v?.isCurrent ? "Present" : v?.endDate].filter(Boolean).join(" – "),
        v?.location,
        v?.description,
      ]
        .filter(Boolean)
        .join("\n");
    case "education":
      return [
        v?.fieldOfStudy,
        v?.startYear || v?.endYear ? `${v?.startYear ?? ""}–${v?.endYear ?? ""}` : null,
        v?.grade ? `Grade: ${v.grade}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
    case "project":
      return [
        Array.isArray(v?.techStack) && v.techStack.length > 0 ? `Stack: ${v.techStack.join(", ")}` : null,
        v?.description,
      ]
        .filter(Boolean)
        .join("\n");
    case "personal_info":
      return [v?.email, v?.location, v?.websiteUrl].filter(Boolean).join(" · ") || null;
    default:
      return null;
  }
}

export function LinkedInProfileImportSection() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [oauthConnecting, setOauthConnecting] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [sourceMode, setSourceMode] = useState<"linkedin_pdf" | "linkedin_text">("linkedin_pdf");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [selectedFile, setSelectedFile] = useState<{
    uri: string;
    name: string;
    mimeType?: string | null;
    size?: number | null;
  } | null>(null);
  const [pastedText, setPastedText] = useState("");
  const [importing, setImporting] = useState(false);
  const [savingReview, setSavingReview] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<Record<string, any> | null>(null);
  const [records, setRecords] = useState<Array<Record<string, any>>>([]);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, any>>({});
  const [completedCount, setCompletedCount] = useState<number | null>(null);

  const { data: linkedInStatus, refetch: refetchLinkedIn } = useQuery({
    queryKey: ["linkedin-status"],
    queryFn: weResumeApi.getLinkedInStatus,
  });

  const { data: importJobsData, refetch: refetchImportJobs } = useQuery({
    queryKey: ["profile-import-jobs"],
    queryFn: weResumeApi.getProfileImportJobs,
  });

  const latestJob = useMemo(() => {
    if (activeJob) return activeJob;
    const jobs = importJobsData?.jobs ?? [];
    return jobs[0] ?? null;
  }, [activeJob, importJobsData]);

  const cardState: CardUiState = useMemo(() => {
    if (oauthConnecting) return "Connecting";
    if (importing || latestJob?.status === "importing") return "Importing";
    if (errorMsg || latestJob?.status === "failed" || linkedInStatus?.status === "failed") {
      return "Failed";
    }
    if (latestJob?.status === "review_required") return "Review Required";
    if (completedCount !== null || latestJob?.status === "completed") return "Completed";
    if (linkedInStatus?.connected) return "Connected";
    return "Not Connected";
  }, [oauthConnecting, importing, errorMsg, latestJob, linkedInStatus, completedCount]);

  async function invalidateAllProfileQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["linkedin-status"] }),
      queryClient.invalidateQueries({ queryKey: ["profile-import-jobs"] }),
      queryClient.invalidateQueries({ queryKey: ["career-profile"] }),
      queryClient.invalidateQueries({ queryKey: ["integrations"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["resumes"] }),
    ]);
  }

  async function handleConnectLinkedIn() {
    setErrorMsg(null);
    setOauthConnecting(true);
    try {
      const returnUrl = Linking.createURL("auth/callback");
      const res = await weResumeApi.startLinkedInOAuth(returnUrl);
      if (res.requiresRedirect && res.authorizationUrl) {
        const authRes = await WebBrowser.openAuthSessionAsync(res.authorizationUrl, returnUrl);
        if (authRes.type === "cancel" || authRes.type === "dismiss") {
          setErrorMsg("LinkedIn authorization was cancelled before completion.");
        } else if (authRes.type === "success" && authRes.url) {
          const parsed = Linking.parse(authRes.url);
          const oauthErr = parsed.queryParams?.error;
          if (typeof oauthErr === "string" && oauthErr) {
            setErrorMsg(oauthErr);
          } else if (isAuthCallbackUrl(authRes.url)) {
            const done = await completeAuthCallbackUrl(authRes.url);
            if (!done.ok && done.error) {
              setErrorMsg(done.error);
            }
          }
        }
      }
      await Promise.all([refetchLinkedIn(), invalidateAllProfileQueries()]);
    } catch (err) {
      const friendly = formatConnectivityError(err);
      setErrorMsg(`${friendly.state}: ${friendly.message}`);
    } finally {
      setOauthConnecting(false);
    }
  }

  async function handleDisconnectLinkedIn() {
    Alert.alert(
      "Disconnect LinkedIn?",
      "Removes your LinkedIn OpenID session and revokes stored tokens. Already approved profile records remain in your WeResume profile.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Disconnect",
          style: "destructive",
          onPress: () => {
            void (async () => {
              try {
                await weResumeApi.disconnectLinkedIn();
                setErrorMsg(null);
                await Promise.all([refetchLinkedIn(), invalidateAllProfileQueries()]);
              } catch (err) {
                setErrorMsg(err instanceof ApiError ? err.message : "Could not disconnect LinkedIn.");
              }
            })();
          },
        },
      ],
    );
  }

  async function openImportFlow(existingJobId?: string) {
    setErrorMsg(null);
    setCompletedCount(null);
    setEditingRecordId(null);
    setImportModalOpen(true);

    if (existingJobId) {
      try {
        const detail = await weResumeApi.getProfileImportJob(existingJobId);
        setActiveJob(detail.job);
        setRecords(detail.records ?? []);
      } catch (err) {
        setErrorMsg(err instanceof ApiError ? err.message : "Could not load import job.");
      }
    } else {
      setActiveJob(null);
      setRecords([]);
    }
  }

  async function handlePickPdf() {
    setErrorMsg(null);
    const result = await DocumentPicker.getDocumentAsync({
      type: "application/pdf",
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    setSelectedFile({
      uri: asset.uri,
      name: asset.name ?? "linkedin-profile.pdf",
      mimeType: asset.mimeType ?? "application/pdf",
      size: asset.size ?? null,
    });
  }

  async function handleStartImport() {
    if (!consentAccepted) {
      setErrorMsg("Please confirm consent before extracting profile information.");
      return;
    }

    setErrorMsg(null);
    setCompletedCount(null);
    setImporting(true);
    try {
      const result =
        sourceMode === "linkedin_pdf"
          ? await (async () => {
              if (!selectedFile) {
                throw new ApiError(400, "Please choose a LinkedIn PDF file first.");
              }
              return weResumeApi.uploadProfilePdfImport({
                fileUri: selectedFile.uri,
                fileName: selectedFile.name,
                mimeType: selectedFile.mimeType,
                source: "linkedin_pdf",
                consentAccepted: true,
                autoStart: true,
              });
            })()
          : await (async () => {
              if (pastedText.trim().length < 40) {
                throw new ApiError(400, "Please paste at least 40 characters of your LinkedIn profile text.");
              }
              return weResumeApi.submitProfileTextImport({
                rawText: pastedText.trim(),
                source: "linkedin_text",
                consentAccepted: true,
                autoStart: true,
              });
            })();

      setActiveJob(result.job);
      setRecords(result.records ?? []);
      await refetchImportJobs();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Profile extraction failed. Please check the document format or API connection.",
      );
    } finally {
      setImporting(false);
    }
  }

  async function handleReviewAction(recordId: string, action: "accepted" | "rejected") {
    if (!activeJob) return;
    setErrorMsg(null);
    try {
      const res = await weResumeApi.updateProfileImportRecord(activeJob.id, recordId, {
        reviewStatus: action,
      });
      setRecords((prev) => prev.map((r) => (r.id === recordId ? res.record : r)));
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not update record status.");
    }
  }

  function startEditRecord(record: Record<string, any>) {
    setEditingRecordId(record.id);
    if (record.category === "professional_summary") {
      setEditDraft({ summary: typeof record.normalizedValue === "string" ? record.normalizedValue : "" });
    } else {
      setEditDraft({ ...(record.normalizedValue ?? {}) });
    }
  }

  async function saveEditRecord(record: Record<string, any>) {
    if (!activeJob) return;
    setErrorMsg(null);
    try {
      const payloadValue: Record<string, unknown> =
        record.category === "professional_summary"
          ? { summary: String(editDraft.summary ?? "") }
          : {
              ...editDraft,
              ...(record.category === "project" && typeof editDraft.techStackText === "string"
                ? {
                    techStack: editDraft.techStackText
                      .split(",")
                      .map((s: string) => s.trim())
                      .filter(Boolean),
                  }
                : {}),
              ...(record.category === "education" && editDraft.startYear !== undefined && editDraft.startYear !== ""
                ? { startYear: Number(editDraft.startYear) || null }
                : {}),
              ...(record.category === "education" && editDraft.endYear !== undefined && editDraft.endYear !== ""
                ? { endYear: Number(editDraft.endYear) || null }
                : {}),
            };
      if (record.category === "project") {
        delete payloadValue.techStackText;
      }

      const res = await weResumeApi.updateProfileImportRecord(activeJob.id, record.id, {
        reviewStatus: "edited",
        normalizedValue: payloadValue,
      });
      setRecords((prev) => prev.map((r) => (r.id === record.id ? res.record : r)));
      setEditingRecordId(null);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not save edited fields.");
    }
  }

  async function handleAcceptAllVerified() {
    if (!activeJob) return;
    setSavingReview(true);
    setErrorMsg(null);
    try {
      const res = await weResumeApi.approveProfileImportJob(activeJob.id, {
        acceptAllVerified: true,
        minConfidence: 0.7,
      });
      setActiveJob(res.job);
      setRecords(res.records ?? []);
      setCompletedCount(res.appliedCount);
      await invalidateAllProfileQueries();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not approve verified records.");
    } finally {
      setSavingReview(false);
    }
  }

  async function handleSaveApproved() {
    if (!activeJob) return;
    const approvedIds = records
      .filter((r) => r.reviewStatus === "accepted" || r.reviewStatus === "edited")
      .map((r) => String(r.id));

    if (approvedIds.length === 0) {
      setErrorMsg("Accept or edit at least one record before saving, or tap Accept all verified.");
      return;
    }

    setSavingReview(true);
    setErrorMsg(null);
    try {
      const res = await weResumeApi.approveProfileImportJob(activeJob.id, {
        recordIds: approvedIds,
      });
      setActiveJob(res.job);
      setRecords(res.records ?? []);
      setCompletedCount(res.appliedCount);
      await invalidateAllProfileQueries();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not save approved records.");
    } finally {
      setSavingReview(false);
    }
  }

  async function handleDiscardJob() {
    if (!activeJob) {
      setImportModalOpen(false);
      return;
    }
    try {
      await weResumeApi.deleteProfileImportJob(activeJob.id);
      setActiveJob(null);
      setRecords([]);
      setImportModalOpen(false);
      await refetchImportJobs();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not discard import job.");
    }
  }

  const badgeStyle =
    cardState === "Connected" || cardState === "Completed"
      ? styles.badgeSuccess
      : cardState === "Failed"
        ? styles.badgeDanger
        : cardState === "Importing" || cardState === "Connecting" || cardState === "Review Required"
          ? styles.badgeAccent
          : styles.badgeNeutral;

  const badgeTextStyle =
    cardState === "Connected" || cardState === "Completed"
      ? styles.badgeTextSuccess
      : cardState === "Failed"
        ? styles.badgeTextDanger
        : cardState === "Importing" || cardState === "Connecting" || cardState === "Review Required"
          ? styles.badgeTextAccent
          : styles.badgeTextNeutral;

  const duplicateCount = records.filter((r) => r.isDuplicate).length;
  const approvedCount = records.filter((r) => r.reviewStatus === "accepted" || r.reviewStatus === "edited").length;

  return (
    <View style={styles.linkedinCard}>
      <View style={styles.rowBetween}>
        <View style={styles.titleRow}>
          <PlatformMark provider="linkedin" size={30} />
          <View style={styles.titleCopy}>
            <Text style={styles.cardHeading}>LinkedIn OAuth & Profile Import</Text>
            <Text style={styles.cardSub}>
              {linkedInStatus?.connected && linkedInStatus.identity
                ? `${linkedInStatus.identity.name ?? "LinkedIn Member"} · ${linkedInStatus.identity.email ?? "OIDC Verified"}`
                : "Sign in with LinkedIn OpenID or import PDF / text"}
            </Text>
          </View>
        </View>
        <View style={[styles.badge, badgeStyle]}>
          <Text style={[styles.badgeText, badgeTextStyle]}>{cardState}</Text>
        </View>
      </View>

      <Text style={styles.provenanceNote}>
        {linkedInStatus?.connected
          ? "OIDC provides identity verification only. Use AI PDF/Text import below for full skills, experience & education."
          : "LinkedIn PDF / Text AI extraction works independently even without LinkedIn OAuth."}
      </Text>

      {errorMsg ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      <View style={styles.actionRow}>
        {!linkedInStatus?.connected ? (
          <Pressable
            onPress={() => void handleConnectLinkedIn()}
            disabled={oauthConnecting}
            style={({ pressed }) => [styles.actionBtnPrimary, pressed && styles.pressed]}
          >
            <Text style={styles.actionBtnPrimaryText}>
              {oauthConnecting ? "Connecting..." : "Connect LinkedIn"}
            </Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={handleDisconnectLinkedIn}
            style={({ pressed }) => [styles.actionBtnDanger, pressed && styles.pressed]}
          >
            <Text style={styles.actionBtnDangerText}>Disconnect</Text>
          </Pressable>
        )}

        <Pressable
          onPress={() =>
            void openImportFlow(latestJob?.status === "review_required" ? String(latestJob.id) : undefined)
          }
          style={({ pressed }) => [styles.actionBtnSecondary, pressed && styles.pressed]}
        >
          <Text style={styles.actionBtnSecondaryText}>
            {latestJob?.status === "review_required" ? "Review imported data" : "Import PDF / Text"}
          </Text>
        </Pressable>
      </View>

      {cardState === "Completed" ? (
        <View style={styles.completedBanner}>
          <Text style={styles.completedText}>
            {completedCount !== null
              ? `Saved ${completedCount} verified record(s) to your profile.`
              : "Latest LinkedIn profile import approved and saved."}
          </Text>
          <Pressable onPress={() => router.push("/(tabs)/resume")}>
            <Text style={styles.linkText}>Open Resume Builder</Text>
          </Pressable>
        </View>
      ) : null}

      <Modal visible={importModalOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>AI LinkedIn Profile Import</Text>
                <Text style={styles.modalSubtitle}>
                  {importing
                    ? "Extracting structured career records..."
                    : activeJob?.status === "review_required"
                      ? "Review, edit, and approve before saving to profile"
                      : completedCount !== null
                        ? "Import saved to your profile"
                        : "Upload LinkedIn PDF or paste profile text"}
                </Text>
              </View>
              <Pressable onPress={() => setImportModalOpen(false)}>
                <Text style={styles.linkText}>Close</Text>
              </Pressable>
            </View>

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              {errorMsg ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </View>
              ) : null}

              {importing ? (
                <View style={styles.loadingCard}>
                  <ActivityIndicator size="large" color={weResumeColors.accent} />
                  <Text style={styles.loadingTitle}>Analyzing profile document</Text>
                  <Text style={styles.cardSub}>
                    Validating contents, parsing sections, and detecting duplicates against your profile…
                  </Text>
                </View>
              ) : completedCount !== null ? (
                <View style={styles.successCard}>
                  <Text style={styles.loadingTitle}>Profile updated</Text>
                  <Text style={styles.cardSub}>
                    {`${completedCount} record(s) were saved with document import provenance. Your readiness score and Resume Builder are updated.`}
                  </Text>
                  <PrimaryButton
                    title="Open Resume Builder"
                    onPress={() => {
                      setImportModalOpen(false);
                      router.push("/(tabs)/resume");
                    }}
                  />
                  <SecondaryButton
                    title="Import another document"
                    onPress={() => {
                      setActiveJob(null);
                      setRecords([]);
                      setCompletedCount(null);
                    }}
                  />
                </View>
              ) : activeJob && activeJob.status === "review_required" ? (
                <>
                  <View style={styles.summaryStrip}>
                    <Text style={styles.summaryStripText}>
                      {`${records.length} extracted · ${duplicateCount} potential duplicate(s) · ${approvedCount} selected`}
                    </Text>
                    {Array.isArray(activeJob.missingCategories) && activeJob.missingCategories.length > 0 ? (
                      <Text style={styles.missingNote}>
                        Not found in document:{" "}
                        {activeJob.missingCategories.map((c: string) => CATEGORY_LABELS[c] ?? c).join(", ")}
                      </Text>
                    ) : null}
                  </View>

                  <SecondaryButton
                    title="Accept all verified (confidence ≥ 70%)"
                    onPress={() => void handleAcceptAllVerified()}
                    loading={savingReview}
                  />

                  {records.length === 0 ? (
                    <Text style={styles.cardSub}>
                      No structured records were found in this document. Discard and try a fuller export.
                    </Text>
                  ) : (
                    records.map((rec) => {
                      const isAccepted = rec.reviewStatus === "accepted" || rec.reviewStatus === "edited";
                      const isRejected = rec.reviewStatus === "rejected";
                      const isEditing = editingRecordId === rec.id;
                      const confidencePct = Math.round((Number(rec.confidenceScore) || 0.75) * 100);
                      const subtext = formatRecordSubtext(rec);

                      return (
                        <View
                          key={rec.id}
                          style={[
                            styles.recordCard,
                            isAccepted && styles.recordAccepted,
                            isRejected && styles.recordRejected,
                          ]}
                        >
                          <View style={styles.rowBetween}>
                            <Text style={styles.recordCategory}>
                              {CATEGORY_LABELS[rec.category] ?? rec.category}
                            </Text>
                            <View style={styles.pillRow}>
                              {rec.isDuplicate ? (
                                <View style={styles.dupBadge}>
                                  <Text style={styles.dupBadgeText}>Duplicate</Text>
                                </View>
                              ) : null}
                              <View style={styles.confBadge}>
                                <Text style={styles.confBadgeText}>{confidencePct}%</Text>
                              </View>
                            </View>
                          </View>

                          {!isEditing ? (
                            <>
                              <Text style={styles.recordTitle}>{formatRecordHeadline(rec)}</Text>
                              {subtext ? <Text style={styles.recordSub}>{subtext}</Text> : null}
                              {rec.duplicateReason ? (
                                <Text style={styles.dupReason}>{rec.duplicateReason}</Text>
                              ) : null}
                              <Text style={styles.originalSnippet} numberOfLines={2}>
                                Source excerpt: {rec.originalValue}
                              </Text>

                              <View style={styles.recordActions}>
                                <Pressable
                                  onPress={() => void handleReviewAction(rec.id, "accepted")}
                                  style={[styles.chipBtn, isAccepted && styles.chipBtnAcceptActive]}
                                >
                                  <Text
                                    style={[
                                      styles.chipBtnText,
                                      isAccepted && styles.chipBtnTextActive,
                                    ]}
                                  >
                                    {isAccepted ? "Accepted" : "Accept"}
                                  </Text>
                                </Pressable>
                                <Pressable onPress={() => startEditRecord(rec)} style={styles.chipBtn}>
                                  <Text style={styles.chipBtnText}>Edit</Text>
                                </Pressable>
                                <Pressable
                                  onPress={() => void handleReviewAction(rec.id, "rejected")}
                                  style={[styles.chipBtn, isRejected && styles.chipBtnRejectActive]}
                                >
                                  <Text
                                    style={[
                                      styles.chipBtnText,
                                      isRejected && styles.chipBtnRejectText,
                                    ]}
                                  >
                                    {isRejected ? "Rejected" : "Reject"}
                                  </Text>
                                </Pressable>
                              </View>
                            </>
                          ) : (
                            <View style={styles.editForm}>
                              {rec.category === "professional_summary" ? (
                                <TextInput
                                  multiline
                                  value={String(editDraft.summary ?? "")}
                                  onChangeText={(t) => setEditDraft({ summary: t })}
                                  style={[styles.input, styles.multilineInput]}
                                  placeholder="Professional summary"
                                />
                              ) : rec.category === "experience" ? (
                                <>
                                  <TextInput
                                    value={String(editDraft.title ?? "")}
                                    onChangeText={(t) => setEditDraft((p) => ({ ...p, title: t }))}
                                    style={styles.input}
                                    placeholder="Job title"
                                  />
                                  <TextInput
                                    value={String(editDraft.company ?? "")}
                                    onChangeText={(t) => setEditDraft((p) => ({ ...p, company: t }))}
                                    style={styles.input}
                                    placeholder="Company"
                                  />
                                  <TextInput
                                    value={String(editDraft.startDate ?? "")}
                                    onChangeText={(t) => setEditDraft((p) => ({ ...p, startDate: t }))}
                                    style={styles.input}
                                    placeholder="Start date"
                                  />
                                  <TextInput
                                    multiline
                                    value={String(editDraft.description ?? "")}
                                    onChangeText={(t) => setEditDraft((p) => ({ ...p, description: t }))}
                                    style={[styles.input, styles.multilineInput]}
                                    placeholder="Description / highlights"
                                  />
                                </>
                              ) : rec.category === "education" ? (
                                <>
                                  <TextInput
                                    value={String(editDraft.institution ?? "")}
                                    onChangeText={(t) => setEditDraft((p) => ({ ...p, institution: t }))}
                                    style={styles.input}
                                    placeholder="Institution"
                                  />
                                  <TextInput
                                    value={String(editDraft.degree ?? "")}
                                    onChangeText={(t) => setEditDraft((p) => ({ ...p, degree: t }))}
                                    style={styles.input}
                                    placeholder="Degree"
                                  />
                                </>
                              ) : rec.category === "technical_skill" || rec.category === "soft_skill" || rec.category === "language" ? (
                                <TextInput
                                  value={String(editDraft.name ?? "")}
                                  onChangeText={(t) => setEditDraft((p) => ({ ...p, name: t }))}
                                  style={styles.input}
                                  placeholder="Name"
                                />
                              ) : rec.category === "personal_info" ? (
                                <>
                                  <TextInput
                                    value={String(editDraft.fullName ?? "")}
                                    onChangeText={(t) => setEditDraft((p) => ({ ...p, fullName: t }))}
                                    style={styles.input}
                                    placeholder="Full name"
                                  />
                                  <TextInput
                                    value={String(editDraft.headline ?? "")}
                                    onChangeText={(t) => setEditDraft((p) => ({ ...p, headline: t }))}
                                    style={styles.input}
                                    placeholder="Headline"
                                  />
                                </>
                              ) : (
                                <TextInput
                                  value={String(editDraft.title ?? "")}
                                  onChangeText={(t) => setEditDraft((p) => ({ ...p, title: t }))}
                                  style={styles.input}
                                  placeholder="Title"
                                />
                              )}

                              <View style={styles.recordActions}>
                                <Pressable
                                  onPress={() => void saveEditRecord(rec)}
                                  style={[styles.chipBtn, styles.chipBtnAcceptActive]}
                                >
                                  <Text style={[styles.chipBtnText, styles.chipBtnTextActive]}>Save edit</Text>
                                </Pressable>
                                <Pressable onPress={() => setEditingRecordId(null)} style={styles.chipBtn}>
                                  <Text style={styles.chipBtnText}>Cancel</Text>
                                </Pressable>
                              </View>
                            </View>
                          )}
                        </View>
                      );
                    })
                  )}
                </>
              ) : (
                <>
                  <View style={styles.modeRow}>
                    <FilterPill
                      label="LinkedIn PDF"
                      active={sourceMode === "linkedin_pdf"}
                      onPress={() => {
                        setSourceMode("linkedin_pdf");
                        setErrorMsg(null);
                      }}
                    />
                    <FilterPill
                      label="Paste LinkedIn Text"
                      active={sourceMode === "linkedin_text"}
                      onPress={() => {
                        setSourceMode("linkedin_text");
                        setErrorMsg(null);
                      }}
                    />
                  </View>

                  {sourceMode === "linkedin_pdf" ? (
                    <View style={styles.sourceBox}>
                      <Text style={styles.recordTitle}>Upload LinkedIn Profile PDF</Text>
                      <Text style={styles.cardSub}>
                        On LinkedIn, open your profile → More → Save to PDF, then select that file here (max 5 MB).
                      </Text>
                      <SecondaryButton
                        title={selectedFile ? `Selected: ${selectedFile.name}` : "Choose LinkedIn PDF"}
                        onPress={() => void handlePickPdf()}
                      />
                    </View>
                  ) : (
                    <View style={styles.sourceBox}>
                      <Text style={styles.recordTitle}>Paste LinkedIn Profile Text</Text>
                      <Text style={styles.cardSub}>
                        Paste sections from your About, Experience, Education, Skills, Certifications, or Languages.
                      </Text>
                      <TextInput
                        multiline
                        value={pastedText}
                        onChangeText={setPastedText}
                        placeholder="Paste your LinkedIn profile content here (at least 40 characters)..."
                        placeholderTextColor={weResumeColors.textMuted}
                        style={[styles.input, styles.textArea]}
                        textAlignVertical="top"
                      />
                    </View>
                  )}

                  <Pressable
                    onPress={() => setConsentAccepted((prev) => !prev)}
                    style={[styles.consentBox, consentAccepted && styles.consentBoxActive]}
                  >
                    <View style={[styles.checkbox, consentAccepted && styles.checkboxChecked]}>
                      {consentAccepted ? <Text style={styles.checkboxMark}>✓</Text> : null}
                    </View>
                    <Text style={styles.consentText}>
                      I explicitly consent to WeResume extracting structured career records from this document using AI.
                      My raw document text is deleted after extraction, and nothing saves until I approve.
                    </Text>
                  </Pressable>

                  <PrimaryButton
                    title="Extract & review profile records"
                    onPress={() => void handleStartImport()}
                    loading={importing}
                    disabled={!consentAccepted}
                  />
                </>
              )}
            </ScrollView>

            {activeJob && activeJob.status === "review_required" && completedCount === null ? (
              <View style={styles.stickyFooter}>
                <PrimaryButton
                  title={`Save ${approvedCount} approved record(s)`}
                  onPress={() => void handleSaveApproved()}
                  loading={savingReview}
                />
                <Pressable onPress={() => void handleDiscardJob()} style={styles.discardBtn}>
                  <Text style={styles.discardText}>Discard import</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  linkedinCard: {
    backgroundColor: weResumeColors.surfaceSoftTint,
    borderRadius: weResumeRadii.card,
    borderWidth: 1,
    borderColor: weResumeColors.border,
    padding: 13,
    gap: 10,
  },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  titleCopy: { flex: 1, gap: 1 },
  cardHeading: { fontFamily: weResumeFonts.semiBold, fontSize: 13, color: weResumeColors.textPrimary },
  cardSub: { fontFamily: weResumeFonts.regular, fontSize: 11, color: weResumeColors.textSecondary, lineHeight: 16 },
  provenanceNote: { fontFamily: weResumeFonts.regular, fontSize: 10.5, color: weResumeColors.textMuted, lineHeight: 15 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: weResumeRadii.pill },
  badgeSuccess: { backgroundColor: weResumeColors.successSoft },
  badgeAccent: { backgroundColor: weResumeColors.accentSoft },
  badgeDanger: { backgroundColor: weResumeColors.dangerSoft },
  badgeNeutral: { backgroundColor: weResumeColors.surfaceRaised },
  badgeText: { fontFamily: weResumeFonts.semiBold, fontSize: 9.5 },
  badgeTextSuccess: { color: weResumeColors.success },
  badgeTextAccent: { color: weResumeColors.accent },
  badgeTextDanger: { color: weResumeColors.danger },
  badgeTextNeutral: { color: weResumeColors.textSecondary },
  actionRow: { flexDirection: "row", gap: 8 },
  actionBtnPrimary: {
    flex: 1,
    backgroundColor: weResumeColors.accent,
    borderRadius: weResumeRadii.buttonSecondary,
    paddingVertical: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtnPrimaryText: { fontFamily: weResumeFonts.semiBold, fontSize: 11.5, color: weResumeColors.white },
  actionBtnSecondary: {
    flex: 1,
    backgroundColor: weResumeColors.surface,
    borderColor: weResumeColors.border,
    borderWidth: 1,
    borderRadius: weResumeRadii.buttonSecondary,
    paddingVertical: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtnSecondaryText: { fontFamily: weResumeFonts.medium, fontSize: 11.5, color: weResumeColors.textPrimary },
  actionBtnDanger: {
    backgroundColor: weResumeColors.dangerSoft,
    borderRadius: weResumeRadii.buttonSecondary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtnDangerText: { fontFamily: weResumeFonts.medium, fontSize: 11.5, color: weResumeColors.danger },
  pressed: { opacity: 0.8 },
  completedBanner: {
    backgroundColor: weResumeColors.successSoft,
    borderRadius: weResumeRadii.buttonSecondary,
    padding: 10,
    gap: 4,
  },
  completedText: { fontFamily: weResumeFonts.medium, fontSize: 11, color: weResumeColors.success },
  errorBox: {
    backgroundColor: weResumeColors.dangerSoft,
    borderRadius: weResumeRadii.buttonSecondary,
    padding: 10,
  },
  errorText: { fontFamily: weResumeFonts.regular, fontSize: 11, color: weResumeColors.danger, lineHeight: 16 },
  linkText: { fontFamily: weResumeFonts.semiBold, fontSize: 12, color: weResumeColors.accent },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(37, 25, 35, 0.45)", justifyContent: "flex-end" },
  modalSheet: {
    backgroundColor: weResumeColors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "90%",
    paddingTop: 18,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: weResumeColors.borderSubtle,
  },
  modalTitle: { fontFamily: weResumeFonts.semiBold, fontSize: 16, color: weResumeColors.textPrimary },
  modalSubtitle: { fontFamily: weResumeFonts.regular, fontSize: 11.5, color: weResumeColors.textSecondary },
  modalScroll: { maxHeight: 540 },
  modalScrollContent: { padding: 20, gap: 14 },
  modeRow: { flexDirection: "row", gap: 8 },
  sourceBox: {
    backgroundColor: weResumeColors.surface,
    borderRadius: weResumeRadii.card,
    borderWidth: 1,
    borderColor: weResumeColors.border,
    padding: 14,
    gap: 10,
  },
  input: {
    backgroundColor: weResumeColors.background,
    borderColor: weResumeColors.border,
    borderWidth: 1,
    borderRadius: weResumeRadii.buttonSecondary,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: weResumeFonts.regular,
    fontSize: 12,
    color: weResumeColors.textPrimary,
  },
  textArea: { minHeight: 140 },
  multilineInput: { minHeight: 74 },
  consentBox: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: weResumeColors.surface,
    borderColor: weResumeColors.border,
    borderWidth: 1,
    borderRadius: weResumeRadii.card,
    padding: 12,
    alignItems: "flex-start",
  },
  consentBoxActive: { borderColor: weResumeColors.success, backgroundColor: weResumeColors.successSoft },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: weResumeColors.textSecondary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  checkboxChecked: { backgroundColor: weResumeColors.success, borderColor: weResumeColors.success },
  checkboxMark: { color: weResumeColors.white, fontFamily: weResumeFonts.bold, fontSize: 12 },
  consentText: { flex: 1, fontFamily: weResumeFonts.regular, fontSize: 11, color: weResumeColors.textPrimary, lineHeight: 16 },
  loadingCard: {
    backgroundColor: weResumeColors.surface,
    borderRadius: weResumeRadii.card,
    padding: 24,
    alignItems: "center",
    gap: 10,
  },
  successCard: {
    backgroundColor: weResumeColors.surface,
    borderRadius: weResumeRadii.card,
    padding: 20,
    gap: 12,
  },
  loadingTitle: { fontFamily: weResumeFonts.semiBold, fontSize: 15, color: weResumeColors.textPrimary },
  summaryStrip: {
    backgroundColor: weResumeColors.surfaceRaised,
    borderRadius: weResumeRadii.buttonSecondary,
    padding: 11,
    gap: 4,
  },
  summaryStripText: { fontFamily: weResumeFonts.semiBold, fontSize: 11.5, color: weResumeColors.textPrimary },
  missingNote: { fontFamily: weResumeFonts.regular, fontSize: 10.5, color: weResumeColors.textSecondary },
  recordCard: {
    backgroundColor: weResumeColors.surface,
    borderRadius: weResumeRadii.card,
    borderWidth: 1,
    borderColor: weResumeColors.border,
    padding: 13,
    gap: 6,
  },
  recordAccepted: { borderColor: weResumeColors.success },
  recordRejected: { opacity: 0.55 },
  recordCategory: { fontFamily: weResumeFonts.semiBold, fontSize: 10, color: weResumeColors.textSecondary, textTransform: "uppercase" },
  pillRow: { flexDirection: "row", gap: 6, alignItems: "center" },
  dupBadge: { backgroundColor: weResumeColors.warningSoft, borderRadius: weResumeRadii.pill, paddingHorizontal: 7, paddingVertical: 2 },
  dupBadgeText: { fontFamily: weResumeFonts.semiBold, fontSize: 9.5, color: weResumeColors.warning },
  confBadge: { backgroundColor: weResumeColors.surfaceRaised, borderRadius: weResumeRadii.pill, paddingHorizontal: 7, paddingVertical: 2 },
  confBadgeText: { fontFamily: weResumeFonts.medium, fontSize: 9.5, color: weResumeColors.textPrimary },
  recordTitle: { fontFamily: weResumeFonts.semiBold, fontSize: 13, color: weResumeColors.textPrimary },
  recordSub: { fontFamily: weResumeFonts.regular, fontSize: 11, color: weResumeColors.textSecondary, lineHeight: 16 },
  dupReason: { fontFamily: weResumeFonts.medium, fontSize: 10.5, color: weResumeColors.warning },
  originalSnippet: { fontFamily: weResumeFonts.regular, fontSize: 10, color: weResumeColors.textMuted },
  recordActions: { flexDirection: "row", gap: 8, marginTop: 4 },
  chipBtn: {
    borderRadius: weResumeRadii.actionChip,
    borderWidth: 1,
    borderColor: weResumeColors.border,
    backgroundColor: weResumeColors.surfaceSoftTint,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipBtnAcceptActive: { backgroundColor: weResumeColors.success, borderColor: weResumeColors.success },
  chipBtnRejectActive: { backgroundColor: weResumeColors.dangerSoft, borderColor: weResumeColors.danger },
  chipBtnText: { fontFamily: weResumeFonts.medium, fontSize: 11, color: weResumeColors.textPrimary },
  chipBtnTextActive: { color: weResumeColors.white },
  chipBtnRejectText: { color: weResumeColors.danger },
  editForm: { gap: 8, marginTop: 4 },
  stickyFooter: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 24,
    borderTopWidth: 1,
    borderTopColor: weResumeColors.borderSubtle,
    backgroundColor: weResumeColors.surface,
    gap: 8,
  },
  discardBtn: { alignItems: "center", paddingVertical: 6 },
  discardText: { fontFamily: weResumeFonts.medium, fontSize: 12, color: weResumeColors.danger },
});
