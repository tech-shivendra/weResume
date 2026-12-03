import { classifySkillGaps } from "@nova/shared";
import { getStore } from "../db/index.js";
import type { CareerRoadmapRecord } from "../db/types.js";
import { buildScoringInput } from "./profileService.js";

export async function getCareerInsights(userId: string) {
  const store = getStore();
  const [scoringInput, roadmaps] = await Promise.all([
    buildScoringInput(userId),
    store.listRoadmaps(userId),
  ]);

  const skillGaps = classifySkillGaps(scoringInput);
  const strongSkills = skillGaps.filter((s) => s.status === "strong");
  const developingSkills = skillGaps.filter((s) => s.status === "developing");
  const needsEvidenceSkills = skillGaps.filter((s) => s.status === "needs_evidence");

  const primaryGap = needsEvidenceSkills[0] ?? developingSkills[0];
  const recommendedProject = primaryGap
    ? {
        title: `Build a focused ${primaryGap.skill} deliverable`,
        description: `Create a documented project showcasing ${primaryGap.skill} for your ${scoringInput.targetRole} target role, with automated tests and a working deployment link.`,
        targetSkill: primaryGap.skill,
      }
    : {
        title: `Polish flagship ${scoringInput.targetRole} case study`,
        description: "Add architecture notes, accessibility checks, and measurable benchmarks to your top project.",
        targetSkill: scoringInput.targetRole,
      };

  return {
    targetRole: scoringInput.targetRole,
    skillGaps,
    summary: {
      strongCount: strongSkills.length,
      developingCount: developingSkills.length,
      needsEvidenceCount: needsEvidenceSkills.length,
    },
    recommendedProject,
    roadmaps,
    portfolioBuilder: {
      status: "coming_soon",
      label: "COMING SOON",
      title: "AI Portfolio Builder",
      subtitle: "Your projects deserve a dedicated home.",
    },
  };
}

export async function generateRoadmap(
  userId: string,
  planType: CareerRoadmapRecord["planType"],
  overrideRole?: string,
) {
  const store = getStore();
  const scoringInput = await buildScoringInput(userId);
  const targetRole = overrideRole || scoringInput.targetRole;
  const gaps = classifySkillGaps({ ...scoringInput, targetRole });
  const missing = gaps.filter((g) => g.status !== "strong").slice(0, 4);

  const labelMap: Record<CareerRoadmapRecord["planType"], string> = {
    "7_day": `7-Day Sprint · ${targetRole}`,
    "30_day": `30-Day Growth Plan · ${targetRole}`,
    project: `Project-Based Plan · ${targetRole}`,
    interview: `Interview Readiness · ${targetRole}`,
  };

  const tasks =
    missing.length > 0
      ? missing.map((gap, idx) => ({
          sortOrder: idx + 1,
          title:
            planType === "interview"
              ? `Practice ${gap.skill} interview scenarios`
              : `Strengthen ${gap.skill} evidence`,
          description: gap.recommendedAction,
          evidenceGoal: `1 verified ${gap.skill} artifact or project commit`,
        }))
      : [
          {
            sortOrder: 1,
            title: `Tailor resume for ${targetRole} applications`,
            description: "Run ATS checks against 3 real job descriptions and refine project metrics.",
            evidenceGoal: "ATS alignment >= 80%",
          },
          {
            sortOrder: 2,
            title: "Document flagship project architecture",
            description: "Add README diagrams, test suites, and live deployment verification.",
            evidenceGoal: "Deployed link + passing CI",
          },
          {
            sortOrder: 3,
            title: "Mock technical & behavioral walkthrough",
            description: "Use AI Career Agent to rehearse explaining trade-offs from your real projects.",
            evidenceGoal: "Completed interview prep session",
          },
        ];

  return store.createRoadmap(userId, {
    targetRole,
    planType,
    title: labelMap[planType],
    tasks,
  });
}
