import { classifySkillGaps } from "@nova/shared";
import OpenAI from "openai";
import { env } from "../config/env.js";
import { getStore } from "../db/index.js";
import { AppError } from "../middleware/validate.js";
import { buildScoringInput, getUnifiedProfile } from "./profileService.js";

const PROMPT_VERSION = "nova-career-agent-v1";

export async function sendAgentMessage(userId: string, conversationId: string, userContent: string) {
  const store = getStore();
  const existing = await store.getAiConversation(userId, conversationId);
  if (!existing) {
    throw new AppError(404, "Conversation not found.");
  }

  // Strictly retrieve ONLY the authenticated user's own data
  const [unified, scoringInput, resumes, atsList] = await Promise.all([
    getUnifiedProfile(userId),
    buildScoringInput(userId),
    store.listResumes(userId),
    store.listAtsAnalyses(userId),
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
    promptVersion: PROMPT_VERSION,
  };

  await store.addAiMessage(userId, {
    conversationId,
    role: "user",
    content: userContent,
    contextSummary,
    evidenceRefs: [],
  });

  const evidenceRefs: Array<{ label: string; source: string }> = [];
  if (unified.projects.length > 0) {
    evidenceRefs.push({
      label: `${unified.projects.length} project(s)`,
      source: unified.projects.slice(0, 2).map((p) => p.title).join(", "),
    });
  }
  if (unified.skills.length > 0) {
    evidenceRefs.push({
      label: `${unified.skills.length} skill(s)`,
      source: unified.skills.slice(0, 4).map((s) => s.name).join(", "),
    });
  }
  if (connectedNames.length > 0) {
    evidenceRefs.push({
      label: "Connected platforms",
      source: connectedNames.join(", "),
    });
  }
  evidenceRefs.push({
    label: "Target role",
    source: scoringInput.targetRole,
  });

  let assistantReply = "";

  if (env.openAiApiKey) {
    try {
      const client = new OpenAI({ apiKey: env.openAiApiKey, timeout: 20000 });
      const recentHistory = existing.messages.slice(-8).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const groundedContext = {
        targetRole: scoringInput.targetRole,
        experienceLevel: unified.preferences.experienceLevel,
        readinessScore: unified.careerProfile.readinessScore,
        connectedPlatforms: connectedNames,
        skills: unified.skills.map((s) => ({ name: s.name, level: s.level, provenance: s.provenance })),
        projects: unified.projects.map((p) => ({
          title: p.title,
          techStack: p.techStack,
          hasRepo: Boolean(p.repoUrl),
          hasLiveUrl: Boolean(p.liveUrl),
        })),
        experiences: unified.experiences.map((e) => ({ title: e.title, company: e.company })),
        codingStats: unified.codingStats.map((c) => ({ provider: c.provider, metrics: c.metrics })),
        skillGaps: gaps.map((g) => ({ skill: g.skill, status: g.status })),
        latestAtsScore: atsList[0]?.overallScore ?? null,
      };

      const completion = await client.chat.completions.create({
        model: env.openAiModel,
        temperature: 0.3,
        max_tokens: 600,
        messages: [
          {
            role: "system",
            content:
              "You are Nova Career Copilot. Ground every factual claim strictly in the provided user profile JSON. Explicitly distinguish verified facts from recommendations. State clearly when data is missing. Never invent work experience, skills, or certifications, and never promise hiring or job offers.",
          },
          {
            role: "system",
            content: `USER PROFILE CONTEXT:\n${JSON.stringify(groundedContext)}`,
          },
          ...recentHistory,
          { role: "user", content: userContent },
        ],
      });

      assistantReply = completion.choices[0]?.message?.content?.trim() || "";
    } catch {
      assistantReply = "";
    }
  }

  // Grounded deterministic fallback when OpenAI is unconfigured or unavailable
  if (!assistantReply) {
    const strong = gaps.filter((g) => g.status === "strong").map((g) => g.skill);
    const missing = gaps.filter((g) => g.status === "needs_evidence").map((g) => g.skill);
    const qLower = userContent.toLowerCase();

    if (qLower.includes("resume")) {
      assistantReply =
        resumes.length === 0
          ? `Verified status: You haven't generated a Nova resume yet, and you currently have ${unified.projects.length} project(s) and ${unified.skills.length} skill(s) recorded.\n\nSuggestion: Generate your first living resume from the Resume tab, then add measurable outcomes and repository links to your top projects.`
          : `Verified facts: You have ${resumes.length} resume(s) targeting ${scoringInput.targetRole}, with ${unified.projects.length} project(s) and ${unified.experiences.length} experience entry(s)${atsList[0] ? ` (latest ATS check: ${atsList[0].overallScore}/100)` : ""}.\n\nSuggestion: Highlight concrete impact metrics and ensure ${missing.slice(0, 2).join(" and ") || "deployed links"} appear with supporting project evidence.`;
    } else if (qLower.includes("roadmap") || qLower.includes("30-day") || qLower.includes("plan")) {
      assistantReply = `For your target role (${scoringInput.targetRole}), your current readiness score is ${unified.careerProfile.readinessScore}/100.\n\nSuggested 30-day focus:\n1. Close priority evidence gaps: ${missing.slice(0, 3).join(", ") || "add deeper production benchmarks"}.\n2. Ship one end-to-end project with automated tests and a live deployment URL.\n3. Update your living resume and validate it with the ATS analyzer.`;
    } else {
      assistantReply = `Based on your profile for ${scoringInput.targetRole} (readiness ${unified.careerProfile.readinessScore}/100):\n• Verified strengths: ${strong.length > 0 ? strong.join(", ") : "no strong verified skills recorded yet"}.\n• Evidence gaps: ${missing.length > 0 ? missing.slice(0, 4).join(", ") : "none detected across core benchmarks"}.\n• Connected sources: ${connectedNames.length > 0 ? connectedNames.join(", ") : "none connected yet"}.\n\nSuggestion: ${missing[0] ? `Build or document a small project demonstrating ${missing[0]} to strengthen your readiness.` : "Run an ATS check against a target job description to tailor your resume."}`;
    }
  }

  const assistantMsg = await store.addAiMessage(userId, {
    conversationId,
    role: "assistant",
    content: assistantReply,
    contextSummary,
    evidenceRefs,
  });

  return {
    message: assistantMsg,
    disclaimer: "AI responses are career guidance grounded in your profile, not a hiring guarantee.",
  };
}
