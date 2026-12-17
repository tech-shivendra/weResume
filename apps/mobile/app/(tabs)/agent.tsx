import { useQuery, useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { FilterPill, PrimaryButton } from "../../src/components/WeResumeButtons";
import { WeResumeCard, WeResumeEyebrow, WeResumeHeadline, WeResumeSubtitle } from "../../src/components/WeResumeCard";
import { WeResumeScreen } from "../../src/components/WeResumeScreen";
import { resolveAiKnowledgeCardState } from "../../src/lib/agentContextState";
import { runGuardedUiAction } from "../../src/lib/uiError";
import { ApiError, weResumeApi } from "../../src/services/apiClient";
import { weResumeColors, weResumeFonts, weResumeRadii } from "../../src/theme/tokens";

const SUGGESTED_PROMPTS = [
  "Review my resume",
  "Build a 30-day roadmap",
  "What skills am I missing?",
  "Prepare interview questions",
];

export default function AiCareerAgentScreen() {
  const queryClient = useQueryClient();
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [refreshingKb, setRefreshingKb] = useState(false);
  const [savingGoals, setSavingGoals] = useState(false);
  const [managingChat, setManagingChat] = useState(false);
  const [kbExpanded, setKbExpanded] = useState(false);
  const [goalsDraft, setGoalsDraft] = useState("");
  const [lastFailedText, setLastFailedText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const chatLockRef = useRef(false);
  const goalsLockRef = useRef(false);

  const profileQuery = useQuery({
    queryKey: ["career-profile"],
    queryFn: weResumeApi.getCareerProfile,
  });

  const aiContextQuery = useQuery({
    queryKey: ["ai-context"],
    queryFn: weResumeApi.getAiContext,
  });

  const convsQuery = useQuery({
    queryKey: ["ai-conversations"],
    queryFn: weResumeApi.getConversations,
  });

  useEffect(() => {
    const first = convsQuery.data?.conversations?.[0];
    if (first && !activeConvId) {
      setActiveConvId(first.id);
    }
  }, [convsQuery.data, activeConvId]);

  const threadQuery = useQuery({
    queryKey: ["ai-thread", activeConvId],
    queryFn: () => weResumeApi.getConversation(activeConvId!),
    enabled: Boolean(activeConvId),
  });

  async function ensureConversation(): Promise<string> {
    if (activeConvId) return activeConvId;
    const created = await weResumeApi.createConversation("Career Copilot");
    setActiveConvId(created.conversation.id);
    await queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
    return created.conversation.id;
  }

  async function handleSend(textToSend?: string) {
    const messageText = (textToSend ?? draft).trim();
    if (!messageText) return;
    setErrorMsg(null);
    setLastFailedText(null);
    setSending(true);
    if (!textToSend) setDraft("");

    try {
      const convId = await ensureConversation();
      await weResumeApi.sendMessage(convId, messageText);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["ai-thread", convId] }),
        queryClient.invalidateQueries({ queryKey: ["ai-conversations"] }),
      ]);
    } catch (err) {
      setLastFailedText(messageText);
      setErrorMsg(err instanceof ApiError ? err.message : "Failed to get response. Tap retry.");
    } finally {
      setSending(false);
    }
  }

  async function handleNewChat() {
    await runGuardedUiAction({
      lockRef: chatLockRef,
      setBusy: setManagingChat,
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not start a new conversation right now.",
      action: async () => {
        const created = await weResumeApi.createConversation("Career Copilot");
        setActiveConvId(created.conversation.id);
        await queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
      },
    });
  }

  async function handleClearChat() {
    if (!activeConvId) return;
    await runGuardedUiAction({
      lockRef: chatLockRef,
      setBusy: setManagingChat,
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not clear conversation right now.",
      action: async () => {
        await weResumeApi.deleteConversation(activeConvId);
        setActiveConvId(null);
        await queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
      },
    });
  }

  async function handleRefreshKnowledgeBase() {
    setRefreshingKb(true);
    setErrorMsg(null);
    try {
      await weResumeApi.refreshAiContext();
      await queryClient.invalidateQueries({ queryKey: ["ai-context"] });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not refresh AI knowledge base.");
    } finally {
      setRefreshingKb(false);
    }
  }

  async function handleSaveLearningGoals() {
    const goals = goalsDraft
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (goals.length === 0) {
      setErrorMsg("Enter at least one learning goal separated by commas.");
      return;
    }
    await runGuardedUiAction({
      lockRef: goalsLockRef,
      setBusy: setSavingGoals,
      setError: setErrorMsg,
      showAlert: Alert.alert,
      fallbackMessage: "Could not save learning goals to your AI context.",
      action: async () => {
        await weResumeApi.updateAiContext({ learningGoals: goals });
        await queryClient.invalidateQueries({ queryKey: ["ai-context"] });
      },
      onSuccess: () => {
        setGoalsDraft("");
      },
    });
  }

  const unified = profileQuery.data;
  const kbCtx = aiContextQuery.data;
  const kbCardState = resolveAiKnowledgeCardState({
    profileLoading: profileQuery.isLoading,
    profileError: profileQuery.isError,
    aiContextLoading: aiContextQuery.isLoading,
    aiContextError: aiContextQuery.isError,
    profileData: unified,
    aiContextData: kbCtx,
    errorMessage:
      profileQuery.error instanceof Error
        ? profileQuery.error.message
        : aiContextQuery.error instanceof Error
          ? aiContextQuery.error.message
          : null,
  });
  const messages = threadQuery.data?.messages ?? [];

  return (
    <WeResumeScreen>
      <View style={styles.rowBetween}>
        <View style={styles.flex}>
          <WeResumeHeadline>Career Copilot</WeResumeHeadline>
          <WeResumeSubtitle>RAG-grounded assistant using your verified career context.</WeResumeSubtitle>
        </View>
        <View style={styles.headerActions}>
          <Pressable onPress={() => void handleNewChat()} disabled={managingChat}>
            <Text style={styles.accentLink}>New</Text>
          </Pressable>
          {activeConvId ? (
            <Pressable onPress={() => void handleClearChat()} disabled={managingChat}>
              <Text style={styles.mutedLink}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Persistent Knowledge Base Context Card matching Figma 2:117 */}
      <WeResumeCard>
        <View style={styles.rowBetween}>
          <WeResumeEyebrow>ACTIVE RAG KNOWLEDGE BASE</WeResumeEyebrow>
          <View style={styles.headerActions}>
            <Pressable onPress={() => void handleRefreshKnowledgeBase()}>
              <Text style={styles.accentLink}>{refreshingKb ? "Indexing..." : "Refresh KB"}</Text>
            </Pressable>
            <Pressable onPress={() => setKbExpanded((v) => !v)}>
              <Text style={styles.mutedLink}>{kbExpanded ? "Hide" : "Inspect"}</Text>
            </Pressable>
          </View>
        </View>
        {kbCardState.status === "loading" ? (
          <View style={styles.kbLoadingRow}>
            <ActivityIndicator size="small" color={weResumeColors.accent} />
            <Text style={styles.mutedText}>Loading your verified career context…</Text>
          </View>
        ) : kbCardState.status === "error" ? (
          <View style={styles.errorRow}>
            <Text style={styles.errorText}>{kbCardState.message}</Text>
            <Pressable
              onPress={() => {
                void profileQuery.refetch();
                void aiContextQuery.refetch();
              }}
            >
              <Text style={styles.accentLink}>Retry</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <Text style={styles.contextMain}>{kbCardState.contextLine}</Text>
            <Text style={styles.mutedText}>{kbCardState.metricsLine}</Text>
          </>
        )}

        {kbExpanded && kbCtx?.snapshot?.contextJson?.careerProfile ? (
          <View style={styles.kbInspector}>
            <Text style={styles.kbLine}>
              Primary skills: {(kbCtx.snapshot.contextJson.careerProfile.primarySkills ?? []).join(", ") || "None verified yet"}
            </Text>
            <Text style={styles.kbLine}>
              Projects indexed: {(kbCtx.snapshot.contextJson.careerProfile.projects ?? []).slice(0, 4).join(", ") || "None yet"}
            </Text>
            <Text style={styles.kbLine}>
              Development areas: {(kbCtx.snapshot.contextJson.careerProfile.developmentAreas ?? []).slice(0, 2).join("; ") || "Up to date"}
            </Text>
            <TextInput
              value={goalsDraft}
              onChangeText={setGoalsDraft}
              placeholder={`Learning goals (current: ${(kbCtx.snapshot.contextJson.careerProfile.learningGoals ?? []).join(", ") || "none"})`}
              placeholderTextColor={weResumeColors.textMuted}
              style={styles.input}
            />
            {goalsDraft.trim() ? (
              <Pressable onPress={() => void handleSaveLearningGoals()} disabled={savingGoals}>
                <Text style={styles.accentLink}>
                  {savingGoals ? "Saving learning goals..." : "Save learning goals to AI context"}
                </Text>
              </Pressable>
            ) : null}
            {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
          </View>
        ) : null}
      </WeResumeCard>

      {/* Messages */}
      {threadQuery.isLoading ? (
        <ActivityIndicator color={weResumeColors.accent} />
      ) : (
        messages.map((m) => (
          <WeResumeCard key={m.id}>
            <Text style={m.role === "user" ? styles.userMsg : styles.aiMsg}>{m.content}</Text>
            {m.role === "assistant" && Array.isArray(m.evidenceRefs) && m.evidenceRefs.length > 0 ? (
              <Text style={styles.evidenceText}>
                Evidence: {(m.evidenceRefs as Array<{ label: string; source: string }>).map((e) => `${e.label} (${e.source})`).join(" · ")}
              </Text>
            ) : null}
          </WeResumeCard>
        ))
      )}

      {/* Suggested prompts matching Figma 2:126 */}
      <WeResumeCard>
        <WeResumeEyebrow>TRY ASKING</WeResumeEyebrow>
        <View style={styles.chipWrap}>
          {SUGGESTED_PROMPTS.map((prompt) => (
            <FilterPill
              key={prompt}
              label={prompt}
              active={false}
              onPress={() => void handleSend(prompt)}
            />
          ))}
        </View>
      </WeResumeCard>

      {/* Message composer matching Figma 2:133 */}
      <WeResumeCard>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Ask anything about your career…"
          placeholderTextColor={weResumeColors.textMuted}
          multiline
          style={styles.input}
        />
        {errorMsg ? (
          <View style={styles.errorRow}>
            <Text style={styles.errorText}>{errorMsg}</Text>
            {lastFailedText ? (
              <Pressable onPress={() => void handleSend(lastFailedText)}>
                <Text style={styles.accentLink}>Retry</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <PrimaryButton title="Send message" onPress={() => void handleSend()} loading={sending} />
        <Text style={styles.disclaimer}>AI responses are guidance, not a hiring guarantee.</Text>
      </WeResumeCard>
    </WeResumeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  headerActions: { flexDirection: "row", gap: 12, paddingTop: 6 },
  accentLink: { fontFamily: weResumeFonts.semiBold, fontSize: 12, color: weResumeColors.accent },
  mutedLink: { fontFamily: weResumeFonts.medium, fontSize: 12, color: weResumeColors.textSecondary },
  contextMain: { fontFamily: weResumeFonts.regular, fontSize: 11.5, color: weResumeColors.textPrimary },
  mutedText: { fontFamily: weResumeFonts.regular, fontSize: 10.5, color: weResumeColors.textSecondary },
  userMsg: { fontFamily: weResumeFonts.semiBold, fontSize: 13, color: weResumeColors.textPrimary },
  aiMsg: { fontFamily: weResumeFonts.regular, fontSize: 12.5, lineHeight: 19, color: weResumeColors.textPrimary },
  kbInspector: { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: weResumeColors.borderSubtle, gap: 6 },
  kbLoadingRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  kbLine: { fontFamily: weResumeFonts.regular, fontSize: 11, color: weResumeColors.textPrimary, lineHeight: 16 },
  evidenceText: { fontFamily: weResumeFonts.regular, fontSize: 10, color: weResumeColors.textSecondary },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  input: {
    backgroundColor: weResumeColors.background,
    borderColor: weResumeColors.border,
    borderWidth: 1,
    borderRadius: weResumeRadii.buttonSecondary,
    paddingHorizontal: 13,
    paddingVertical: 11,
    minHeight: 54,
    fontFamily: weResumeFonts.regular,
    fontSize: 12.5,
    color: weResumeColors.textPrimary,
    textAlignVertical: "top",
  },
  errorRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  errorText: { fontFamily: weResumeFonts.medium, fontSize: 11, color: weResumeColors.danger, flex: 1 },
  disclaimer: { fontFamily: weResumeFonts.regular, fontSize: 9.5, color: weResumeColors.textSecondary },
});
