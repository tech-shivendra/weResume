import { z } from "zod";
import { PLATFORM_PROVIDERS } from "./schemas.js";

export const EXTENDED_ROADMAP_PROVIDERS = [
  ...PLATFORM_PROVIDERS,
  "figma",
  "google_drive",
  "kaggle",
  "gitlab",
  "stackoverflow",
] as const;

export type ExtendedPlatformProvider = (typeof EXTENDED_ROADMAP_PROVIDERS)[number];

export const SYNC_LIFECYCLE_STATES = [
  "connected",
  "syncing",
  "up_to_date",
  "update_available",
  "failed",
  "permission_required",
  "disconnected",
] as const;

export type SyncLifecycleState = (typeof SYNC_LIFECYCLE_STATES)[number];

export const CENTRALIZED_RECORD_CATEGORIES = [
  "personal_info",
  "education",
  "technical_skill",
  "soft_skill",
  "work_experience",
  "project",
  "achievement",
  "certification",
  "coding_performance",
  "open_source_contribution",
  "design_portfolio",
  "publication",
  "professional_interest",
] as const;

export type CentralizedRecordCategory = (typeof CENTRALIZED_RECORD_CATEGORIES)[number];

export const VERIFICATION_STATUSES = [
  "verified",
  "user_confirmed",
  "ai_inferred",
  "needs_review",
  "unavailable",
] as const;

export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const GITHUB_USER_ROLES = ["owner", "maintainer", "collaborator", "contributor"] as const;
export type GitHubUserRole = (typeof GITHUB_USER_ROLES)[number];

export const githubProjectIntelligenceReportSchema = z.object({
  projectName: z.string(),
  description: z.string(),
  technologies: z.array(z.string()).default([]),
  architecture: z.array(z.string()).default([]),
  features: z.array(z.string()).default([]),
  engineeringPractices: z.array(z.string()).default([]),
  userContribution: z.array(z.string()).default([]),
  complexityAssessment: z.string(),
  resumeHighlights: z.array(z.string()).default([]),
  sourceEvidence: z.array(z.string()).default([]),
  lastAnalyzedAt: z.string(),
});

export type GitHubProjectIntelligenceReport = z.infer<typeof githubProjectIntelligenceReportSchema>;

export const leetCodeStatsPayloadSchema = z.object({
  username: z.string().trim().min(1).max(80),
  profileUrl: z.string().url().optional(),
  totalSolved: z.number().int().min(0).nullable().optional(),
  easySolved: z.number().int().min(0).nullable().optional(),
  mediumSolved: z.number().int().min(0).nullable().optional(),
  hardSolved: z.number().int().min(0).nullable().optional(),
  contestRating: z.number().min(0).nullable().optional(),
  contestParticipation: z.number().int().min(0).nullable().optional(),
  ranking: z.number().int().min(1).nullable().optional(),
  recentActivity: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        difficulty: z.enum(["easy", "medium", "hard"]).optional(),
        solvedAt: z.string().max(40).optional(),
      }),
    )
    .max(20)
    .default([]),
  sourceMethod: z.enum(["public_profile_api", "user_export_json", "user_confirmed"]).default("user_confirmed"),
  unavailableFields: z.array(z.string()).default([]),
});

export type LeetCodeStatsPayload = z.infer<typeof leetCodeStatsPayloadSchema>;

export const normalizedCareerRecordSchema = z.object({
  id: z.string(),
  category: z.enum(CENTRALIZED_RECORD_CATEGORIES),
  title: z.string(),
  description: z.string(),
  sourcePlatform: z.string(),
  sourceUrl: z.string().nullable().optional(),
  evidence: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
  firstObservedAt: z.string(),
  lastUpdatedAt: z.string(),
  userApproved: z.boolean(),
});

export type NormalizedCareerRecord = z.infer<typeof normalizedCareerRecordSchema>;

export const careerContextSchema = z.object({
  careerProfile: z.object({
    education: z.array(z.string()).default([]),
    primarySkills: z.array(z.string()).default([]),
    secondarySkills: z.array(z.string()).default([]),
    projects: z.array(z.string()).default([]),
    experience: z.array(z.string()).default([]),
    achievements: z.array(z.string()).default([]),
    codingProfile: z.record(z.unknown()).default({}),
    careerInterests: z.array(z.string()).default([]),
    learningGoals: z.array(z.string()).default([]),
    developmentAreas: z.array(z.string()).default([]),
  }),
  updatedAt: z.string(),
});

export type CareerContextDocument = z.infer<typeof careerContextSchema>;

export const updateCareerContextSchema = z.object({
  careerInterests: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  learningGoals: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  userNotes: z.string().trim().max(2000).nullable().optional(),
});

export const adminUpdateConfigSchema = z.object({
  enabledProviders: z.record(z.boolean()).optional(),
  geminiModel: z.string().trim().min(3).max(80).optional(),
  dailyAiRequestLimit: z.number().int().min(5).max(5000).optional(),
  dailyRepoAnalysisLimit: z.number().int().min(1).max(500).optional(),
  dailySyncLimit: z.number().int().min(1).max(500).optional(),
  syncIntervalMinutes: z.number().int().min(5).max(10080).optional(),
  featureFlags: z.record(z.boolean()).optional(),
});
