import type { NormalizedJobListing } from "../types.js";

function normalizeFingerprintPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function computeJobFingerprint(job: Pick<NormalizedJobListing, "company" | "title" | "location">): string {
  const company = normalizeFingerprintPart(job.company);
  const title = normalizeFingerprintPart(job.title);
  const locPrimary = normalizeFingerprintPart(job.location.split(",")[0] ?? job.location);
  return `${company}::${title}::${locPrimary}`;
}

export function deduplicateNormalizedJobs(jobs: NormalizedJobListing[]): NormalizedJobListing[] {
  const bySourceExt = new Map<string, NormalizedJobListing>();
  for (const job of jobs) {
    const key = `${job.source}:${job.externalId}`;
    if (!bySourceExt.has(key)) {
      bySourceExt.set(key, job);
    }
  }

  const byFingerprint = new Map<string, NormalizedJobListing>();
  for (const job of bySourceExt.values()) {
    const fp = computeJobFingerprint(job);
    const existing = byFingerprint.get(fp);
    if (!existing) {
      byFingerprint.set(fp, job);
      continue;
    }

    const existingTs = Date.parse(existing.postedAt);
    const candidateTs = Date.parse(job.postedAt);
    const primary = candidateTs > existingTs ? job : existing;
    const secondary = primary === job ? existing : job;

    const mergedSkills = [...new Set([...primary.requiredSkills, ...secondary.requiredSkills])].slice(0, 15);
    byFingerprint.set(fp, {
      ...primary,
      requiredSkills: mergedSkills,
      salaryMin: primary.salaryMin ?? secondary.salaryMin,
      salaryMax: primary.salaryMax ?? secondary.salaryMax,
      currency: primary.currency ?? secondary.currency,
    });
  }

  return [...byFingerprint.values()];
}
