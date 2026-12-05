import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { FilterPill, PrimaryButton, SecondaryButton } from "../../src/components/NovaButtons";
import { NovaCard, NovaHeadline, NovaSubtitle } from "../../src/components/NovaCard";
import { NovaScreen } from "../../src/components/NovaScreen";
import { runGuardedUiAction } from "../../src/lib/uiError";
import { ApiError, novaApi } from "../../src/services/apiClient";
import { novaColors, novaFonts, novaRadii } from "../../src/theme/tokens";

const SOURCE_LABELS: Record<string, string> = {
  adzuna: "Adzuna",
  greenhouse: "Greenhouse",
  lever: "Lever",
  remotive: "Remotive",
  user_submitted: "Added by you",
};

function formatSalaryBadge(job: Record<string, any>): string | null {
  const min = typeof job.salaryMin === "number" ? job.salaryMin : null;
  const max = typeof job.salaryMax === "number" ? job.salaryMax : null;
  if (!min && !max) return null;
  const currency = job.currency === "INR" ? "₹" : job.currency === "EUR" ? "€" : job.currency === "GBP" ? "£" : "$";
  const fmt = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
  if (min && max && min !== max) return `${currency}${fmt(min)}–${currency}${fmt(max)}`;
  return `${currency}${fmt(min ?? max ?? 0)}`;
}

function formatPostedDate(raw?: string | null): string | null {
  if (!raw) return null;
  const ts = Date.parse(raw);
  if (Number.isNaN(ts)) return null;
  const days = Math.max(0, Math.floor((Date.now() - ts) / 86_400_000));
  if (days === 0) return "Today";
  if (days === 1) return "1d ago";
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}

