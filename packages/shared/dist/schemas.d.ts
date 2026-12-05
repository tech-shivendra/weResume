import { z } from "zod";
export declare const TARGET_ROLES: readonly ["Frontend Developer", "Backend Developer", "Full-stack Developer", "Mobile Developer", "Data Analyst", "AI / ML Engineer", "Software Engineer", "Custom role"];
export declare const EXPERIENCE_LEVELS: readonly ["Student / Fresher", "Internship", "0–2 years", "2–5 years", "Custom"];
export declare const WORK_MODES: readonly ["remote", "hybrid", "onsite", "flexible"];
export declare const EMPLOYMENT_TYPES: readonly ["internship", "full_time", "part_time", "contract"];
export declare const PLATFORM_PROVIDERS: readonly ["github", "linkedin", "leetcode", "codeforces", "codechef", "geeksforgeeks", "hackerrank", "unstop"];
export type PlatformProvider = (typeof PLATFORM_PROVIDERS)[number];
export declare const CONNECTION_STATUSES: readonly ["connected", "pending", "needs_attention", "disconnected"];
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];
export declare const PROVENANCE_TYPES: readonly ["provider", "user", "ai_inferred", "document_import"];
export type ProvenanceType = (typeof PROVENANCE_TYPES)[number];
export declare const SKILL_LEVELS: readonly ["strong", "developing", "needs_evidence"];
export type SkillLevel = (typeof SKILL_LEVELS)[number];
export declare const updateProfileSchema: z.ZodObject<{
    fullName: z.ZodOptional<z.ZodString>;
    headline: z.ZodOptional<z.ZodString>;
    avatarUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    onboardingStep: z.ZodOptional<z.ZodNumber>;
    onboardingCompleted: z.ZodOptional<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    fullName?: string | undefined;
    headline?: string | undefined;
    avatarUrl?: string | null | undefined;
    onboardingStep?: number | undefined;
    onboardingCompleted?: boolean | undefined;
}, {
    fullName?: string | undefined;
    headline?: string | undefined;
    avatarUrl?: string | null | undefined;
    onboardingStep?: number | undefined;
    onboardingCompleted?: boolean | undefined;
}>;
export declare const updatePreferencesSchema: z.ZodObject<{
    targetRole: z.ZodString;
    customRole: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    experienceLevel: z.ZodString;
    customExperience: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    country: z.ZodString;
    preferredCity: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    workMode: z.ZodEnum<["remote", "hybrid", "onsite", "flexible"]>;
    employmentType: z.ZodOptional<z.ZodNullable<z.ZodEnum<["internship", "full_time", "part_time", "contract"]>>>;
}, "strip", z.ZodTypeAny, {
    targetRole: string;
    experienceLevel: string;
    country: string;
    workMode: "remote" | "hybrid" | "onsite" | "flexible";
    customRole?: string | null | undefined;
    customExperience?: string | null | undefined;
    preferredCity?: string | null | undefined;
    employmentType?: "internship" | "full_time" | "part_time" | "contract" | null | undefined;
}, {
    targetRole: string;
    experienceLevel: string;
    country: string;
    workMode: "remote" | "hybrid" | "onsite" | "flexible";
    customRole?: string | null | undefined;
    customExperience?: string | null | undefined;
    preferredCity?: string | null | undefined;
    employmentType?: "internship" | "full_time" | "part_time" | "contract" | null | undefined;
}>;
export declare const connectPlatformSchema: z.ZodObject<{
    handleOrUrl: z.ZodOptional<z.ZodString>;
    authMode: z.ZodOptional<z.ZodEnum<["oauth", "public_handle", "profile_url", "manual_verified"]>>;
    includePrivateRepos: z.ZodOptional<z.ZodBoolean>;
    redirectTo: z.ZodOptional<z.ZodString>;
    manualStats: z.ZodOptional<z.ZodObject<{
        solvedCount: z.ZodOptional<z.ZodNumber>;
        easySolved: z.ZodOptional<z.ZodNumber>;
        mediumSolved: z.ZodOptional<z.ZodNumber>;
        hardSolved: z.ZodOptional<z.ZodNumber>;
        rating: z.ZodOptional<z.ZodNumber>;
        contestParticipation: z.ZodOptional<z.ZodNumber>;
        ranking: z.ZodOptional<z.ZodNumber>;
        rankOrTier: z.ZodOptional<z.ZodString>;
        recentActivity: z.ZodOptional<z.ZodArray<z.ZodObject<{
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
        sourceMethod: z.ZodOptional<z.ZodEnum<["public_profile_api", "user_export_json", "user_confirmed"]>>;
        badges: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
        certificates: z.ZodOptional<z.ZodArray<z.ZodObject<{
            title: z.ZodString;
            url: z.ZodOptional<z.ZodString>;
        }, "strip", z.ZodTypeAny, {
            title: string;
            url?: string | undefined;
        }, {
            title: string;
            url?: string | undefined;
        }>, "many">>;
        competitions: z.ZodOptional<z.ZodArray<z.ZodObject<{
            title: z.ZodString;
            achievement: z.ZodOptional<z.ZodString>;
            url: z.ZodOptional<z.ZodString>;
        }, "strip", z.ZodTypeAny, {
            title: string;
            url?: string | undefined;
            achievement?: string | undefined;
        }, {
            title: string;
            url?: string | undefined;
            achievement?: string | undefined;
        }>, "many">>;
    }, "strip", z.ZodTypeAny, {
        solvedCount?: number | undefined;
        easySolved?: number | undefined;
        mediumSolved?: number | undefined;
        hardSolved?: number | undefined;
        rating?: number | undefined;
        contestParticipation?: number | undefined;
        ranking?: number | undefined;
        rankOrTier?: string | undefined;
        recentActivity?: {
            title: string;
            difficulty?: "easy" | "medium" | "hard" | undefined;
            solvedAt?: string | undefined;
        }[] | undefined;
        sourceMethod?: "public_profile_api" | "user_export_json" | "user_confirmed" | undefined;
        badges?: string[] | undefined;
        certificates?: {
            title: string;
            url?: string | undefined;
        }[] | undefined;
        competitions?: {
            title: string;
            url?: string | undefined;
            achievement?: string | undefined;
        }[] | undefined;
    }, {
        solvedCount?: number | undefined;
        easySolved?: number | undefined;
        mediumSolved?: number | undefined;
        hardSolved?: number | undefined;
        rating?: number | undefined;
        contestParticipation?: number | undefined;
        ranking?: number | undefined;
        rankOrTier?: string | undefined;
        recentActivity?: {
            title: string;
            difficulty?: "easy" | "medium" | "hard" | undefined;
            solvedAt?: string | undefined;
        }[] | undefined;
        sourceMethod?: "public_profile_api" | "user_export_json" | "user_confirmed" | undefined;
        badges?: string[] | undefined;
        certificates?: {
            title: string;
            url?: string | undefined;
        }[] | undefined;
        competitions?: {
            title: string;
            url?: string | undefined;
            achievement?: string | undefined;
        }[] | undefined;
    }>>;
}, "strip", z.ZodTypeAny, {
    handleOrUrl?: string | undefined;
    authMode?: "oauth" | "public_handle" | "profile_url" | "manual_verified" | undefined;
    includePrivateRepos?: boolean | undefined;
    redirectTo?: string | undefined;
    manualStats?: {
        solvedCount?: number | undefined;
        easySolved?: number | undefined;
        mediumSolved?: number | undefined;
        hardSolved?: number | undefined;
        rating?: number | undefined;
        contestParticipation?: number | undefined;
        ranking?: number | undefined;
        rankOrTier?: string | undefined;
        recentActivity?: {
            title: string;
            difficulty?: "easy" | "medium" | "hard" | undefined;
            solvedAt?: string | undefined;
        }[] | undefined;
        sourceMethod?: "public_profile_api" | "user_export_json" | "user_confirmed" | undefined;
        badges?: string[] | undefined;
        certificates?: {
            title: string;
            url?: string | undefined;
        }[] | undefined;
        competitions?: {
            title: string;
            url?: string | undefined;
            achievement?: string | undefined;
        }[] | undefined;
    } | undefined;
}, {
    handleOrUrl?: string | undefined;
    authMode?: "oauth" | "public_handle" | "profile_url" | "manual_verified" | undefined;
    includePrivateRepos?: boolean | undefined;
    redirectTo?: string | undefined;
    manualStats?: {
        solvedCount?: number | undefined;
        easySolved?: number | undefined;
        mediumSolved?: number | undefined;
        hardSolved?: number | undefined;
        rating?: number | undefined;
        contestParticipation?: number | undefined;
        ranking?: number | undefined;
        rankOrTier?: string | undefined;
        recentActivity?: {
            title: string;
            difficulty?: "easy" | "medium" | "hard" | undefined;
            solvedAt?: string | undefined;
        }[] | undefined;
        sourceMethod?: "public_profile_api" | "user_export_json" | "user_confirmed" | undefined;
        badges?: string[] | undefined;
        certificates?: {
            title: string;
            url?: string | undefined;
        }[] | undefined;
        competitions?: {
            title: string;
            url?: string | undefined;
            achievement?: string | undefined;
        }[] | undefined;
    } | undefined;
}>;
export declare const projectInputSchema: z.ZodObject<{
    title: z.ZodString;
    description: z.ZodString;
    techStack: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    repoUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    liveUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    stars: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    title: string;
    description: string;
    techStack: string[];
    stars: number;
    repoUrl?: string | null | undefined;
    liveUrl?: string | null | undefined;
}, {
    title: string;
    description: string;
    techStack?: string[] | undefined;
    repoUrl?: string | null | undefined;
    liveUrl?: string | null | undefined;
    stars?: number | undefined;
}>;
export declare const experienceInputSchema: z.ZodObject<{
    title: z.ZodString;
    company: z.ZodString;
    location: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    startDate: z.ZodString;
    endDate: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    isCurrent: z.ZodDefault<z.ZodBoolean>;
    description: z.ZodDefault<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    title: string;
    description: string;
    company: string;
    startDate: string;
    isCurrent: boolean;
    location?: string | null | undefined;
    endDate?: string | null | undefined;
}, {
    title: string;
    company: string;
    startDate: string;
    description?: string | undefined;
    location?: string | null | undefined;
    endDate?: string | null | undefined;
    isCurrent?: boolean | undefined;
}>;
export declare const educationInputSchema: z.ZodObject<{
    institution: z.ZodString;
    degree: z.ZodString;
    fieldOfStudy: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    startYear: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    endYear: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    grade: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    institution: string;
    degree: string;
    fieldOfStudy?: string | null | undefined;
    startYear?: number | null | undefined;
    endYear?: number | null | undefined;
    grade?: string | null | undefined;
}, {
    institution: string;
    degree: string;
    fieldOfStudy?: string | null | undefined;
    startYear?: number | null | undefined;
    endYear?: number | null | undefined;
    grade?: string | null | undefined;
}>;
export declare const achievementInputSchema: z.ZodObject<{
    title: z.ZodString;
    issuerOrEvent: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    type: z.ZodDefault<z.ZodEnum<["certification", "achievement", "competition"]>>;
    awardedAt: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    credentialUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    type: "achievement" | "certification" | "competition";
    title: string;
    issuerOrEvent?: string | null | undefined;
    awardedAt?: string | null | undefined;
    credentialUrl?: string | null | undefined;
}, {
    title: string;
    type?: "achievement" | "certification" | "competition" | undefined;
    issuerOrEvent?: string | null | undefined;
    awardedAt?: string | null | undefined;
    credentialUrl?: string | null | undefined;
}>;
export declare const skillInputSchema: z.ZodObject<{
    name: z.ZodString;
    level: z.ZodDefault<z.ZodEnum<["strong", "developing", "needs_evidence"]>>;
}, "strip", z.ZodTypeAny, {
    name: string;
    level: "strong" | "developing" | "needs_evidence";
}, {
    name: string;
    level?: "strong" | "developing" | "needs_evidence" | undefined;
}>;
export declare const resumeSectionOrderSchema: z.ZodArray<z.ZodEnum<["summary", "experience", "projects", "skills", "education", "achievements", "certifications"]>, "many">;
export declare const resumeContentSchema: z.ZodObject<{
    header: z.ZodObject<{
        fullName: z.ZodString;
        headline: z.ZodString;
        email: z.ZodOptional<z.ZodString>;
        location: z.ZodOptional<z.ZodString>;
        links: z.ZodDefault<z.ZodArray<z.ZodObject<{
            label: z.ZodString;
            url: z.ZodString;
        }, "strip", z.ZodTypeAny, {
            url: string;
            label: string;
        }, {
            url: string;
            label: string;
        }>, "many">>;
    }, "strip", z.ZodTypeAny, {
        fullName: string;
        headline: string;
        links: {
            url: string;
            label: string;
        }[];
        location?: string | undefined;
        email?: string | undefined;
    }, {
        fullName: string;
        headline: string;
        location?: string | undefined;
        email?: string | undefined;
        links?: {
            url: string;
            label: string;
        }[] | undefined;
    }>;
    summary: z.ZodString;
    experiences: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        company: z.ZodString;
        location: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        startDate: z.ZodString;
        endDate: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        isCurrent: z.ZodBoolean;
        bullets: z.ZodArray<z.ZodString, "many">;
        provenance: z.ZodEnum<["provider", "user", "ai_inferred", "document_import"]>;
    }, "strip", z.ZodTypeAny, {
        title: string;
        company: string;
        startDate: string;
        isCurrent: boolean;
        id: string;
        bullets: string[];
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
        location?: string | null | undefined;
        endDate?: string | null | undefined;
    }, {
        title: string;
        company: string;
        startDate: string;
        isCurrent: boolean;
        id: string;
        bullets: string[];
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
        location?: string | null | undefined;
        endDate?: string | null | undefined;
    }>, "many">;
    projects: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        techStack: z.ZodArray<z.ZodString, "many">;
        bullets: z.ZodArray<z.ZodString, "many">;
        repoUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        liveUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        provenance: z.ZodEnum<["provider", "user", "ai_inferred", "document_import"]>;
    }, "strip", z.ZodTypeAny, {
        title: string;
        techStack: string[];
        id: string;
        bullets: string[];
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
        repoUrl?: string | null | undefined;
        liveUrl?: string | null | undefined;
    }, {
        title: string;
        techStack: string[];
        id: string;
        bullets: string[];
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
        repoUrl?: string | null | undefined;
        liveUrl?: string | null | undefined;
    }>, "many">;
    skills: z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        level: z.ZodEnum<["strong", "developing", "needs_evidence"]>;
        provenance: z.ZodEnum<["provider", "user", "ai_inferred", "document_import"]>;
    }, "strip", z.ZodTypeAny, {
        name: string;
        level: "strong" | "developing" | "needs_evidence";
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
    }, {
        name: string;
        level: "strong" | "developing" | "needs_evidence";
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
    }>, "many">;
    education: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        institution: z.ZodString;
        degree: z.ZodString;
        fieldOfStudy: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        startYear: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        endYear: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        grade: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, "strip", z.ZodTypeAny, {
        institution: string;
        degree: string;
        id: string;
        fieldOfStudy?: string | null | undefined;
        startYear?: number | null | undefined;
        endYear?: number | null | undefined;
        grade?: string | null | undefined;
    }, {
        institution: string;
        degree: string;
        id: string;
        fieldOfStudy?: string | null | undefined;
        startYear?: number | null | undefined;
        endYear?: number | null | undefined;
        grade?: string | null | undefined;
    }>, "many">;
    achievements: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        issuerOrEvent: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        type: z.ZodEnum<["certification", "achievement", "competition"]>;
        awardedAt: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        credentialUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, "strip", z.ZodTypeAny, {
        type: "achievement" | "certification" | "competition";
        title: string;
        id: string;
        issuerOrEvent?: string | null | undefined;
        awardedAt?: string | null | undefined;
        credentialUrl?: string | null | undefined;
    }, {
        type: "achievement" | "certification" | "competition";
        title: string;
        id: string;
        issuerOrEvent?: string | null | undefined;
        awardedAt?: string | null | undefined;
        credentialUrl?: string | null | undefined;
    }>, "many">;
}, "strip", z.ZodTypeAny, {
    summary: string;
    projects: {
        title: string;
        techStack: string[];
        id: string;
        bullets: string[];
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
        repoUrl?: string | null | undefined;
        liveUrl?: string | null | undefined;
    }[];
    skills: {
        name: string;
        level: "strong" | "developing" | "needs_evidence";
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
    }[];
    education: {
        institution: string;
        degree: string;
        id: string;
        fieldOfStudy?: string | null | undefined;
        startYear?: number | null | undefined;
        endYear?: number | null | undefined;
        grade?: string | null | undefined;
    }[];
    achievements: {
        type: "achievement" | "certification" | "competition";
        title: string;
        id: string;
        issuerOrEvent?: string | null | undefined;
        awardedAt?: string | null | undefined;
        credentialUrl?: string | null | undefined;
    }[];
    header: {
        fullName: string;
        headline: string;
        links: {
            url: string;
            label: string;
        }[];
        location?: string | undefined;
        email?: string | undefined;
    };
    experiences: {
        title: string;
        company: string;
        startDate: string;
        isCurrent: boolean;
        id: string;
        bullets: string[];
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
        location?: string | null | undefined;
        endDate?: string | null | undefined;
    }[];
}, {
    summary: string;
    projects: {
        title: string;
        techStack: string[];
        id: string;
        bullets: string[];
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
        repoUrl?: string | null | undefined;
        liveUrl?: string | null | undefined;
    }[];
    skills: {
        name: string;
        level: "strong" | "developing" | "needs_evidence";
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
    }[];
    education: {
        institution: string;
        degree: string;
        id: string;
        fieldOfStudy?: string | null | undefined;
        startYear?: number | null | undefined;
        endYear?: number | null | undefined;
        grade?: string | null | undefined;
    }[];
    achievements: {
        type: "achievement" | "certification" | "competition";
        title: string;
        id: string;
        issuerOrEvent?: string | null | undefined;
        awardedAt?: string | null | undefined;
        credentialUrl?: string | null | undefined;
    }[];
    header: {
        fullName: string;
        headline: string;
        location?: string | undefined;
        email?: string | undefined;
        links?: {
            url: string;
            label: string;
        }[] | undefined;
    };
    experiences: {
        title: string;
        company: string;
        startDate: string;
        isCurrent: boolean;
        id: string;
        bullets: string[];
        provenance: "provider" | "user" | "ai_inferred" | "document_import";
        location?: string | null | undefined;
        endDate?: string | null | undefined;
    }[];
}>;
export type ResumeContent = z.infer<typeof resumeContentSchema>;
export declare const createResumeVersionSchema: z.ZodObject<{
    targetRole: z.ZodOptional<z.ZodString>;
    changeSummary: z.ZodString;
    content: z.ZodObject<{
        header: z.ZodObject<{
            fullName: z.ZodString;
            headline: z.ZodString;
            email: z.ZodOptional<z.ZodString>;
            location: z.ZodOptional<z.ZodString>;
            links: z.ZodDefault<z.ZodArray<z.ZodObject<{
                label: z.ZodString;
                url: z.ZodString;
            }, "strip", z.ZodTypeAny, {
                url: string;
                label: string;
            }, {
                url: string;
                label: string;
            }>, "many">>;
        }, "strip", z.ZodTypeAny, {
            fullName: string;
            headline: string;
            links: {
                url: string;
                label: string;
            }[];
            location?: string | undefined;
            email?: string | undefined;
        }, {
            fullName: string;
            headline: string;
            location?: string | undefined;
            email?: string | undefined;
            links?: {
                url: string;
                label: string;
            }[] | undefined;
        }>;
        summary: z.ZodString;
        experiences: z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            title: z.ZodString;
            company: z.ZodString;
            location: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            startDate: z.ZodString;
            endDate: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            isCurrent: z.ZodBoolean;
            bullets: z.ZodArray<z.ZodString, "many">;
            provenance: z.ZodEnum<["provider", "user", "ai_inferred", "document_import"]>;
        }, "strip", z.ZodTypeAny, {
            title: string;
            company: string;
            startDate: string;
            isCurrent: boolean;
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            location?: string | null | undefined;
            endDate?: string | null | undefined;
        }, {
            title: string;
            company: string;
            startDate: string;
            isCurrent: boolean;
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            location?: string | null | undefined;
            endDate?: string | null | undefined;
        }>, "many">;
        projects: z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            title: z.ZodString;
            techStack: z.ZodArray<z.ZodString, "many">;
            bullets: z.ZodArray<z.ZodString, "many">;
            repoUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            liveUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            provenance: z.ZodEnum<["provider", "user", "ai_inferred", "document_import"]>;
        }, "strip", z.ZodTypeAny, {
            title: string;
            techStack: string[];
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        }, {
            title: string;
            techStack: string[];
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        }>, "many">;
        skills: z.ZodArray<z.ZodObject<{
            name: z.ZodString;
            level: z.ZodEnum<["strong", "developing", "needs_evidence"]>;
            provenance: z.ZodEnum<["provider", "user", "ai_inferred", "document_import"]>;
        }, "strip", z.ZodTypeAny, {
            name: string;
            level: "strong" | "developing" | "needs_evidence";
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
        }, {
            name: string;
            level: "strong" | "developing" | "needs_evidence";
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
        }>, "many">;
        education: z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            institution: z.ZodString;
            degree: z.ZodString;
            fieldOfStudy: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            startYear: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            endYear: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            grade: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            institution: string;
            degree: string;
            id: string;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        }, {
            institution: string;
            degree: string;
            id: string;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        }>, "many">;
        achievements: z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            title: z.ZodString;
            issuerOrEvent: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            type: z.ZodEnum<["certification", "achievement", "competition"]>;
            awardedAt: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            credentialUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            type: "achievement" | "certification" | "competition";
            title: string;
            id: string;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        }, {
            type: "achievement" | "certification" | "competition";
            title: string;
            id: string;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        }>, "many">;
    }, "strip", z.ZodTypeAny, {
        summary: string;
        projects: {
            title: string;
            techStack: string[];
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        }[];
        skills: {
            name: string;
            level: "strong" | "developing" | "needs_evidence";
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
        }[];
        education: {
            institution: string;
            degree: string;
            id: string;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        }[];
        achievements: {
            type: "achievement" | "certification" | "competition";
            title: string;
            id: string;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        }[];
        header: {
            fullName: string;
            headline: string;
            links: {
                url: string;
                label: string;
            }[];
            location?: string | undefined;
            email?: string | undefined;
        };
        experiences: {
            title: string;
            company: string;
            startDate: string;
            isCurrent: boolean;
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            location?: string | null | undefined;
            endDate?: string | null | undefined;
        }[];
    }, {
        summary: string;
        projects: {
            title: string;
            techStack: string[];
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        }[];
        skills: {
            name: string;
            level: "strong" | "developing" | "needs_evidence";
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
        }[];
        education: {
            institution: string;
            degree: string;
            id: string;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        }[];
        achievements: {
            type: "achievement" | "certification" | "competition";
            title: string;
            id: string;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        }[];
        header: {
            fullName: string;
            headline: string;
            location?: string | undefined;
            email?: string | undefined;
            links?: {
                url: string;
                label: string;
            }[] | undefined;
        };
        experiences: {
            title: string;
            company: string;
            startDate: string;
            isCurrent: boolean;
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            location?: string | null | undefined;
            endDate?: string | null | undefined;
        }[];
    }>;
    sectionOrder: z.ZodOptional<z.ZodArray<z.ZodEnum<["summary", "experience", "projects", "skills", "education", "achievements", "certifications"]>, "many">>;
    approvalState: z.ZodDefault<z.ZodEnum<["draft", "approved"]>>;
}, "strip", z.ZodTypeAny, {
    changeSummary: string;
    content: {
        summary: string;
        projects: {
            title: string;
            techStack: string[];
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        }[];
        skills: {
            name: string;
            level: "strong" | "developing" | "needs_evidence";
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
        }[];
        education: {
            institution: string;
            degree: string;
            id: string;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        }[];
        achievements: {
            type: "achievement" | "certification" | "competition";
            title: string;
            id: string;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        }[];
        header: {
            fullName: string;
            headline: string;
            links: {
                url: string;
                label: string;
            }[];
            location?: string | undefined;
            email?: string | undefined;
        };
        experiences: {
            title: string;
            company: string;
            startDate: string;
            isCurrent: boolean;
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            location?: string | null | undefined;
            endDate?: string | null | undefined;
        }[];
    };
    approvalState: "draft" | "approved";
    targetRole?: string | undefined;
    sectionOrder?: ("summary" | "experience" | "projects" | "skills" | "education" | "achievements" | "certifications")[] | undefined;
}, {
    changeSummary: string;
    content: {
        summary: string;
        projects: {
            title: string;
            techStack: string[];
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        }[];
        skills: {
            name: string;
            level: "strong" | "developing" | "needs_evidence";
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
        }[];
        education: {
            institution: string;
            degree: string;
            id: string;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        }[];
        achievements: {
            type: "achievement" | "certification" | "competition";
            title: string;
            id: string;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        }[];
        header: {
            fullName: string;
            headline: string;
            location?: string | undefined;
            email?: string | undefined;
            links?: {
                url: string;
                label: string;
            }[] | undefined;
        };
        experiences: {
            title: string;
            company: string;
            startDate: string;
            isCurrent: boolean;
            id: string;
            bullets: string[];
            provenance: "provider" | "user" | "ai_inferred" | "document_import";
            location?: string | null | undefined;
            endDate?: string | null | undefined;
        }[];
    };
    targetRole?: string | undefined;
    sectionOrder?: ("summary" | "experience" | "projects" | "skills" | "education" | "achievements" | "certifications")[] | undefined;
    approvalState?: "draft" | "approved" | undefined;
}>;
export declare const resolveSuggestionSchema: z.ZodObject<{
    action: z.ZodEnum<["accept", "edit", "reject"]>;
    editedText: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    action: "accept" | "edit" | "reject";
    editedText?: string | undefined;
}, {
    action: "accept" | "edit" | "reject";
    editedText?: string | undefined;
}>;
export declare const atsAnalyzeSchema: z.ZodObject<{
    resumeVersionId: z.ZodOptional<z.ZodString>;
    resumeText: z.ZodOptional<z.ZodString>;
    jobTitle: z.ZodOptional<z.ZodString>;
    jobDescription: z.ZodString;
}, "strip", z.ZodTypeAny, {
    jobDescription: string;
    resumeVersionId?: string | undefined;
    resumeText?: string | undefined;
    jobTitle?: string | undefined;
}, {
    jobDescription: string;
    resumeVersionId?: string | undefined;
    resumeText?: string | undefined;
    jobTitle?: string | undefined;
}>;
export declare const roadmapGenerateSchema: z.ZodObject<{
    planType: z.ZodDefault<z.ZodEnum<["7_day", "30_day", "project", "interview"]>>;
    targetRole: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    planType: "7_day" | "30_day" | "project" | "interview";
    targetRole?: string | undefined;
}, {
    targetRole?: string | undefined;
    planType?: "7_day" | "30_day" | "project" | "interview" | undefined;
}>;
export declare const submitJobSchema: z.ZodObject<{
    title: z.ZodString;
    company: z.ZodString;
    location: z.ZodString;
    workMode: z.ZodDefault<z.ZodEnum<["remote", "hybrid", "onsite", "flexible"]>>;
    employmentType: z.ZodDefault<z.ZodEnum<["internship", "full_time", "part_time", "contract"]>>;
    description: z.ZodString;
    requiredSkills: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    applyUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    workMode: "remote" | "hybrid" | "onsite" | "flexible";
    employmentType: "internship" | "full_time" | "part_time" | "contract";
    title: string;
    description: string;
    company: string;
    location: string;
    requiredSkills: string[];
    applyUrl?: string | null | undefined;
}, {
    title: string;
    description: string;
    company: string;
    location: string;
    workMode?: "remote" | "hybrid" | "onsite" | "flexible" | undefined;
    employmentType?: "internship" | "full_time" | "part_time" | "contract" | undefined;
    requiredSkills?: string[] | undefined;
    applyUrl?: string | null | undefined;
}>;
export declare const sendAgentMessageSchema: z.ZodObject<{
    content: z.ZodString;
}, "strip", z.ZodTypeAny, {
    content: string;
}, {
    content: string;
}>;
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
        keywordAlignment: {
            score: number;
            label: string;
            reason: string;
        };
        requiredSkills: {
            score: number;
            label: string;
            reason: string;
        };
        experienceRelevance: {
            score: number;
            label: string;
            reason: string;
        };
        formattingAndStructure: {
            score: number;
            label: string;
            reason: string;
        };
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
//# sourceMappingURL=schemas.d.ts.map