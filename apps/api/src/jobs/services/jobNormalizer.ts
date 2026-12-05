import type { JobRemoteType } from "../../db/types.js";
import type { NormalizedJobListing, RealJobProviderName } from "../types.js";

const COMMON_TECH_SKILLS = [
  "TypeScript",
  "JavaScript",
  "Python",
  "Java",
  "Kotlin",
  "Swift",
  "Go",
  "Rust",
  "C++",
  "C#",
  "React",
  "React Native",
  "Next.js",
  "Node.js",
  "Express",
  "NestJS",
  "FastAPI",
  "Django",
  "Spring Boot",
  "PostgreSQL",
  "MySQL",
  "MongoDB",
  "Redis",
  "GraphQL",
  "REST",
  "Docker",
  "Kubernetes",
  "AWS",
  "GCP",
  "Azure",
  "Terraform",
  "CI/CD",
  "Git",
  "Linux",
  "SQL",
  "Supabase",
  "Firebase",
  "Android",
  "iOS",
  "Figma",
  "Machine Learning",
  "PyTorch",
  "TensorFlow",
  "LLM",
  "Tailwind",
  "Microservices",
];

const HTML_ENTITY_MAP: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " ",
};

export function stripHtmlToText(raw: string | null | undefined, maxLength = 8000): string {
  if (!raw) return "";
  // Decode double-escaped HTML from feeds like Greenhouse before stripping tags.
  let decoded = raw;
  for (let i = 0; i < 2; i += 1) {
    decoded = decoded.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => HTML_ENTITY_MAP[m] ?? m);
  }
  const clean = decoded
    .replace(/<\/(p|div|li|h[1-6]|br)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return clean.slice(0, maxLength);
}

export function extractSkillsFromJobText(title: string, description: string, explicitTags: string[] = []): string[] {
  const found = new Set<string>();
  for (const tag of explicitTags) {
    const clean = tag.trim();
    if (clean.length >= 2 && clean.length <= 45) {
      found.add(clean);
    }
  }
  const haystack = `${title}\n${description}`;
  for (const skill of COMMON_TECH_SKILLS) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
    if (regex.test(haystack)) {
      found.add(skill);
    }
  }
  return [...found].slice(0, 15);
}

export function extractRequirementLines(description: string): string[] {
  const lines = description
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s•\-*]+/, "").trim())
    .filter((line) => line.length >= 16 && line.length <= 180);

  const reqKeywords = /\b(experience|proficient|knowledge|familiar|degree|bs|b\.tech|build|design|years|skills?|required|strong|understanding)\b/i;
  const prioritized = lines.filter((line) => reqKeywords.test(line));
  return (prioritized.length > 0 ? prioritized : lines).slice(0, 6);
}

export function inferRemoteAndWorkMode(
  location: string,
  title: string,
  description: string,
  hint?: string | null,
): { remoteType: JobRemoteType; workMode: "remote" | "hybrid" | "onsite" | "flexible" } {
  const combined = `${hint ?? ""} ${location} ${title}`.toLowerCase();
  const descSample = description.slice(0, 1000).toLowerCase();

  if (/\bremote\b|\bworldwide\b|\banywhere\b|\bwork from home\b|\bwfh\b/.test(combined)) {
    if (/\bhybrid\b/.test(combined)) return { remoteType: "hybrid", workMode: "hybrid" };
    return { remoteType: "remote", workMode: "remote" };
  }
  if (/\bhybrid\b/.test(combined) || /\bhybrid\b/.test(descSample)) {
    return { remoteType: "hybrid", workMode: "hybrid" };
  }
  if (/\bflexible\b/.test(combined)) {
    return { remoteType: "flexible", workMode: "flexible" };
  }
  if (/\bon-?site\b|\bin[- ]office\b/.test(combined)) {
    return { remoteType: "onsite", workMode: "onsite" };
  }
  if (/\bremote\b/.test(descSample)) {
    return { remoteType: "remote", workMode: "remote" };
  }
  if (location.trim().length > 0) {
    return { remoteType: "onsite", workMode: "onsite" };
  }
  return { remoteType: "unknown", workMode: "flexible" };
}

