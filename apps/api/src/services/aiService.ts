import { GoogleGenAI } from "@google/genai";
import { classifySkillGaps } from "@nova/shared";
import { env } from "../config/env.js";
import { getStore } from "../db/index.js";
import { AppError } from "../middleware/validate.js";
import { ingestUserCareerKnowledge, retrieveRelevantCareerKnowledge } from "./knowledgeBaseService.js";
import { buildScoringInput, getUnifiedProfile } from "./profileService.js";

const PROMPT_VERSION = "nova-career-agent-v2-rag";

export type AiCopilotResponderFn = (input: {
  prompt: string;
  retrievedContext: Array<{ title: string; sourcePlatform: string; sourceType: string; content: string }>;
}) => Promise<{ text: string; tokensUsed?: number }>;

let customCopilotOverride: AiCopilotResponderFn | null = null;

export function setAiCopilotOverride(fn: AiCopilotResponderFn | null): void {
  customCopilotOverride = fn;
}

export async function sendAgentMessage(userId: string, conversationId: string, userContent: string) {
  const store = getStore();
  const existing = await store.getAiConversation(userId, conversationId);
  if (!existing) {
    throw new AppError(404, "Conversation not found.");
  }

  const settings = await store.getAdminSettings();
  const dayStart = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const usage = await store.getUsageSummary(userId, dayStart);
  if ((usage.byAction.ai_chat?.units ?? 0) >= settings.dailyAiRequestLimit) {
    throw new AppError(
      429,
      `Daily AI assistant quota (${settings.dailyAiRequestLimit} requests) reached.`,
      "AI_QUOTA_EXCEEDED",
    );
  }

  // Strictly retrieve ONLY the authenticated user's own data + RAG top-K slices
  const [unified, scoringInput, resumes, atsList, relevantKnowledge, snapshot] = await Promise.all([
    getUnifiedProfile(userId),
    buildScoringInput(userId),
    store.listResumes(userId),
    store.listAtsAnalyses(userId),
    retrieveRelevantCareerKnowledge(userId, userContent, 6),
    store.getCareerContextSnapshot(userId).then(async (snap) => {
      if (snap) return snap;
      const ingested = await ingestUserCareerKnowledge(userId);
      return ingested.snapshot;
    }),
  ]);

  const gaps = classifySkillGaps(scoringInput);
  const connectedNames = unified.connectedAccounts
    .filter((a) => a.status === "connected")
    .map((a) => a.provider);

  const contextSummary = {
    targetRole: scoringInput.targetRole,
    experienceLevel: unified.preferences.experienceLevel,
    connectedPlatforms: connectedNames,
    skillsCount: unified.skills.length,
    projectsCount: unified.projects.length,
    readinessScore: unified.careerProfile.readinessScore,
    resumeCount: resumes.length,
    atsAnalysesCount: atsList.length,
    retrievedNodesCount: relevantKnowledge.length,
    promptVersion: PROMPT_VERSION,
  };

  await store.addAiMessage(userId, {
    conversationId,
    role: "user",
    content: userContent,
    contextSummary,
    evidenceRefs: [],
  });

  // Build strict evidence citations directly from retrieved knowledge nodes + profile summary
  const evidenceRefs: Array<{ label: string; source: string }> = relevantKnowledge
    .slice(0, 5)
    .map((node) => ({
      label: node.title,
      source: `${node.sourcePlatform} · ${node.sourceType}`,
    }));
  if (evidenceRefs.length === 0) {
    evidenceRefs.push({ label: "Target role", source: scoringInput.targetRole });
  }

  let assistantReply = "";
  let tokensUsed = 0;

  const groundedContext = {
    targetRole: scoringInput.targetRole,
    experienceLevel: unified.preferences.experienceLevel,
    readinessScore: unified.careerProfile.readinessScore,
    connectedPlatforms: connectedNames,
    careerContextSummary: snapshot.contextJson.careerProfile,
    userNotes: snapshot.userNotes ?? null,
    retrievedEvidence: relevantKnowledge.map((n) => ({
      sourcePlatform: n.sourcePlatform,
      sourceType: n.sourceType,
      title: n.title,
      content: n.content,
      relevanceScore: n.combinedScore,
    })),
    skillGaps: gaps.slice(0, 10).map((g) => ({ skill: g.skill, status: g.status })),
    latestAtsScore: atsList[0]?.overallScore ?? null,
  };

  const systemInstruction = `You are weResume 2.0 Career Copilot.
GROUNDING RULES:
1. Answer strictly using the user's RAG-retrieved career evidence and persistent CareerContextSummary JSON provided below.
2. Explicitly separate "Verified Evidence" (citing source platform/repo/document) from "AI Recommendations" and "Missing Data".
3. Never claim a collaborator/contributor repo was solely built by the user.
4. Never fabricate metrics, skills, certifications, or companies. If information is missing from the retrieved context, say so clearly.

CAREER INTELLIGENCE CONTEXT:\n${JSON.stringify(groundedContext)}`;

  if (customCopilotOverride) {
    const mockRes = await customCopilotOverride({
      prompt: userContent,
      retrievedContext: relevantKnowledge.map((n) => ({
        title: n.title,
        sourcePlatform: n.sourcePlatform,
        sourceType: n.sourceType,
        content: n.content,
      })),
    });
    assistantReply = mockRes.text.trim();
    tokensUsed = mockRes.tokensUsed ?? 0;
  } else if (env.geminiApiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });
      const recentHistory = existing.messages.slice(-8).map((m) => ({
        role: m.role === "assistant" ? ("model" as const) : ("user" as const),
        parts: [{ text: m.content }],
      }));

      const response = await ai.models.generateContent({
        model: settings.geminiModel || env.geminiModel,
        contents: [
          ...recentHistory,
          { role: "user", parts: [{ text: userContent }] },
        ],
        config: {
          systemInstruction,
          temperature: 0.25,
          maxOutputTokens: 700,
        },
      });

      assistantReply = response.text?.trim() || "";
      tokensUsed = response.usageMetadata?.totalTokenCount ?? 0;
    } catch {
      assistantReply = "";
    }
  }

  // Deterministic RAG-grounded fallback when Gemini API is unconfigured/unavailable
  if (!assistantReply) {
    const strong = gaps.filter((g) => g.status === "strong").map((g) => g.skill);
    const missing = gaps.filter((g) => g.status === "needs_evidence").map((g) => g.skill);
    const qLower = userContent.toLowerCase();
    const evidenceLines =
      relevantKnowledge.length > 0
        ? relevantKnowledge
            .slice(0, 3)
            .map((k) => `• [${k.sourcePlatform}] ${k.title}: ${k.content.slice(0, 140)}`)
            .join("\n")
        : "• No external synced repository/coding evidence indexed yet.";

    if (qLower.includes("resume")) {
      assistantReply =
        `Verified Evidence Retrieved:\n${evidenceLines}\n\n` +
        (resumes.length === 0
          ? `Status: No resume generated yet (${unified.projects.length} project(s), ${unified.skills.length} skill(s)). Generate your first role-tailored resume in the Resume tab.`
          : `Status: ${resumes.length} resume(s) targeting ${scoringInput.targetRole}${atsList[0] ? ` (latest ATS check: ${atsList[0].overallScore}/100)` : ""}.\n\nAI Recommendations: Emphasize quantified impact for your retrieved projects and close gaps in ${missing.slice(0, 2).join(", ") || "deployment links"}.`);
    } else if (qLower.includes("roadmap") || qLower.includes("30-day") || qLower.includes("plan")) {
      assistantReply =
        `Verified Context (${scoringInput.targetRole}, readiness ${unified.careerProfile.readinessScore}/100):\n${evidenceLines}\n\nAI 30-Day Recommendations:\n1. Close evidence gaps: ${missing.slice(0, 3).join(", ") || "add deeper benchmarks"}.\n2. Ship one documented project with automated tests.\n3. Run ATS verification on your updated resume.`;
    } else {
      assistantReply =
        `Verified Evidence (${scoringInput.targetRole} · Readiness ${unified.careerProfile.readinessScore}/100):\n${evidenceLines}\n\n` +
        `• Strong verified skills: ${strong.length > 0 ? strong.join(", ") : "none verified yet"}.\n` +
        `• Missing / needs evidence: ${missing.length > 0 ? missing.slice(0, 4).join(", ") : "none across core benchmarks"}.\n\n` +
        `AI Recommendation: ${missing[0] ? `Create or analyze a repository demonstrating ${missing[0]} to strengthen your ${scoringInput.targetRole} readiness.` : "Analyze additional GitHub repositories or run an ATS job match check."}`;
    }
  }

  await store.recordUsageLog(userId, {
    actionType: "ai_chat",
    provider: "gemini",
    units: 1,
    tokensUsed,
    metadata: { retrievedNodes: relevantKnowledge.length },
  });

  const assistantMsg = await store.addAiMessage(userId, {
    conversationId,
    role: "assistant",
    content: assistantReply,
    contextSummary,
    evidenceRefs,
  });

  return {
    message: assistantMsg,
    retrievedEvidenceCount: relevantKnowledge.length,
    disclaimer: "AI responses are grounded in your retrieved career evidence, not a hiring guarantee.",
  };
}
