import type { JobListingRecord } from "../../db/types.js";
import type { NormalizedJobListing } from "../types.js";

const DEFAULT_MAX_AGE_DAYS = 45;

export function isJobExpired(
  job: Pick<JobListingRecord | NormalizedJobListing, "expiresAt" | "postedAt">,
  nowMs = Date.now(),
  maxAgeDays = DEFAULT_MAX_AGE_DAYS,
): boolean {
  if (job.expiresAt) {
    const expiresMs = Date.parse(job.expiresAt);
    if (!Number.isNaN(expiresMs) && expiresMs <= nowMs) {
      return true;
    }
  }

  if (job.postedAt) {
    const postedMs = Date.parse(job.postedAt);
    if (!Number.isNaN(postedMs) && nowMs - postedMs > maxAgeDays * 86_400_000) {
      return true;
    }
  }

  return false;
}

export function filterActiveNormalizedJobs(jobs: NormalizedJobListing[], nowMs = Date.now()): NormalizedJobListing[] {
  return jobs.filter((job) => !isJobExpired(job, nowMs));
}