export function inferEmploymentType(
  title: string,
  rawType?: string | null,
): "internship" | "full_time" | "part_time" | "contract" {
  const text = `${rawType ?? ""} ${title}`.toLowerCase();
  if (/\bintern\b|\binternship\b|\btrainee\b|\bco-op\b/.test(text)) return "internship";
  if (/\bpart[-_ ]?time\b/.test(text)) return "part_time";
  if (/\bcontract\b|\bfreelance\b|\btemporary\b|\bconsultant\b/.test(text)) return "contract";
  return "full_time";
}

export function normalizeIsoDate(raw: string | number | null | undefined, fallbackIso: string): string {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (typeof raw === "string" && raw.trim()) {
    const d = new Date(raw.trim());
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return fallbackIso;
}

export interface RawProviderJobInput {
  externalId: string;
  title: string;
  company: string;
  location: string;
  rawRemoteHint?: string | null;
  rawEmploymentType?: string | null;
  rawDescription: string;
  explicitTags?: string[];
  salaryMin?: number | null;
  salaryMax?: number | null;
  currency?: string | null;
  postedAt?: string | number | null;
  expiresAt?: string | number | null;
  source: RealJobProviderName;
  sourceUrl?: string | null;
  applyUrl?: string | null;
  isVerified?: boolean;
}

export function normalizeProviderJob(input: RawProviderJobInput, fetchedAt = new Date().toISOString()): NormalizedJobListing | null {
  const title = input.title.trim();
  const company = input.company.trim();
  const applyUrl = input.applyUrl?.trim() || input.sourceUrl?.trim() || null;
  const externalId = input.externalId.trim();

  // Require real external ID, title, company, and valid HTTP(S) apply/source URL.
  if (!externalId || !title || !company || !applyUrl || !/^https?:\/\//i.test(applyUrl)) {
    return null;
  }

  const location = input.location.trim() || "Remote";
  const description = stripHtmlToText(input.rawDescription) || `${title} at ${company} (${location})`;
  const { remoteType, workMode } = inferRemoteAndWorkMode(location, title, description, input.rawRemoteHint);
  const employmentType = inferEmploymentType(title, input.rawEmploymentType);
  const requiredSkills = extractSkillsFromJobText(title, description, input.explicitTags ?? []);
  const reqLines = extractRequirementLines(description);
  const requirements = reqLines.length > 0 ? reqLines : requiredSkills;

  const postedAt = normalizeIsoDate(input.postedAt, fetchedAt);
  const defaultExpiry = new Date(Date.parse(postedAt) + 45 * 86_400_000).toISOString();
  const expiresAt = input.expiresAt ? normalizeIsoDate(input.expiresAt, defaultExpiry) : defaultExpiry;

  return {
    externalId,
    title: title.slice(0, 180),
    company: company.slice(0, 140),
    location: location.slice(0, 140),
    remoteType,
    workMode,
    employmentType,
    description,
    requirements,
    requiredSkills: requiredSkills.length > 0 ? requiredSkills : ["Problem Solving"],
    salaryMin: typeof input.salaryMin === "number" && Number.isFinite(input.salaryMin) ? Math.round(input.salaryMin) : null,
    salaryMax: typeof input.salaryMax === "number" && Number.isFinite(input.salaryMax) ? Math.round(input.salaryMax) : null,
    currency: input.currency?.trim() || null,
    postedAt,
    expiresAt,
    source: input.source,
    sourceUrl: input.sourceUrl?.trim() || applyUrl,
    applyUrl,
    isVerified: input.isVerified ?? true,
    lastFetchedAt: fetchedAt,
  };
}
