import { computeJobMatchScore } from "@nova/shared";
import { env } from "../config/env.js";
import { getStore } from "../db/index.js";
import type { JobListingRecord } from "../db/types.js";
import { buildScoringInput } from "./profileService.js";

const DEV_SAMPLE_JOBS: Array<Omit<JobListingRecord, "id" | "userId" | "createdAt">> = [
  {
    sourceType: "dev_sample",
    title: "Frontend Developer Intern",
    company: "Sample Tech Studio (Dev Preview)",
    location: "Bengaluru / Remote",
    workMode: "remote",
    employmentType: "internship",
    requiredSkills: ["React", "TypeScript", "REST APIs", "Testing"],
    description:
      "Sample development listing for testing Job Discovery & ATS matching. Build accessible React & TypeScript views and write unit tests.",
    applyUrl: null,
  },
  {
    sourceType: "dev_sample",
    title: "Junior Software Engineer",
    company: "Sample Labs (Dev Preview)",
    location: "Hyderabad",
    workMode: "hybrid",
    employmentType: "full_time",
    requiredSkills: ["TypeScript", "Node.js", "SQL", "Git"],
    description:
      "Sample development listing. Work across APIs and PostgreSQL schemas with automated testing.",
    applyUrl: null,
  },
];

export async function listMatchedJobs(
  userId: string,
  filters?: { q?: string; workMode?: string; employmentType?: string },
) {
  const store = getStore();
  const hasAuthorizedFeed = Boolean(env.jobFeedApiUrl);
  const includeDevSamples = env.nodeEnv !== "production" && !hasAuthorizedFeed;

  const [prefs, scoringInput, persistedJobs, savedIds] = await Promise.all([
    store.getPreferences(userId),
    buildScoringInput(userId),
    store.listJobs(userId, { ...filters, includeDevSamples }),
    store.listSavedJobIds(userId),
  ]);

  let jobs = persistedJobs;
  // Provide explicitly tagged dev sample listings only in non-production when no real jobs exist yet
  if (jobs.length === 0 && includeDevSamples) {
    jobs = DEV_SAMPLE_JOBS.map((j, idx) => ({
      ...j,
      id: `dev-sample-${idx + 1}`,
      userId: null,
      createdAt: new Date().toISOString(),
    })).filter((job) => {
      if (filters?.workMode && filters.workMode !== "all" && job.workMode !== filters.workMode) return false;
      if (filters?.employmentType && filters.employmentType !== "all" && job.employmentType !== filters.employmentType) return false;
      if (filters?.q) {
        const q = filters.q.toLowerCase();
        const hay = `${job.title} ${job.company} ${job.location} ${job.requiredSkills.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  const savedSet = new Set(savedIds);

  const enriched = jobs.map((job) => {
    const match = computeJobMatchScore(scoringInput, job, prefs.workMode, prefs.preferredCity);
    return {
      ...job,
      isSaved: savedSet.has(job.id),
      isIllustrativeSample: job.sourceType === "dev_sample",
      matchScore: match.score,
      matchedSkills: match.matchedSkills,
      missingSkills: match.missingSkills,
      matchExplanation: match.explanation,
    };
  });

  enriched.sort((a, b) => b.matchScore - a.matchScore);

  return {
    sourceStatus: hasAuthorizedFeed
      ? "authorized_feed"
      : includeDevSamples
        ? "dev_sample_or_user_submitted"
        : "user_submitted_only",
    disclaimer:
      "Job match scores are explainable profile-to-requirement estimates and never imply guaranteed shortlisting.",
    jobs: enriched,
  };
}
