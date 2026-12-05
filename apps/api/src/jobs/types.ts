import type { JobProviderSource, JobRemoteType } from "../db/types.js";

export type RealJobProviderName = Exclude<JobProviderSource, "user_submitted">;

export interface NormalizedJobListing {
  externalId: string;
  title: string;
  company: string;
  location: string;
  remoteType: JobRemoteType;
  workMode: "remote" | "hybrid" | "onsite" | "flexible";
  employmentType: "internship" | "full_time" | "part_time" | "contract";
  description: string;
  requirements: string[];
  requiredSkills: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  postedAt: string;
  expiresAt: string | null;
  source: RealJobProviderName;
  sourceUrl: string | null;
  applyUrl: string | null;
  isVerified: boolean;
  lastFetchedAt: string;
}

export interface ProviderFetchResult {
  provider: RealJobProviderName;
  configured: boolean;
  ok: boolean;
  jobs: NormalizedJobListing[];
  fetchedCount: number;
  error: string | null;
  fetchedAt: string;
}

export interface JobAggregatorRunSummary {
  startedAt: string;
  completedAt: string;
  persistedCount: number;
  purgedExpiredCount: number;
  totalUniqueJobs: number;
  providers: ProviderFetchResult[];
}
