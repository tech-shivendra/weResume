import { z } from "zod";
export declare const EXTENDED_ROADMAP_PROVIDERS: readonly ["github", "linkedin", "leetcode", "codeforces", "codechef", "geeksforgeeks", "hackerrank", "unstop", "figma", "google_drive", "kaggle", "gitlab", "stackoverflow"];
export type ExtendedPlatformProvider = (typeof EXTENDED_ROADMAP_PROVIDERS)[number];
export declare const SYNC_LIFECYCLE_STATES: readonly ["connected", "syncing", "up_to_date", "update_available", "failed", "permission_required", "disconnected"];
export type SyncLifecycleState = (typeof SYNC_LIFECYCLE_STATES)[number];
export declare const CENTRALIZED_RECORD_CATEGORIES: readonly ["personal_info", "education", "technical_skill", "soft_skill", "work_experience", "project", "achievement", "certification", "coding_performance", "open_source_contribution", "design_portfolio", "publication", "professional_interest"];
export type CentralizedRecordCategory = (typeof CENTRALIZED_RECORD_CATEGORIES)[number];
export declare const VERIFICATION_STATUSES: readonly ["verified", "user_confirmed", "ai_inferred", "needs_review", "unavailable"];
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export declare const GITHUB_USER_ROLES: readonly ["owner", "maintainer", "collaborator", "contributor"];
export type GitHubUserRole = (typeof GITHUB_USER_ROLES)[number];
export declare const githubProjectIntelligenceReportSchema: z.ZodObject<{
    projectName: z.ZodString;
    description: z.ZodString;
    technologies: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    architecture: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    features: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    engineeringPractices: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    userContribution: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    complexityAssessment: z.ZodString;
    resumeHighlights: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    sourceEvidence: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    lastAnalyzedAt: z.ZodString;
}, "strip", z.ZodTypeAny, {
    description: string;
    projectName: string;
    technologies: string[];
    architecture: string[];
    features: string[];
    engineeringPractices: string[];
    userContribution: string[];
    complexityAssessment: string;
    resumeHighlights: string[];
    sourceEvidence: string[];
    lastAnalyzedAt: string;
}, {
    description: string;
    projectName: string;
    complexityAssessment: string;
    lastAnalyzedAt: string;
    technologies?: string[] | undefined;
    architecture?: string[] | undefined;
    features?: string[] | undefined;
    engineeringPractices?: string[] | undefined;
    userContribution?: string[] | undefined;
    resumeHighlights?: string[] | undefined;
    sourceEvidence?: string[] | undefined;
}>;
export type GitHubProjectIntelligenceReport = z.infer<typeof githubProjectIntelligenceReportSchema>;
export declare const leetCodeStatsPayloadSchema: z.ZodObject<{
    username: z.ZodString;
    profileUrl: z.ZodOptional<z.ZodString>;
    totalSolved: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    easySolved: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    mediumSolved: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    hardSolved: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    contestRating: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    contestParticipation: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    ranking: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    recentActivity: z.ZodDefault<z.ZodArray<z.ZodObject<{
        title: z.ZodString;
        difficulty: z.ZodOptional<z.ZodEnum<["easy", "medium", "hard"]>>;
        solvedAt: z.ZodOptional<z.ZodString>;
    }, "strip", z.ZodTypeAny, {
        title: string;
        difficulty?: "easy" | "medium" | "hard" | undefined;
        solvedAt?: string | undefined;
    }, {
        title: string;
        difficulty?: "easy" | "medium" | "hard" | undefined;
        solvedAt?: string | undefined;
    }>, "many">>;
    sourceMethod: z.ZodDefault<z.ZodEnum<["public_profile_api", "user_export_json", "user_confirmed"]>>;
    unavailableFields: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
}, "strip", z.ZodTypeAny, {
    recentActivity: {
        title: string;
        difficulty?: "easy" | "medium" | "hard" | undefined;
        solvedAt?: string | undefined;
    }[];
    sourceMethod: "public_profile_api" | "user_export_json" | "user_confirmed";
    username: string;
    unavailableFields: string[];
    easySolved?: number | null | undefined;
    mediumSolved?: number | null | undefined;
    hardSolved?: number | null | undefined;
    contestParticipation?: number | null | undefined;
    ranking?: number | null | undefined;
    profileUrl?: string | undefined;
    totalSolved?: number | null | undefined;
    contestRating?: number | null | undefined;
}, {
    username: string;
    easySolved?: number | null | undefined;
    mediumSolved?: number | null | undefined;
    hardSolved?: number | null | undefined;
    contestParticipation?: number | null | undefined;
    ranking?: number | null | undefined;
    recentActivity?: {
        title: string;
        difficulty?: "easy" | "medium" | "hard" | undefined;
        solvedAt?: string | undefined;
    }[] | undefined;
    sourceMethod?: "public_profile_api" | "user_export_json" | "user_confirmed" | undefined;
    profileUrl?: string | undefined;
    totalSolved?: number | null | undefined;
    contestRating?: number | null | undefined;
    unavailableFields?: string[] | undefined;
}>;
export type LeetCodeStatsPayload = z.infer<typeof leetCodeStatsPayloadSchema>;
export declare const normalizedCareerRecordSchema: z.ZodObject<{
    id: z.ZodString;
    category: z.ZodEnum<["personal_info", "education", "technical_skill", "soft_skill", "work_experience", "project", "achievement", "certification", "coding_performance", "open_source_contribution", "design_portfolio", "publication", "professional_interest"]>;
    title: z.ZodString;
    description: z.ZodString;
    sourcePlatform: z.ZodString;
    sourceUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    evidence: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    confidence: z.ZodNumber;
    verificationStatus: z.ZodEnum<["verified", "user_confirmed", "ai_inferred", "needs_review", "unavailable"]>;
    firstObservedAt: z.ZodString;
    lastUpdatedAt: z.ZodString;
    userApproved: z.ZodBoolean;
}, "strip", z.ZodTypeAny, {
    title: string;
    description: string;
    id: string;
    category: "achievement" | "certification" | "education" | "project" | "personal_info" | "technical_skill" | "soft_skill" | "work_experience" | "coding_performance" | "open_source_contribution" | "design_portfolio" | "publication" | "professional_interest";
    sourcePlatform: string;
    evidence: string[];
    confidence: number;
    verificationStatus: "ai_inferred" | "user_confirmed" | "verified" | "needs_review" | "unavailable";
    firstObservedAt: string;
    lastUpdatedAt: string;
    userApproved: boolean;
    sourceUrl?: string | null | undefined;
}, {
    title: string;
    description: string;
    id: string;
    category: "achievement" | "certification" | "education" | "project" | "personal_info" | "technical_skill" | "soft_skill" | "work_experience" | "coding_performance" | "open_source_contribution" | "design_portfolio" | "publication" | "professional_interest";
    sourcePlatform: string;
    confidence: number;
    verificationStatus: "ai_inferred" | "user_confirmed" | "verified" | "needs_review" | "unavailable";
    firstObservedAt: string;
    lastUpdatedAt: string;
    userApproved: boolean;
    sourceUrl?: string | null | undefined;
    evidence?: string[] | undefined;
}>;
export type NormalizedCareerRecord = z.infer<typeof normalizedCareerRecordSchema>;
export declare const careerContextSchema: z.ZodObject<{
    careerProfile: z.ZodObject<{
        education: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        primarySkills: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        secondarySkills: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        projects: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        experience: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        achievements: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        codingProfile: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
        careerInterests: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        learningGoals: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        developmentAreas: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        experience: string[];
        projects: string[];
        education: string[];
        achievements: string[];
        primarySkills: string[];
        secondarySkills: string[];
        codingProfile: Record<string, unknown>;
        careerInterests: string[];
        learningGoals: string[];
        developmentAreas: string[];
    }, {
        experience?: string[] | undefined;
        projects?: string[] | undefined;
        education?: string[] | undefined;
        achievements?: string[] | undefined;
        primarySkills?: string[] | undefined;
        secondarySkills?: string[] | undefined;
        codingProfile?: Record<string, unknown> | undefined;
        careerInterests?: string[] | undefined;
        learningGoals?: string[] | undefined;
        developmentAreas?: string[] | undefined;
    }>;
    updatedAt: z.ZodString;
}, "strip", z.ZodTypeAny, {
    careerProfile: {
        experience: string[];
        projects: string[];
        education: string[];
        achievements: string[];
        primarySkills: string[];
        secondarySkills: string[];
        codingProfile: Record<string, unknown>;
        careerInterests: string[];
        learningGoals: string[];
        developmentAreas: string[];
    };
    updatedAt: string;
}, {
    careerProfile: {
        experience?: string[] | undefined;
        projects?: string[] | undefined;
        education?: string[] | undefined;
        achievements?: string[] | undefined;
        primarySkills?: string[] | undefined;
        secondarySkills?: string[] | undefined;
        codingProfile?: Record<string, unknown> | undefined;
        careerInterests?: string[] | undefined;
        learningGoals?: string[] | undefined;
        developmentAreas?: string[] | undefined;
    };
    updatedAt: string;
}>;
export type CareerContextDocument = z.infer<typeof careerContextSchema>;
export declare const updateCareerContextSchema: z.ZodObject<{
    careerInterests: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
    learningGoals: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
    userNotes: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    careerInterests?: string[] | undefined;
    learningGoals?: string[] | undefined;
    userNotes?: string | null | undefined;
}, {
    careerInterests?: string[] | undefined;
    learningGoals?: string[] | undefined;
    userNotes?: string | null | undefined;
}>;
export declare const adminUpdateConfigSchema: z.ZodObject<{
    enabledProviders: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodBoolean>>;
    geminiModel: z.ZodOptional<z.ZodString>;
    dailyAiRequestLimit: z.ZodOptional<z.ZodNumber>;
    dailyRepoAnalysisLimit: z.ZodOptional<z.ZodNumber>;
    dailySyncLimit: z.ZodOptional<z.ZodNumber>;
    syncIntervalMinutes: z.ZodOptional<z.ZodNumber>;
    featureFlags: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodBoolean>>;
}, "strip", z.ZodTypeAny, {
    enabledProviders?: Record<string, boolean> | undefined;
    geminiModel?: string | undefined;
    dailyAiRequestLimit?: number | undefined;
    dailyRepoAnalysisLimit?: number | undefined;
    dailySyncLimit?: number | undefined;
    syncIntervalMinutes?: number | undefined;
    featureFlags?: Record<string, boolean> | undefined;
}, {
    enabledProviders?: Record<string, boolean> | undefined;
    geminiModel?: string | undefined;
    dailyAiRequestLimit?: number | undefined;
    dailyRepoAnalysisLimit?: number | undefined;
    dailySyncLimit?: number | undefined;
    syncIntervalMinutes?: number | undefined;
    featureFlags?: Record<string, boolean> | undefined;
}>;
//# sourceMappingURL=careerIntelligence.d.ts.map