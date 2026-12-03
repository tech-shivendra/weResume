import { useQuery, useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { FilterPill, PrimaryButton } from "../../src/components/NovaButtons";
import { NovaCard, NovaEyebrow, NovaHeadline, NovaSubtitle } from "../../src/components/NovaCard";
import { NovaScreen } from "../../src/components/NovaScreen";
import { ApiError, novaApi } from "../../src/services/apiClient";
import { novaColors, novaFonts, novaRadii } from "../../src/theme/tokens";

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
  const [lastFailedText, setLastFailedText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ["career-profile"],
    queryFn: novaApi.getCareerProfile,
  });

  const convsQuery = useQuery({
    queryKey: ["ai-conversations"],
    queryFn: novaApi.getConversations,
  });

  useEffect(() => {
    const first = convsQuery.data?.conversations?.[0];
    if (first && !activeConvId) {
      setActiveConvId(first.id);
    }
  }, [convsQuery.data, activeConvId]);

  const threadQuery = useQuery({
    queryKey: ["ai-thread", activeConvId],
    queryFn: () => novaApi.getConversation(activeConvId!),
    enabled: Boolean(activeConvId),
  });

  async function ensureConversation(): Promise<string> {
    if (activeConvId) return activeConvId;
    const created = await novaApi.createConversation("Career Copilot");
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
      await novaApi.sendMessage(convId, messageText);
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
    const created = await novaApi.createConversation("Career Copilot");
    setActiveConvId(created.conversation.id);
    await queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
  }

  async function handleClearChat() {
    if (!activeConvId) return;
    await novaApi.deleteConversation(activeConvId);
    setActiveConvId(null);
    await queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
  }

  const unified = profileQuery.data;
  const connectedList = ((unified?.connectedAccounts as Array<Record<string, any>>) ?? [])
    .filter((a) => a.status === "connected")
    .map((a) => a.provider);
  const messages = threadQuery.data?.messages ?? [];

  return (
    <NovaScreen>
      <View style={styles.rowBetween}>
        <View style={styles.flex}>
          <NovaHeadline>Career Copilot</NovaHeadline>
          <NovaSubtitle>Your profile-aware career assistant.</NovaSubtitle>
        </View>
        <View style={styles.headerActions}>
          <Pressable onPress={() => void handleNewChat()}>
            <Text style={styles.accentLink}>New</Text>
          </Pressable>
          {activeConvId ? (
            <Pressable onPress={() => void handleClearChat()}>
              <Text style={styles.mutedLink}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Context indicator card matching Figma 2:117 */}
      <NovaCard>
        <NovaEyebrow>ACTIVE CONTEXT</NovaEyebrow>
        <Text style={styles.contextMain}>
          {unified?.preferences?.targetRole ?? "Target role"} · {unified?.preferences?.experienceLevel ?? "Profile"} ·{" "}
          {connectedList.length > 0 ? `${connectedList.join(", ")} connected` : "No external sync yet"}
        </Text>
        <Text style={styles.mutedText}>
          {unified?.skills?.length ?? 0} skills · {unified?.projects?.length ?? 0} projects · Readiness{" "}
          {unified?.careerProfile?.readinessScore ?? 0}/100
        </Text>
      </NovaCard>

      {/* Messages */}
      {threadQuery.isLoading ? (
        <ActivityIndicator color={novaColors.accent} />
      ) : (
        messages.map((m) => (
          <NovaCard key={m.id}>
            <Text style={m.role === "user" ? styles.userMsg : styles.aiMsg}>{m.content}</Text>
            {m.role === "assistant" && Array.isArray(m.evidenceRefs) && m.evidenceRefs.length > 0 ? (
              <Text style={styles.evidenceText}>
                Evidence: {(m.evidenceRefs as Array<{ label: string; source: string }>).map((e) => `${e.label} (${e.source})`).join(" · ")}
              </Text>
            ) : null}
          </NovaCard>
        ))
      )}

      {/* Suggested prompts matching Figma 2:126 */}
      <NovaCard>
        <NovaEyebrow>TRY ASKING</NovaEyebrow>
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
      </NovaCard>

      {/* Message composer matching Figma 2:133 */}
      <NovaCard>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Ask anything about your career…"
          placeholderTextColor={novaColors.textMuted}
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
      </NovaCard>
    </NovaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  headerActions: { flexDirection: "row", gap: 12, paddingTop: 6 },
  accentLink: { fontFamily: novaFonts.semiBold, fontSize: 12, color: novaColors.accent },
  mutedLink: { fontFamily: novaFonts.medium, fontSize: 12, color: novaColors.textSecondary },
  contextMain: { fontFamily: novaFonts.regular, fontSize: 11.5, color: novaColors.textPrimary },
  mutedText: { fontFamily: novaFonts.regular, fontSize: 10.5, color: novaColors.textSecondary },
  userMsg: { fontFamily: novaFonts.semiBold, fontSize: 13, color: novaColors.textPrimary },
  aiMsg: { fontFamily: novaFonts.regular, fontSize: 12.5, lineHeight: 19, color: novaColors.textPrimary },
  evidenceText: { fontFamily: novaFonts.regular, fontSize: 10, color: novaColors.textSecondary },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  input: {
    backgroundColor: novaColors.background,
    borderColor: novaColors.border,
    borderWidth: 1,
    borderRadius: novaRadii.buttonSecondary,
    paddingHorizontal: 13,
    paddingVertical: 11,
    minHeight: 54,
    fontFamily: novaFonts.regular,
    fontSize: 12.5,
    color: novaColors.textPrimary,
    textAlignVertical: "top",
  },
  errorRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  errorText: { fontFamily: novaFonts.medium, fontSize: 11, color: novaColors.danger, flex: 1 },
  disclaimer: { fontFamily: novaFonts.regular, fontSize: 9.5, color: novaColors.textSecondary },
});
