import { GoogleGenAI } from "@google/genai";
import { classifySkillGaps, type CareerContextDocument } from "@nova/shared";
import { env } from "../config/env.js";
import { getStore } from "../db/index.js";
import type { CareerContextSnapshotRecord, KnowledgeNodeRecord } from "../db/types.js";
import { buildScoringInput, getUnifiedProfile } from "./profileService.js";

const EMBEDDING_DIM = 768;

export type EmbeddingGeneratorFn = (text: string) => Promise<number[]>;
let customEmbeddingOverride: EmbeddingGeneratorFn | null = null;

export function setEmbeddingGeneratorOverride(fn: EmbeddingGeneratorFn | null): void {
  customEmbeddingOverride = fn;
}

/**
 * Deterministic 768-d feature-hashing fallback vector for local/offline mode and tests.
 */
export function computeDeterministicHashEmbedding(text: string): number[] {
  const vec = new Float64Array(EMBEDDING_DIM);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    const bigram = i + 1 < tokens.length ? `${token}_${tokens[i + 1]}` : null;
    for (const term of bigram ? [token, bigram] : [token]) {
      let h1 = 2166136261;
      for (let c = 0; c < term.length; c += 1) {
        h1 ^= term.charCodeAt(c);
        h1 = Math.imul(h1, 16777619);
      }
      const idx = Math.abs(h1) % EMBEDDING_DIM;
      const sign = (h1 & 1) === 0 ? 1 : -1;
      vec[idx] = (vec[idx] ?? 0) + sign * (term === bigram ? 1.25 : 1.0);
    }
  }

  let norm = 0;
  for (let i = 0; i < EMBEDDING_DIM; i += 1) norm += vec[i]! * vec[i]!;
  norm = Math.sqrt(norm) || 1;
  return Array.from(vec, (v) => Math.round((v / norm) * 100000) / 100000);
}

export async function generateEmbedding(text: string): Promise<number[]> {
  const clean = text.trim().slice(0, 6000);
  if (!clean) return computeDeterministicHashEmbedding("empty");
  if (customEmbeddingOverride) {
    return customEmbeddingOverride(clean);
  }

  if (env.geminiApiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });
      const res = await ai.models.embedContent({
        model: "text-embedding-004",
        contents: clean,
        config: { outputDimensionality: EMBEDDING_DIM },
      });
      const values = res.embeddings?.[0]?.values;
      if (Array.isArray(values) && values.length === EMBEDDING_DIM) {
        return values;
      }
    } catch {
      // Fall back deterministically if offline or quota-constrained
    }
  }

  return computeDeterministicHashEmbedding(clean);
}

