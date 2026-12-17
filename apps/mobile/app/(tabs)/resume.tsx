import { TARGET_ROLES } from "@nova/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { FilterPill, PrimaryButton, SecondaryButton } from "../../src/components/WeResumeButtons";
import { WeResumeCard, WeResumeEyebrow, WeResumeHeadline, WeResumeSubtitle } from "../../src/components/WeResumeCard";
import { WeResumeScreen } from "../../src/components/WeResumeScreen";
import { promptDeleteResume } from "../../src/lib/resumeActions";
import { runGuardedUiAction } from "../../src/lib/uiError";
import { ApiError, weResumeApi } from "../../src/services/apiClient";
import { weResumeColors, weResumeFonts, weResumeRadii } from "../../src/theme/tokens";

export default function ResumeBuilderScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const suggestionLockRef = useRef(false);
  const deleteLockRef = useRef(false);
  const [selectedRole, setSelectedRole] = useState<string>("");
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState("");
  const [changeNote, setChangeNote] = useState("Updated summary & section details");
  const [addItemType, setAddItemType] = useState<"experience" | "project" | "education" | "skill" | null>(null);
  const [field1, setField1] = useState("");
  const [field2, setField2] = useState("");
  const [field3, setField3] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["resumes"],
    queryFn: weResumeApi.getResumes,
  });

  const { data: atsData } = useQuery({
    queryKey: ["ats-history"],
    queryFn: weResumeApi.getAtsHistory,
  });

  const resume = data?.resumes?.[0] ?? null;
  const activeVersion = resume?.activeVersion ?? null;
  const pendingSuggestions = (resume?.pendingSuggestions as Array<Record<string, any>>) ?? [];
  const latestAts = atsData?.analyses?.[0] ?? null;

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["resumes"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["career-profile"] }),
    ]);
  }

  async function handleGenerateResume() {
    setBusy(true);
    setErrorMsg(null);
    setSyncNotice(null);
    try {
      const res = await weResumeApi.syncAndBuildResume(
        selectedRole ? { targetRole: selectedRole, title: `${selectedRole} Resume` } : undefined,
      );
      await refreshAll();
      if (res.syncedProviders && res.syncedProviders.length > 0) {
        setSyncNotice(`Synced ${res.syncedProviders.join(", ")} and built latest resume.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not generate resume.");
    } finally {
      setBusy(false);
    }
  }

  async function handleOneClickRebuild() {
    if (!resume) return;
    setBusy(true);
    setErrorMsg(null);
    setSyncNotice(null);
    try {
      const nextRole = selectedRole || resume.targetRole;
      const res = await weResumeApi.syncAndBuildResume({
        title: `${nextRole} Resume`,
        targetRole: nextRole,
      });
      await refreshAll();
      setSyncNotice(
        res.syncedProviders && res.syncedProviders.length > 0
          ? `Synced ${res.syncedProviders.join(", ")} & built Version ${String(res.version.versionNumber).padStart(2, "0")}.`
          : `Rebuilt Version ${String(res.version.versionNumber).padStart(2, "0")} from your latest profile.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not sync & rebuild resume.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSummaryVersion() {
    if (!resume || !activeVersion) return;
    setBusy(true);
    try {
      const nextContent = structuredClone(activeVersion.content);
      nextContent.summary = summaryDraft.trim();
      await weResumeApi.createResumeVersion(resume.id, {
        changeSummary: changeNote.trim() || "Edited professional summary",
        content: nextContent,
        approvalState: "approved",
      });
      await refreshAll();
      setEditModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Failed to save resume version.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveSuggestion(suggestionId: string, action: "accept" | "reject") {
    if (!resume) return;
    await runGuardedUiAction({
      lockRef: suggestionLockRef,
      setBusy,
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not apply resume suggestion right now.",
      action: async () => {
        await weResumeApi.resolveSuggestion(resume.id, suggestionId, { action });
        await refreshAll();
      },
      onSuccess: () => {
        setSyncNotice(
          action === "accept"
            ? "Suggestion approved and saved as a new resume version."
            : "Suggestion dismissed.",
        );
      },
    });
  }

  async function handleAddProfileItem() {
    if (!addItemType || !field1.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      if (addItemType === "experience") {
        await weResumeApi.addExperience({
          title: field1.trim(),
          company: field2.trim() || "Organization",
          startDate: "2025-01",
          isCurrent: true,
          description: field3.trim() || "Delivered key engineering tasks.",
        });
      } else if (addItemType === "project") {
        await weResumeApi.addProject({
          title: field1.trim(),
          description: field2.trim() || "Built end-to-end application.",
          techStack: field3
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        });
      } else if (addItemType === "education") {
        await weResumeApi.addEducation({
          institution: field1.trim(),
          degree: field2.trim() || "B.Tech",
          fieldOfStudy: field3.trim() || "Computer Science",
        });
      } else if (addItemType === "skill") {
        await weResumeApi.addSkill({
          name: field1.trim(),
          level: "developing",
        });
      }

      if (resume) {
        await weResumeApi.generateResume({ title: resume.title, targetRole: resume.targetRole });
      }
      await refreshAll();
      setAddItemType(null);
      setField1("");
      setField2("");
      setField3("");
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not save entry.");
    } finally {
      setBusy(false);
    }
  }

  if (isLoading) {
    return (
      <WeResumeScreen scroll={false} contentStyle={styles.center}>
        <ActivityIndicator color={weResumeColors.accent} size="large" />
      </WeResumeScreen>
    );
  }

  return (
    <WeResumeScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <WeResumeHeadline>Your resume</WeResumeHeadline>
      <WeResumeSubtitle>A living document built from your verified experience.</WeResumeSubtitle>

      {!resume || !activeVersion ? (
        <WeResumeCard>
          <WeResumeEyebrow>LIVING RESUME</WeResumeEyebrow>
          <Text style={styles.cardTitle}>Create your first evidence-backed resume</Text>
          <Text style={styles.mutedText}>
            Works even with a partial profile. Every claim keeps provenance to your synced or entered records.
          </Text>
          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
          <PrimaryButton title="Sync profiles & build resume" onPress={handleGenerateResume} loading={busy} />
        </WeResumeCard>
      ) : (
        <>
          <WeResumeCard>
            <Text style={styles.atsNumber}>
              {latestAts ? latestAts.overallScore : "—"}
            </Text>
            <Text style={styles.mutedText}>
              {latestAts
                ? "ATS compatibility · latest check estimate"
                : "No ATS check run yet · run a check against a job post"}
            </Text>
            <Text style={styles.cardTitle}>
              {resume.targetRole} · Version {String(activeVersion.versionNumber).padStart(2, "0")}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {TARGET_ROLES.slice(0, 6).map((roleOption) => (
                <FilterPill
                  key={roleOption}
                  label={roleOption}
                  active={(selectedRole || resume.targetRole) === roleOption}
                  onPress={() => setSelectedRole(roleOption)}
                />
              ))}
            </View>
            {syncNotice ? <Text style={styles.syncNotice}>{syncNotice}</Text> : null}
            {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
            <PrimaryButton
              title="One-click sync & rebuild resume"
              onPress={() => void handleOneClickRebuild()}
              loading={busy}
            />
            <View style={styles.btnRow}>
              <SecondaryButton
                title="Preview & PDF"
                onPress={() => router.push(`/resume-preview?resumeId=${resume.id}`)}
                disabled={deleting}
              />
              <SecondaryButton title="ATS Check" onPress={() => router.push("/ats")} disabled={deleting} />
              <SecondaryButton
                title={deleting ? "Deleting..." : "Delete resume"}
                disabled={busy || deleting}
                onPress={() =>
                  promptDeleteResume({
                    resumeId: resume.id,
                    resumeTitle: resume.title || `${resume.targetRole} Resume`,
                    lockRef: deleteLockRef,
                    setBusy: setDeleting,
                    setError: setErrorMsg,
                    deleteResume: weResumeApi.deleteResume,
                    alertFn: Alert.alert,
                    onDeleted: async () => {
                      setSyncNotice("Resume deleted.");
                      await refreshAll();
                    },
                  })
                }
              />
            </View>
          </WeResumeCard>

          <WeResumeCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Professional summary</Text>
              <Pressable
                onPress={() => {
                  setSummaryDraft(activeVersion.content.summary ?? "");
                  setEditModalOpen(true);
                }}
              >
                <Text style={styles.accentLink}>Edit →</Text>
              </Pressable>
            </View>
            <Text style={styles.mutedText}>{activeVersion.content.summary}</Text>

            <View style={styles.divider} />

            <View style={styles.sectionRow}>
              <Text style={styles.sectionItem}>
                Experience · {activeVersion.content.experiences?.length ?? 0} entries
              </Text>
              <Pressable onPress={() => setAddItemType("experience")}>
                <Text style={styles.accentLink}>+ Add</Text>
              </Pressable>
            </View>
            <View style={styles.sectionRow}>
              <Text style={styles.sectionItem}>
                Projects · {activeVersion.content.projects?.length ?? 0} entries
              </Text>
              <Pressable onPress={() => setAddItemType("project")}>
                <Text style={styles.accentLink}>+ Add</Text>
              </Pressable>
            </View>
            <View style={styles.sectionRow}>
              <Text style={styles.sectionItem}>
                Technical skills · {activeVersion.content.skills?.length ?? 0} skills
              </Text>
              <Pressable onPress={() => setAddItemType("skill")}>
                <Text style={styles.accentLink}>+ Add</Text>
              </Pressable>
            </View>
            <View style={styles.sectionRow}>
              <Text style={styles.sectionItem}>
                Education · {activeVersion.content.education?.length ?? 0} entry
              </Text>
              <Pressable onPress={() => setAddItemType("education")}>
                <Text style={styles.accentLink}>+ Add</Text>
              </Pressable>
            </View>
          </WeResumeCard>

          {pendingSuggestions.length > 0 ? (
            <WeResumeCard>
              <WeResumeEyebrow>NEW EVIDENCE DETECTED</WeResumeEyebrow>
              <Text style={styles.cardTitle}>{pendingSuggestions[0]!.title}</Text>
              <Text style={styles.mutedText}>
                Source: {pendingSuggestions[0]!.sourceLabel}. Review before adding — WeResume never silently modifies approved resumes.
              </Text>
              <View style={styles.btnRow}>
                <PrimaryButton
                  title="Approve & create version"
                  onPress={() => void handleResolveSuggestion(pendingSuggestions[0]!.id, "accept")}
                  loading={busy}
                  style={styles.flexBtn}
                />
                <SecondaryButton
                  title="Dismiss"
                  onPress={() => void handleResolveSuggestion(pendingSuggestions[0]!.id, "reject")}
                  disabled={busy}
                />
              </View>
            </WeResumeCard>
          ) : null}
        </>
      )}

      {/* Edit Summary Modal */}
      <Modal visible={editModalOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Edit Summary (New Version)</Text>
              <Pressable onPress={() => setEditModalOpen(false)}>
                <Text style={styles.accentLink}>Cancel</Text>
              </Pressable>
            </View>
            <TextInput
              value={summaryDraft}
              onChangeText={setSummaryDraft}
              multiline
              numberOfLines={4}
              style={[styles.input, styles.textArea]}
            />
            <TextInput
              value={changeNote}
              onChangeText={setChangeNote}
              placeholder="Version change note"
              style={styles.input}
            />
            <PrimaryButton title="Save new version" onPress={handleSaveSummaryVersion} loading={busy} />
          </View>
        </View>
      </Modal>

      {/* Add Entry Modal */}
      <Modal visible={Boolean(addItemType)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Add {addItemType}</Text>
              <Pressable onPress={() => setAddItemType(null)}>
                <Text style={styles.accentLink}>Cancel</Text>
              </Pressable>
            </View>
            <TextInput
              value={field1}
              onChangeText={setField1}
              placeholder={
                addItemType === "skill"
                  ? "Skill name (e.g. TypeScript)"
                  : addItemType === "education"
                    ? "Institution name"
                    : addItemType === "experience"
                      ? "Role title"
                      : "Project title"
              }
              placeholderTextColor={weResumeColors.textMuted}
              style={styles.input}
            />
            {addItemType !== "skill" ? (
              <>
                <TextInput
                  value={field2}
                  onChangeText={setField2}
                  placeholder={
                    addItemType === "education"
                      ? "Degree (e.g. B.Tech)"
                      : addItemType === "experience"
                        ? "Company name"
                        : "Project summary"
                  }
                  placeholderTextColor={weResumeColors.textMuted}
                  style={styles.input}
                />
                <TextInput
                  value={field3}
                  onChangeText={setField3}
                  placeholder={
                    addItemType === "education"
                      ? "Field of study"
                      : addItemType === "experience"
                        ? "Key accomplishments"
                        : "Tech stack (comma separated)"
                  }
                  placeholderTextColor={weResumeColors.textMuted}
                  style={styles.input}
                />
              </>
            ) : null}
            {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
            <PrimaryButton title="Save to profile & resume" onPress={handleAddProfileItem} loading={busy} />
          </View>
        </View>
      </Modal>
    </WeResumeScreen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  atsNumber: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 34,
    color: weResumeColors.success,
  },
  cardTitle: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 14,
    color: weResumeColors.textPrimary,
  },
  mutedText: {
    fontFamily: weResumeFonts.regular,
    fontSize: 11.5,
    lineHeight: 17,
    color: weResumeColors.textSecondary,
  },
  btnRow: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap",
  },
  flexBtn: {
    flex: 1,
  },
  rowBetween: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  sectionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 3,
  },
  sectionItem: {
    fontFamily: weResumeFonts.regular,
    fontSize: 12.5,
    color: weResumeColors.textPrimary,
  },
  accentLink: {
    fontFamily: weResumeFonts.semiBold,
    fontSize: 11.5,
    color: weResumeColors.accent,
  },
  divider: {
    height: 1,
    backgroundColor: weResumeColors.border,
    marginVertical: 4,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(37, 25, 35, 0.45)",
    justifyContent: "flex-end",
  },
  modalCard: {
    backgroundColor: weResumeColors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 12,
  },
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
  textArea: {
    minHeight: 96,
    textAlignVertical: "top",
  },
  errorText: {
    fontFamily: weResumeFonts.medium,
    fontSize: 11.5,
    color: weResumeColors.danger,
  },
  syncNotice: {
    fontFamily: weResumeFonts.medium,
    fontSize: 11.5,
    color: weResumeColors.success,
  },
});