export default function JobsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<"all" | "remote" | "internship" | "entry_level" | "saved">("all");
  const [refreshingFeed, setRefreshingFeed] = useState(false);
  const [savingJobId, setSavingJobId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("Bengaluru / Remote");
  const [skillsText, setSkillsText] = useState("React, TypeScript, Testing");
  const [description, setDescription] = useState("");
  const [applyUrl, setApplyUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const feedLockRef = useRef(false);
  const saveLockRef = useRef(false);

  const { data, isLoading, error, refetch, isRefetching } = useQuery({
    queryKey: ["jobs", search, activeFilter],
    queryFn: () =>
      novaApi.getJobs({
        q: search.trim() || undefined,
        workMode: activeFilter === "remote" ? "remote" : undefined,
        employmentType: activeFilter === "internship" ? "internship" : undefined,
        entryLevel: activeFilter === "entry_level",
        savedOnly: activeFilter === "saved",
      }),
  });

  async function handleToggleSave(jobId: string, currentlySaved: boolean) {
    await runGuardedUiAction({
      lockRef: saveLockRef,
      setBusy: (b) => setSavingJobId(b ? jobId : null),
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not update saved job state. Please try again.",
      action: async () => {
        await novaApi.toggleSaveJob(jobId, !currentlySaved);
        await queryClient.invalidateQueries({ queryKey: ["jobs"] });
      },
    });
  }

  async function handleRefreshLiveFeed() {
    await runGuardedUiAction({
      lockRef: feedLockRef,
      setBusy: setRefreshingFeed,
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not refresh live job openings right now.",
      action: async () => {
        await novaApi.refreshJobs(search.trim() || undefined);
        await queryClient.invalidateQueries({ queryKey: ["jobs"] });
      },
    });
  }

  async function handleSubmitJob() {
    setErrorMsg(null);
    if (!title.trim() || !company.trim() || description.trim().length < 20) {
      setErrorMsg("Enter title, company, and a description (20+ chars).");
      return;
    }
    setSubmitting(true);
    try {
      await novaApi.submitJob({
        title: title.trim(),
        company: company.trim(),
        location: location.trim() || "Remote",
        workMode: "remote",
        employmentType: "full_time",
        requiredSkills: skillsText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        description: description.trim(),
        applyUrl: applyUrl.trim() || null,
      });
      await queryClient.invalidateQueries({ queryKey: ["jobs"] });
      setAddOpen(false);
      setTitle("");
      setCompany("");
      setDescription("");
      setApplyUrl("");
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not save job listing.");
    } finally {
      setSubmitting(false);
    }
  }

  const allJobs = (data?.jobs as Array<Record<string, any>>) ?? [];
  const jobs = activeFilter === "saved" ? allJobs.filter((j) => j.isSaved) : allJobs;
  const meta = (data?.meta as Record<string, any> | undefined) ?? undefined;

  return (
    <NovaScreen refreshing={isRefetching || refreshingFeed} onRefresh={() => void handleRefreshLiveFeed()}>
      <NovaHeadline>Find your next role</NovaHeadline>
      <NovaSubtitle>Verified openings matched to your skills and projects.</NovaSubtitle>

      {/* Search & filters card matching Figma 2:85 */}
      <NovaCard>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search role, company or keyword"
          placeholderTextColor={novaColors.textMuted}
          style={styles.input}
        />
        <View style={styles.filterRow}>
          <FilterPill label="For you" active={activeFilter === "all"} onPress={() => setActiveFilter("all")} />
          <FilterPill label="Remote" active={activeFilter === "remote"} onPress={() => setActiveFilter("remote")} />
          <FilterPill label="Internship" active={activeFilter === "internship"} onPress={() => setActiveFilter("internship")} />
          <FilterPill label="Entry-Level" active={activeFilter === "entry_level"} onPress={() => setActiveFilter("entry_level")} />
          <FilterPill label="Saved" active={activeFilter === "saved"} onPress={() => setActiveFilter("saved")} />
        </View>
      </NovaCard>

      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>Live Openings ({jobs.length})</Text>
        <View style={styles.filterRow}>
          <Pressable onPress={() => void handleRefreshLiveFeed()} disabled={refreshingFeed}>
            <Text style={styles.accentLink}>{refreshingFeed ? "Syncing..." : "Refresh"}</Text>
          </Pressable>
          <Pressable onPress={() => setAddOpen(true)}>
            <Text style={styles.accentLink}>+ Add job</Text>
          </Pressable>
        </View>
      </View>

      {errorMsg && !addOpen ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

      {isLoading ? (
        <ActivityIndicator color={novaColors.accent} />
      ) : error ? (
        <NovaCard>
          <Text style={styles.jobTitle}>Unable to load live jobs</Text>
          <Text style={styles.mutedText}>
            {error instanceof Error ? error.message : "Job provider feed is temporarily unreachable."}
          </Text>
          <View style={styles.btnRow}>
            <SecondaryButton title="Retry" onPress={() => void refetch()} />
            <SecondaryButton title="Add job URL" onPress={() => setAddOpen(true)} />
          </View>
        </NovaCard>
      ) : jobs.length === 0 ? (
        <NovaCard>
          <Text style={styles.jobTitle}>No live openings matched</Text>
          <Text style={styles.mutedText}>
            {meta?.emptyReason || "Try clearing filters, refreshing the live feed, or adding a specific job description to score ATS match."}
          </Text>
          <View style={styles.btnRow}>
            <SecondaryButton title="Refresh live feed" onPress={() => void handleRefreshLiveFeed()} />
            <SecondaryButton title="Add job description" onPress={() => setAddOpen(true)} />
          </View>
        </NovaCard>
      ) : (
        jobs.map((job) => {
          const sourceLabel = SOURCE_LABELS[String(job.source ?? "")] ?? (job.source ? String(job.source) : "Verified Feed");
          const salaryBadge = formatSalaryBadge(job);
          const postedLabel = formatPostedDate(job.postedAt ?? job.createdAt);
          return (
            <NovaCard key={job.id}>
              <View style={styles.rowBetween}>
                <Text style={styles.matchText}>
                  {job.matchScore}% MATCH · {sourceLabel.toUpperCase()}
                </Text>
                <Pressable
                  onPress={() => void handleToggleSave(job.id, job.isSaved)}
                  disabled={savingJobId === job.id}
                >
                  <Text style={styles.accentLink}>
                    {savingJobId === job.id ? "Saving..." : job.isSaved ? "Saved ♥" : "Save ♡"}
                  </Text>
                </Pressable>
              </View>
              <Text style={styles.jobTitle}>{job.title}</Text>
              <Text style={styles.mutedText}>
                {[job.company, job.location, postedLabel, salaryBadge].filter(Boolean).join("  ·  ")}
              </Text>
              <Text style={styles.skillsText}>
                {(job.requiredSkills as string[]).join(" · ") || "General role skills"}
              </Text>
              {Array.isArray(job.matchReasons) && job.matchReasons[0] ? (
                <Text style={styles.mutedText}>{String(job.matchReasons[0])}</Text>
              ) : null}
              {job.missingSkills?.length ? (
                <Text style={styles.mutedText}>Gap: {(job.missingSkills as string[]).slice(0, 3).join(", ")}</Text>
              ) : null}
              <View style={styles.btnRow}>
                <SecondaryButton
                  title="ATS match"
                  onPress={() =>
                    router.push({
                      pathname: "/ats",
                      params: { title: job.title, jd: job.description },
                    })
                  }
                />
                {job.applyUrl ? (
                  <SecondaryButton
                    title="Apply ↗"
                    onPress={() => void WebBrowser.openBrowserAsync(String(job.applyUrl))}
                  />
                ) : null}
              </View>
            </NovaCard>
          );
        })
      )}

      <Text style={styles.disclaimer}>{data?.disclaimer}</Text>

      <Modal visible={addOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>Add real job opportunity</Text>
              <Pressable onPress={() => setAddOpen(false)}>
                <Text style={styles.accentLink}>Cancel</Text>
              </Pressable>
            </View>
            <TextInput value={title} onChangeText={setTitle} placeholder="Job title" placeholderTextColor={novaColors.textMuted} style={styles.input} />
            <TextInput value={company} onChangeText={setCompany} placeholder="Company name" placeholderTextColor={novaColors.textMuted} style={styles.input} />
            <TextInput value={location} onChangeText={setLocation} placeholder="Location" placeholderTextColor={novaColors.textMuted} style={styles.input} />
            <TextInput value={skillsText} onChangeText={setSkillsText} placeholder="Required skills (comma separated)" placeholderTextColor={novaColors.textMuted} style={styles.input} />
            <TextInput value={applyUrl} onChangeText={setApplyUrl} placeholder="Original job URL (optional)" placeholderTextColor={novaColors.textMuted} autoCapitalize="none" style={styles.input} />
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="Paste job description..."
              placeholderTextColor={novaColors.textMuted}
              multiline
              numberOfLines={4}
              style={[styles.input, styles.textArea]}
            />
            {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
            <PrimaryButton title="Save & score match" onPress={handleSubmitJob} loading={submitting} />
          </View>
        </View>
      </Modal>
    </NovaScreen>
  );
}

const styles = StyleSheet.create({
  input: {
    backgroundColor: novaColors.background,
    borderColor: novaColors.border,
    borderWidth: 1,
    borderRadius: novaRadii.buttonSecondary,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontFamily: novaFonts.regular,
    fontSize: 12.5,
    color: novaColors.textPrimary,
  },
  textArea: { minHeight: 90, textAlignVertical: "top" },
  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectionTitle: { fontFamily: novaFonts.semiBold, fontSize: 14.5, color: novaColors.textPrimary },
  accentLink: { fontFamily: novaFonts.medium, fontSize: 11.5, color: novaColors.accent },
  matchText: { fontFamily: novaFonts.semiBold, fontSize: 10.5, color: novaColors.success },
  jobTitle: { fontFamily: novaFonts.semiBold, fontSize: 15, color: novaColors.textPrimary },
  skillsText: { fontFamily: novaFonts.regular, fontSize: 11.5, color: novaColors.textPrimary },
  mutedText: { fontFamily: novaFonts.regular, fontSize: 10.5, lineHeight: 15, color: novaColors.textSecondary },
  btnRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  disclaimer: { fontFamily: novaFonts.regular, fontSize: 9.5, color: novaColors.textSecondary },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(37, 25, 35, 0.45)", justifyContent: "flex-end" },
  modalCard: { backgroundColor: novaColors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 10 },
  errorText: { fontFamily: novaFonts.medium, fontSize: 11.5, color: novaColors.danger },
});
