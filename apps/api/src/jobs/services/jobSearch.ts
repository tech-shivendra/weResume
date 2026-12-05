import { computeJobMatchScore, type ScoringProfileInput } from "@nova/shared";
import type {
  JobListingRecord,
  ProjectRecord,
  UserPreferencesRecord,
} from "../../db/types.js";
import { isJobExpired } from "./jobExpiration.js";

export interface JobMatchBreakdown {
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  relevantProjects: Array<{ id: string; title: string }>;
  experienceAlignment: string;
  matchReasons: string[];
}

export interface ScoredJobListing extends JobListingRecord, JobMatchBreakdown {
  isSaved: boolean;
  isEntryLevel: boolean;
}

const ENTRY_LEVEL_RE = /\b(intern|internship|fresher|junior|jr\.?|entry[- ]level|graduate|associate|new grad|sde[- ]?1|i)\b/i;
const SENIOR_LEVEL_RE = /\b(senior|sr\.?|staff|principal|lead|manager|director|vp|architect)\b/i;

export function isEntryLevelJob(job: Pick<JobListingRecord, "title" | "employmentType">): boolean {
  if (job.employmentType === "internship") return true;
  if (SENIOR_LEVEL_RE.test(job.title)) return false;
  return ENTRY_LEVEL_RE.test(job.title);
}

export function scoreAndExplainJob(
  context: {
    scoringInput: ScoringProfileInput;
    projects: ProjectRecord[];
    preferences: UserPreferencesRecord | null;
    savedIds: Set<string>;
  },
  job: JobListingRecord,
): ScoredJobListing {
  const match = computeJobMatchScore(
    context.scoringInput,
    job,
    context.preferences?.workMode ?? null,
    context.preferences?.preferredCity ?? null,
  );

  const skillTokens = new Set(job.requiredSkills.map((s) => s.toLowerCase()));
  const relevantProjects = context.projects
    .filter((proj) => {
      const hay = `${proj.title} ${proj.description} ${proj.techStack.join(" ")}`.toLowerCase();
      return [...skillTokens].some((skill) => hay.includes(skill));
    })
    .slice(0, 2)
    .map((proj) => ({ id: proj.id, title: proj.title }));

  const entryLevel = isEntryLevelJob(job);
  const userExp = (context.preferences?.experienceLevel ?? "").toLowerCase();
  let experienceAlignment = "Role experience alignment pending";
  if (entryLevel && (userExp.includes("fresher") || userExp.includes("intern") || userExp.includes("0"))) {
    experienceAlignment = "Aligned with entry-level / internship preference";
  } else if (entryLevel) {
    experienceAlignment = "Entry-level or internship friendly";
  } else if (SENIOR_LEVEL_RE.test(job.title)) {
    experienceAlignment = "Senior / experienced role";
  } else {
    experienceAlignment = "General engineering role";
  }

  const matchReasons: string[] = [];
  if (match.matchedSkills.length > 0) {
    matchReasons.push(`Matches skills: ${match.matchedSkills.slice(0, 4).join(", ")}`);
  }
  if (relevantProjects.length > 0) {
    matchReasons.push(`Backed by project: ${relevantProjects.map((p) => p.title).join(", ")}`);
  }
  if (context.preferences?.workMode && job.workMode === context.preferences.workMode) {
    matchReasons.push(`Work mode matches preference (${job.workMode})`);
  }
  if (matchReasons.length === 0) {
    matchReasons.push(match.explanation);
  }

  return {
    ...job,
    matchScore: match.score,
    matchedSkills: match.matchedSkills,
    missingSkills: match.missingSkills,
    relevantProjects,
    experienceAlignment,
    matchReasons,
    isSaved: context.savedIds.has(job.id),
    isEntryLevel: entryLevel,
  };
}

export function sortScoredJobs(jobs: ScoredJobListing[]): ScoredJobListing[] {
  return [...jobs].sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    return Date.parse(b.postedAt ?? b.createdAt) - Date.parse(a.postedAt ?? a.createdAt);
  });
}

export function filterActiveJobs(jobs: JobListingRecord[]): JobListingRecord[] {
  return jobs.filter((job) => !isJobExpired(job));
}