function lexicalOverlapScore(query: string, docText: string): number {
  const qTerms = new Set(
    query
      .toLowerCase()
      .split(/[^a-z0-9+#.]+/)
      .filter((t) => t.length >= 2),
  );
  if (qTerms.size === 0) return 0;
  const hay = docText.toLowerCase();
  let matched = 0;
  for (const term of qTerms) {
    if (hay.includes(term)) matched += 1;
  }
  return matched / qTerms.size;
}

export async function ingestUserCareerKnowledge(userId: string): Promise<{
  indexedNodes: number;
  snapshot: CareerContextSnapshotRecord;
}> {
  const store = getStore();
  const [unified, scoringInput, githubRepos, careerRecords, existingSnapshot] = await Promise.all([
    getUnifiedProfile(userId),
    buildScoringInput(userId),
    store.listGitHubRepositories(userId),
    store.listCareerRecords(userId),
    store.getCareerContextSnapshot(userId),
  ]);

  const now = new Date().toISOString();
  const gaps = classifySkillGaps(scoringInput);
  const itemsToIndex: Array<{
    sourceRecordId: string;
    sourcePlatform: string;
    sourceType: string;
    title: string;
    content: string;
    metadata: Record<string, unknown>;
    relevanceWeight: number;
    userApproved: boolean;
    sourceUpdatedAt: string;
  }> = [];

  // 1. Core career profile & preferences node
  itemsToIndex.push({
    sourceRecordId: `profile:${userId}`,
    sourcePlatform: "weresume",
    sourceType: "profile_overview",
    title: `${unified.profile?.fullName || "User"} — ${scoringInput.targetRole}`,
    content: [
      `Target Role: ${scoringInput.targetRole}`,
      `Experience Level: ${unified.preferences.experienceLevel}`,
      unified.profile?.headline ? `Headline: ${unified.profile.headline}` : null,
      unified.careerProfile.summary ? `Summary: ${unified.careerProfile.summary}` : null,
      unified.careerProfile.languages?.length
        ? `Languages: ${unified.careerProfile.languages.map((l) => l.name).join(", ")}`
        : null,
    ]
      .filter(Boolean)
      .join("\n"),
    metadata: {
      readinessScore: unified.careerProfile.readinessScore,
      targetRole: scoringInput.targetRole,
    },
    relevanceWeight: 0.95,
    userApproved: true,
    sourceUpdatedAt: unified.profile?.updatedAt ?? now,
  });

  // 2. GitHub analyzed & included repositories
  for (const repo of githubRepos.filter((r) => r.includedInProfile && r.userApproved)) {
    const report = repo.analysisReport;
    const summaryText = report
      ? [
          `Repository: ${repo.fullName} (${repo.visibility}, role: ${repo.userRole})`,
          `Description: ${report.description}`,
          `Technologies: ${report.technologies.join(", ")}`,
          `Architecture: ${report.architecture.join("; ")}`,
          `Engineering Practices: ${report.engineeringPractices.join("; ")}`,
          `Contribution: ${report.userContribution.join("; ")}`,
          `Complexity: ${report.complexityAssessment}`,
          `Resume Highlights: ${report.resumeHighlights.join(" | ")}`,
        ].join("\n")
      : `Repository: ${repo.fullName} (${repo.visibility}, role: ${repo.userRole}). Primary language: ${repo.primaryLanguage ?? "N/A"}. Topics: ${repo.topics.join(", ")}. ${repo.description ?? ""}`;

    itemsToIndex.push({
      sourceRecordId: `github_repo:${repo.id}`,
      sourcePlatform: "github",
      sourceType: report ? "github_intelligence_report" : "github_repository",
      title: `GitHub Repo: ${repo.fullName}`,
      content: summaryText,
      metadata: {
        repoUrl: repo.htmlUrl,
        visibility: repo.visibility,
        userRole: repo.userRole,
        stars: repo.stars,
        includedInResume: repo.includedInResume,
        analyzed: Boolean(report),
        sourceEvidence: repo.evidenceUrls,
      },
      relevanceWeight: report ? 0.98 : 0.88,
      userApproved: repo.userApproved,
      sourceUpdatedAt: repo.lastAnalyzedAt ?? repo.repoUpdatedAt ?? repo.updatedAt,
    });
  }

  // 3. Approved projects (non-GitHub or additional synced projects)
  for (const proj of unified.projects.filter((p) => p.userApproved)) {
    if (githubRepos.some((r) => r.externalId === proj.externalId)) continue;
    itemsToIndex.push({
      sourceRecordId: `project:${proj.id}`,
      sourcePlatform: proj.provenance === "document_import" ? "linkedin_document" : proj.provenance,
      sourceType: "project",
      title: `Project: ${proj.title}`,
      content: `Project "${proj.title}". Description: ${proj.description}. Stack: ${proj.techStack.join(", ")}.`,
      metadata: { repoUrl: proj.repoUrl, liveUrl: proj.liveUrl, provenance: proj.provenance },
      relevanceWeight: 0.9,
      userApproved: proj.userApproved,
      sourceUpdatedAt: proj.updatedAt,
    });
  }

  // 4. Verified Skills
  if (unified.skills.length > 0) {
    const approvedSkills = unified.skills.filter((s) => s.userApproved);
    itemsToIndex.push({
      sourceRecordId: `skills:${userId}`,
      sourcePlatform: "weresume",
      sourceType: "skills_inventory",
      title: "Verified Technical & Soft Skills",
      content: approvedSkills
        .map((s) => `${s.name} (${s.level}, evidence: ${s.evidenceCount}, source: ${s.provenance})`)
        .join("; "),
      metadata: { count: approvedSkills.length },
      relevanceWeight: 0.94,
      userApproved: true,
      sourceUpdatedAt: now,
    });
  }

  // 5. Work Experiences & Education
  for (const exp of unified.experiences.filter((e) => e.userApproved)) {
    itemsToIndex.push({
      sourceRecordId: `experience:${exp.id}`,
      sourcePlatform: exp.provenance === "document_import" ? "linkedin_document" : "user",
      sourceType: "work_experience",
      title: `Experience: ${exp.title} at ${exp.company}`,
      content: `${exp.title} at ${exp.company} (${exp.startDate} – ${exp.isCurrent ? "Present" : exp.endDate ?? "N/A"}). ${exp.description}`,
      metadata: { provenance: exp.provenance },
      relevanceWeight: 0.93,
      userApproved: exp.userApproved,
      sourceUpdatedAt: exp.updatedAt,
    });
  }

  for (const edu of unified.education.filter((e) => e.userApproved)) {
    itemsToIndex.push({
      sourceRecordId: `education:${edu.id}`,
      sourcePlatform: edu.provenance === "document_import" ? "linkedin_document" : "user",
      sourceType: "education",
      title: `Education: ${edu.degree} — ${edu.institution}`,
      content: `${edu.degree}${edu.fieldOfStudy ? ` in ${edu.fieldOfStudy}` : ""} at ${edu.institution} (${edu.startYear ?? ""}–${edu.endYear ?? ""})${edu.grade ? `, Grade: ${edu.grade}` : ""}.`,
      metadata: { provenance: edu.provenance },
      relevanceWeight: 0.87,
      userApproved: edu.userApproved,
      sourceUpdatedAt: edu.updatedAt,
    });
  }

  // 6. Coding Platforms Performance (LeetCode, Codeforces, etc.)
  for (const stat of unified.codingStats) {
    itemsToIndex.push({
      sourceRecordId: `coding:${stat.id}`,
      sourcePlatform: stat.provider,
      sourceType: "coding_performance",
      title: `${stat.provider.toUpperCase()} Coding Profile (${stat.handle})`,
      content: `Platform ${stat.provider} handle ${stat.handle}: ${JSON.stringify(stat.metrics)}`,
      metadata: stat.metrics,
      relevanceWeight: 0.89,
      userApproved: true,
      sourceUpdatedAt: stat.fetchedAt,
    });
  }

  // 7. Achievements & Certifications
  for (const ach of unified.achievements.filter((a) => a.userApproved)) {
    itemsToIndex.push({
      sourceRecordId: `achievement:${ach.id}`,
      sourcePlatform: ach.provenance === "document_import" ? "linkedin_document" : ach.provenance,
      sourceType: ach.type,
      title: `${ach.type.toUpperCase()}: ${ach.title}`,
      content: `${ach.title}${ach.issuerOrEvent ? ` by ${ach.issuerOrEvent}` : ""}${ach.awardedAt ? ` (${ach.awardedAt})` : ""}.`,
      metadata: { credentialUrl: ach.credentialUrl },
      relevanceWeight: 0.85,
      userApproved: ach.userApproved,
      sourceUpdatedAt: ach.createdAt,
    });
  }

  // 8. Additional centralized normalized records not yet covered
  for (const cr of careerRecords.filter((r) => r.userApproved && r.userEdited)) {
    itemsToIndex.push({
      sourceRecordId: `career_record:${cr.id}`,
      sourcePlatform: cr.sourcePlatform,
      sourceType: cr.category,
      title: `User-Edited ${cr.category}: ${cr.title}`,
      content: `${cr.title} — ${cr.description} (source: ${cr.sourcePlatform})`,
      metadata: { evidence: cr.evidence, verificationStatus: cr.verificationStatus },
      relevanceWeight: 0.96,
      userApproved: true,
      sourceUpdatedAt: cr.lastUpdatedAt,
    });
  }

  // Index with embeddings
  for (const item of itemsToIndex) {
    const embedding = await generateEmbedding(`${item.title}\n${item.content}`);
    await store.upsertKnowledgeNode(userId, {
      ...item,
      embedding,
    });
  }

  // Build structured inspectable CareerContextSnapshot (Phase 6.C)
  const existingCtx = existingSnapshot?.contextJson?.careerProfile;
  const codingProfile: Record<string, unknown> = {};
  for (const s of unified.codingStats) {
    codingProfile[s.provider] = { handle: s.handle, ...s.metrics };
  }

  const contextDoc: CareerContextDocument = {
    careerProfile: {
      education: unified.education.map(
        (e) => `${e.degree}${e.fieldOfStudy ? ` (${e.fieldOfStudy})` : ""} — ${e.institution}`,
      ),
      primarySkills: unified.skills.filter((s) => s.level === "strong").map((s) => s.name),
      secondarySkills: unified.skills.filter((s) => s.level !== "strong").map((s) => s.name),
      projects: [
        ...githubRepos
          .filter((r) => r.includedInProfile)
          .map((r) => `${r.fullName} (${r.userRole}, ${r.primaryLanguage ?? "multi-lang"})`),
        ...unified.projects
          .filter((p) => !githubRepos.some((r) => r.externalId === p.externalId))
          .map((p) => p.title),
      ],
      experience: unified.experiences.map((e) => `${e.title} at ${e.company}`),
      achievements: unified.achievements.map((a) => a.title),
      codingProfile,
      careerInterests:
        existingCtx?.careerInterests && existingCtx.careerInterests.length > 0
          ? existingCtx.careerInterests
          : [scoringInput.targetRole],
      learningGoals: existingCtx?.learningGoals ?? [],
      developmentAreas: gaps
        .filter((g) => g.status === "needs_evidence" || g.status === "developing")
        .slice(0, 6)
        .map((g) => `${g.skill}: ${g.recommendedAction}`),
    },
    updatedAt: now,
  };

  const snapshot = await store.upsertCareerContextSnapshot(userId, {
    contextJson: contextDoc,
    refreshedAt: now,
  });

  await store.recordUsageLog(userId, {
    actionType: "embedding",
    units: itemsToIndex.length,
    tokensUsed: 0,
    metadata: { nodeCount: itemsToIndex.length },
  });

  return {
    indexedNodes: itemsToIndex.length,
    snapshot,
  };
}

export async function retrieveRelevantCareerKnowledge(
  userId: string,
  query: string,
  limit = 6,
): Promise<Array<KnowledgeNodeRecord & { combinedScore: number }>> {
  const store = getStore();
  let nodes = await store.listKnowledgeNodes(userId);
  if (nodes.length === 0) {
    await ingestUserCareerKnowledge(userId);
    nodes = await store.listKnowledgeNodes(userId);
  }

  const queryVec = await generateEmbedding(query);
  const candidates = await store.searchKnowledgeNodes(userId, queryVec, Math.max(limit * 3, 18));
  const nowMs = Date.now();

  return candidates
    .map((node) => {
      const vecScore = Math.max(0, Math.min(1, Number(node.similarity ?? 0.3)));
      const lexScore = lexicalOverlapScore(query, `${node.title} ${node.content}`);
      const ageDays = Math.max(
        0,
        (nowMs - new Date(node.sourceUpdatedAt).getTime()) / (1000 * 60 * 60 * 24),
      );
      const freshnessBoost = Math.max(0.75, 1 - Math.min(ageDays, 365) / 1460);
      const combinedScore =
        (vecScore * 0.48 + lexScore * 0.42 + node.relevanceWeight * 0.1) * freshnessBoost;
      return {
        ...node,
        combinedScore: Math.round(combinedScore * 1000) / 1000,
      };
    })
    .sort((a, b) => b.combinedScore - a.combinedScore)
    .slice(0, limit);
}
