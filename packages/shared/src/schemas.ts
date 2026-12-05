import { z } from "zod";

export const TARGET_ROLES = [
  "Frontend Developer",
  "Backend Developer",
  "Full-stack Developer",
  "Mobile Developer",
  "Data Analyst",
  "AI / ML Engineer",
  "Software Engineer",
  "Custom role",
] as const;

export const EXPERIENCE_LEVELS = [
  "Student / Fresher",
  "Internship",
  "0–2 years",
  "2–5 years",
  "Custom",
] as const;

export const WORK_MODES = ["remote", "hybrid", "onsite", "flexible"] as const;
export const EMPLOYMENT_TYPES = ["internship", "full_time", "part_time", "contract"] as const;

export const PLATFORM_PROVIDERS = [
  "github",
  "linkedin",
  "leetcode",
  "codeforces",
  "codechef",
  "geeksforgeeks",
  "hackerrank",
  "unstop",
] as const;

export type PlatformProvider = (typeof PLATFORM_PROVIDERS)[number];

export const CONNECTION_STATUSES = [
  "connected",
  "pending",
  "needs_attention",
  "disconnected",
] as const;

export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export const PROVENANCE_TYPES = ["provider", "user", "ai_inferred", "document_import"] as const;
export type ProvenanceType = (typeof PROVENANCE_TYPES)[number];

export const SKILL_LEVELS = ["strong", "developing", "needs_evidence"] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(1).max(120).optional(),
  headline: z.string().trim().max(200).optional(),
  avatarUrl: z.string().url().nullable().optional(),
  onboardingStep: z.number().int().min(1).max(6).optional(),
  onboardingCompleted: z.boolean().optional(),
});

export const updatePreferencesSchema = z.object({
  targetRole: z.string().trim().min(1).max(100),
  customRole: z.string().trim().max(100).nullable().optional(),
  experienceLevel: z.string().trim().min(1).max(60),
  customExperience: z.string().trim().max(80).nullable().optional(),
  country: z.string().trim().min(1).max(80),
  preferredCity: z.string().trim().max(80).nullable().optional(),
  workMode: z.enum(WORK_MODES),
  employmentType: z.enum(EMPLOYMENT_TYPES).nullable().optional(),
});

export const connectPlatformSchema = z.object({
  handleOrUrl: z.string().trim().min(1).max(300).optional(),
  authMode: z.enum(["oauth", "public_handle", "profile_url", "manual_verified"]).optional(),
  includePrivateRepos: z.boolean().optional(),
  redirectTo: z.string().trim().max(300).optional(),
  manualStats: z
    .object({
      solvedCount: z.number().int().min(0).max(50000).optional(),
      easySolved: z.number().int().min(0).max(20000).optional(),
      mediumSolved: z.number().int().min(0).max(20000).optional(),
      hardSolved: z.number().int().min(0).max(20000).optional(),
      rating: z.number().int().min(0).max(5000).optional(),
      contestParticipation: z.number().int().min(0).max(2000).optional(),
      ranking: z.number().int().min(1).max(50000000).optional(),
      rankOrTier: z.string().trim().max(80).optional(),
      recentActivity: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(160),
            difficulty: z.enum(["easy", "medium", "hard"]).optional(),
            solvedAt: z.string().max(40).optional(),
          }),
        )
        .max(20)
        .optional(),
      sourceMethod: z.enum(["public_profile_api", "user_export_json", "user_confirmed"]).optional(),
      badges: z.array(z.string().trim().max(80)).max(20).optional(),
      certificates: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(150),
            url: z.string().url().optional(),
          }),
        )
        .max(20)
        .optional(),
      competitions: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(150),
            achievement: z.string().trim().max(150).optional(),
            url: z.string().url().optional(),
          }),
        )
        .max(20)
        .optional(),
    })
    .optional(),
});

export const projectInputSchema = z.object({
  title: z.string().trim().min(1).max(140),
  description: z.string().trim().min(1).max(2000),
  techStack: z.array(z.string().trim().min(1).max(60)).max(25).default([]),
  repoUrl: z.string().url().nullable().optional(),
  liveUrl: z.string().url().nullable().optional(),
  stars: z.number().int().min(0).default(0),
});

export const experienceInputSchema = z.object({
  title: z.string().trim().min(1).max(140),
  company: z.string().trim().min(1).max(140),
  location: z.string().trim().max(120).nullable().optional(),
  startDate: z.string().trim().min(1).max(30),
  endDate: z.string().trim().max(30).nullable().optional(),
  isCurrent: z.boolean().default(false),
  description: z.string().trim().max(2500).default(""),
});

export const educationInputSchema = z.object({
  institution: z.string().trim().min(1).max(160),
  degree: z.string().trim().min(1).max(120),
  fieldOfStudy: z.string().trim().max(120).nullable().optional(),
  startYear: z.number().int().min(1960).max(2035).nullable().optional(),
  endYear: z.number().int().min(1960).max(2040).nullable().optional(),
  grade: z.string().trim().max(40).nullable().optional(),
});

