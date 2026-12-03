import type { AtsAnalysisResult, ReadinessResult, ResumeContent, SkillGapItem, SkillLevel } from "./schemas.js";
export interface RoleSkillBenchmark {
    core: string[];
    supporting: string[];
}
export declare const ROLE_SKILL_BENCHMARKS: Record<string, RoleSkillBenchmark>;
export interface ScoringProfileInput {
    targetRole: string;
    headline?: string | null;
    summary?: string | null;
    fullName?: string | null;
    country?: string | null;
    skills: Array<{
        name: string;
        level: SkillLevel;
        evidenceCount: number;
    }>;
    projects: Array<{
        title: string;
        description: string;
        techStack: string[];
        repoUrl?: string | null;
        liveUrl?: string | null;
    }>;
    experiences: Array<{
        title: string;
        company: string;
        description: string;
    }>;
    educationCount: number;
    connectedProvidersCount: number;
    codingSolvedCount: number;
    hasApprovedResume: boolean;
}
export declare function getBenchmarkForRole(targetRole: string): RoleSkillBenchmark;
/**
 * Documented, explainable Career Readiness rubric (0-100).
 * Never returns a hardcoded placeholder; all points derive from verified profile inputs.
 */
export declare function computeCareerReadiness(input: ScoringProfileInput): ReadinessResult;
export declare function classifySkillGaps(input: ScoringProfileInput): SkillGapItem[];
export declare function evaluateAtsHeuristic(resumeText: string, jobDescription: string): AtsAnalysisResult;
export declare function resumeContentToPlainText(content: ResumeContent): string;
export declare function computeJobMatchScore(profile: ScoringProfileInput, job: {
    title: string;
    requiredSkills: string[];
    workMode: string;
    location: string;
}, preferredWorkMode?: string | null, preferredCity?: string | null): {
    score: number;
    matchedSkills: string[];
    missingSkills: string[];
    explanation: string;
};
//# sourceMappingURL=scoring.d.ts.map