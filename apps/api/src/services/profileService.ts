import { computeCareerReadiness, type ReadinessResult, type ScoringProfileInput } from "@nova/shared";
import { getStore } from "../db/index.js";

export async function buildScoringInput(userId: string): Promise<ScoringProfileInput> {
  const store = getStore();
  const [profile, prefs, career, skills, projects, experiences, education, accounts, codingStats, resumes] =
    await Promise.all([
      store.getProfile(userId),
      store.getPreferences(userId),
      store.getCareerProfile(userId),
      store.listUserSkills(userId),
      store.listProjects(userId),
      store.listExperiences(userId),
      store.listEducation(userId),
      store.listConnectedAccounts(userId),
      store.listCodingStats(userId),
      store.listResumes(userId),
    ]);

  let hasApprovedResume = false;
  for (const r of resumes) {
    const versions = await store.listResumeVersions(userId, r.id);
    if (versions.some((v) => v.approvalState === "approved")) {
      hasApprovedResume = true;
      break;
    }
  }

  const codingSolvedCount = codingStats.reduce((sum, stat) => {
    const m = stat.metrics as Record<string, unknown>;
    const solved = Number(m.solvedProblems ?? m.solvedCount ?? 0);
    return sum + (Number.isFinite(solved) ? solved : 0);
  }, 0);

  const effectiveRole =
    prefs.targetRole === "Custom role" && prefs.customRole ? prefs.customRole : prefs.targetRole;

  return {
    targetRole: effectiveRole,
    headline: profile?.headline ?? null,
    summary: career.summary ?? null,
    fullName: profile?.fullName ?? null,
    country: prefs.country,
    skills: skills.map((s) => ({ name: s.name, level: s.level, evidenceCount: s.evidenceCount })),
    projects: projects.map((p) => ({
      title: p.title,
      description: p.description,
      techStack: p.techStack,
      repoUrl: p.repoUrl,
      liveUrl: p.liveUrl,
    })),
    experiences: experiences.map((e) => ({ title: e.title, company: e.company, description: e.description })),
    educationCount: education.length,
    connectedProvidersCount: accounts.filter((a) => a.status === "connected").length,
    codingSolvedCount,
    hasApprovedResume,
  };
}

export async function recomputeReadiness(userId: string): Promise<ReadinessResult> {
  const store = getStore();
  const input = await buildScoringInput(userId);
  const readiness = computeCareerReadiness(input);
  await store.updateCareerProfile(userId, {
    readinessScore: readiness.totalScore,
    readinessBreakdown: readiness,
    lastComputedAt: new Date().toISOString(),
  });
  return readiness;
}

export async function getUnifiedProfile(userId: string) {
  const store = getStore();
  const [
    profile,
    preferences,
    careerProfile,
    experiences,
    education,
    skills,
    projects,
    codingStats,
    achievements,
    evidenceSources,
    connectedAccounts,
  ] = await Promise.all([
    store.getProfile(userId),
    store.getPreferences(userId),
    store.getCareerProfile(userId),
    store.listExperiences(userId),
    store.listEducation(userId),
    store.listUserSkills(userId),
    store.listProjects(userId),
    store.listCodingStats(userId),
    store.listAchievements(userId),
    store.listEvidenceSources(userId),
    store.listConnectedAccounts(userId),
  ]);

  return {
    profile,
    preferences,
    careerProfile,
    experiences,
    education,
    skills,
    projects,
    codingStats,
    achievements,
    evidenceSources,
    connectedAccounts,
  };
}

export async function getDashboardData(userId: string) {
  const store = getStore();
  const [profile, preferences, readiness, projects, codingStats, accounts, resumes] = await Promise.all([
    store.getProfile(userId),
    store.getPreferences(userId),
    recomputeReadiness(userId),
    store.listProjects(userId),
    store.listCodingStats(userId),
    store.listConnectedAccounts(userId),
    store.listResumes(userId),
  ]);

  const githubStat = codingStats.find((s) => s.provider === "github");
  const githubRepos = githubStat
    ? Number((githubStat.metrics as Record<string, unknown>).publicRepos ?? projects.length)
    : projects.filter((p) => p.provenance === "provider").length;

  const codingSolved = codingStats
    .filter((s) => s.provider !== "github")
    .reduce((sum, stat) => sum + Number((stat.metrics as Record<string, unknown>).solvedProblems ?? 0), 0);

  const primaryCodingStat = codingStats.find((s) => s.provider !== "github");

  const nextBestAction =
    accounts.filter((a) => a.status === "connected").length === 0
      ? {
          title: "Connect your GitHub or coding account",
          description: "Import verified repositories and coding evidence to build your readiness score.",
          route: "/integrations",
          ctaLabel: "Connect apps",
        }
      : resumes.length === 0
        ? {
            title: "Generate your first living resume",
            description: "Turn your verified projects and skills into an ATS-ready resume.",
            route: "/(tabs)/resume",
            ctaLabel: "Build resume",
          }
        : readiness.missingEvidence.length > 0
          ? {
              title: `Strengthen your ${preferences.targetRole} profile`,
              description: readiness.missingEvidence[0]!,
              route: "/insights",
              ctaLabel: "View details",
            }
          : {
              title: "Check alignment with a target job",
              description: "Run an ATS resume check against a real job description.",
              route: "/ats",
              ctaLabel: "Run ATS check",
            };

  return {
    greeting: {
      firstName: profile?.fullName?.split(" ")[0] || "there",
      fullName: profile?.fullName ?? null,
      avatarUrl: profile?.avatarUrl ?? null,
    },
    targetRole: preferences.targetRole === "Custom role" && preferences.customRole ? preferences.customRole : preferences.targetRole,
    readiness,
    snapshot: {
      githubRepositories: githubRepos,
      codingProblemsLabel: primaryCodingStat ? primaryCodingStat.provider.toUpperCase() : "CODING",
      codingProblemsSolved: codingSolved,
      projectsCount: projects.length,
    },
    connectedAccounts: accounts,
    nextBestAction,
  };
}