export const achievementInputSchema = z.object({
  title: z.string().trim().min(1).max(180),
  issuerOrEvent: z.string().trim().max(160).nullable().optional(),
  type: z.enum(["certification", "achievement", "competition"]).default("achievement"),
  awardedAt: z.string().trim().max(40).nullable().optional(),
  credentialUrl: z.string().url().nullable().optional(),
});

export const skillInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  level: z.enum(SKILL_LEVELS).default("developing"),
});

export const resumeSectionOrderSchema = z.array(
  z.enum(["summary", "experience", "projects", "skills", "education", "achievements", "certifications"]),
);

export const resumeContentSchema = z.object({
  header: z.object({
    fullName: z.string(),
    headline: z.string(),
    email: z.string().optional(),
    location: z.string().optional(),
    links: z.array(z.object({ label: z.string(), url: z.string() })).default([]),
  }),
  summary: z.string(),
  experiences: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      company: z.string(),
      location: z.string().nullable().optional(),
      startDate: z.string(),
      endDate: z.string().nullable().optional(),
      isCurrent: z.boolean(),
      bullets: z.array(z.string()),
      provenance: z.enum(PROVENANCE_TYPES),
    }),
  ),
  projects: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      techStack: z.array(z.string()),
      bullets: z.array(z.string()),
      repoUrl: z.string().nullable().optional(),
      liveUrl: z.string().nullable().optional(),
      provenance: z.enum(PROVENANCE_TYPES),
    }),
  ),
  skills: z.array(
    z.object({
      name: z.string(),
      level: z.enum(SKILL_LEVELS),
      provenance: z.enum(PROVENANCE_TYPES),
    }),
  ),
  education: z.array(
    z.object({
      id: z.string(),
      institution: z.string(),
      degree: z.string(),
      fieldOfStudy: z.string().nullable().optional(),
      startYear: z.number().nullable().optional(),
      endYear: z.number().nullable().optional(),
      grade: z.string().nullable().optional(),
    }),
  ),
  achievements: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      issuerOrEvent: z.string().nullable().optional(),
      type: z.enum(["certification", "achievement", "competition"]),
      awardedAt: z.string().nullable().optional(),
      credentialUrl: z.string().nullable().optional(),
    }),
  ),
});

export type ResumeContent = z.infer<typeof resumeContentSchema>;

export const createResumeVersionSchema = z.object({
  targetRole: z.string().trim().min(1).max(100).optional(),
  changeSummary: z.string().trim().min(1).max(300),
  content: resumeContentSchema,
  sectionOrder: resumeSectionOrderSchema.optional(),
  approvalState: z.enum(["draft", "approved"]).default("approved"),
});

export const resolveSuggestionSchema = z.object({
  action: z.enum(["accept", "edit", "reject"]),
  editedText: z.string().trim().min(1).max(2000).optional(),
});

export const atsAnalyzeSchema = z.object({
  resumeVersionId: z.string().uuid().optional(),
  resumeText: z.string().trim().min(40).max(40000).optional(),
  jobTitle: z.string().trim().min(1).max(140).optional(),
  jobDescription: z.string().trim().min(30).max(25000),
});

export const roadmapGenerateSchema = z.object({
  planType: z.enum(["7_day", "30_day", "project", "interview"]).default("30_day"),
  targetRole: z.string().trim().min(1).max(100).optional(),
});

export const submitJobSchema = z.object({
  title: z.string().trim().min(1).max(140),
  company: z.string().trim().min(1).max(140),
  location: z.string().trim().min(1).max(120),
  workMode: z.enum(WORK_MODES).default("remote"),
  employmentType: z.enum(EMPLOYMENT_TYPES).default("full_time"),
  description: z.string().trim().min(20).max(15000),
  requiredSkills: z.array(z.string().trim().min(1).max(60)).max(25).default([]),
  applyUrl: z.string().url().nullable().optional(),
});

export const sendAgentMessageSchema = z.object({
  content: z.string().trim().min(1).max(4000),
});

export interface ReadinessDimension {
  key: string;
  label: string;
  score: number;
  maxScore: number;
  explanation: string;
}

export interface ReadinessResult {
  totalScore: number;
  summary: string;
  dimensions: ReadinessDimension[];
  missingEvidence: string[];
  disclaimer: string;
}

export interface SkillGapItem {
  skill: string;
  status: SkillLevel;
  evidenceSummary: string;
  recommendedAction: string;
}

export interface AtsAnalysisResult {
  overallScore: number;
  disclaimer: string;
  categories: {
    keywordAlignment: { score: number; label: string; reason: string };
    requiredSkills: { score: number; label: string; reason: string };
    experienceRelevance: { score: number; label: string; reason: string };
    formattingAndStructure: { score: number; label: string; reason: string };
  };
  matchedKeywords: string[];
  missingSkills: string[];
  weakOrUnsupportedClaims: string[];
  recommendations: Array<{
    title: string;
    reason: string;
    suggestedBullet?: string;
    section: string;
  }>;
}
