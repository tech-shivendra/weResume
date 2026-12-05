import { z } from "zod";
export declare const PROFILE_IMPORT_SOURCES: readonly ["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"];
export type ProfileImportSource = (typeof PROFILE_IMPORT_SOURCES)[number];
export declare const PROFILE_IMPORT_JOB_STATUSES: readonly ["pending", "importing", "review_required", "completed", "failed"];
export type ProfileImportJobStatus = (typeof PROFILE_IMPORT_JOB_STATUSES)[number];
export declare const PROFILE_IMPORT_RECORD_STATUSES: readonly ["pending_review", "accepted", "edited", "rejected"];
export type ProfileImportRecordStatus = (typeof PROFILE_IMPORT_RECORD_STATUSES)[number];
export declare const PROFILE_IMPORT_CATEGORIES: readonly ["personal_info", "professional_summary", "technical_skill", "soft_skill", "education", "experience", "project", "achievement", "certification", "language"];
export type ProfileImportCategory = (typeof PROFILE_IMPORT_CATEGORIES)[number];
export declare const extractedPersonalInfoValueSchema: z.ZodObject<{
    fullName: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    headline: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    email: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    location: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    linkedinUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    websiteUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    fullName?: string | null | undefined;
    headline?: string | null | undefined;
    location?: string | null | undefined;
    email?: string | null | undefined;
    linkedinUrl?: string | null | undefined;
    websiteUrl?: string | null | undefined;
}, {
    fullName?: string | null | undefined;
    headline?: string | null | undefined;
    location?: string | null | undefined;
    email?: string | null | undefined;
    linkedinUrl?: string | null | undefined;
    websiteUrl?: string | null | undefined;
}>;
export declare const extractedSkillValueSchema: z.ZodObject<{
    name: z.ZodString;
    kind: z.ZodDefault<z.ZodEnum<["technical", "soft"]>>;
    category: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    name: string;
    kind: "technical" | "soft";
    category?: string | undefined;
}, {
    name: string;
    category?: string | undefined;
    kind?: "technical" | "soft" | undefined;
}>;
export declare const extractedEducationValueSchema: z.ZodObject<{
    institution: z.ZodString;
    degree: z.ZodDefault<z.ZodString>;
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
    degree?: string | undefined;
    fieldOfStudy?: string | null | undefined;
    startYear?: number | null | undefined;
    endYear?: number | null | undefined;
    grade?: string | null | undefined;
}>;
export declare const extractedExperienceValueSchema: z.ZodObject<{
    title: z.ZodString;
    company: z.ZodString;
    location: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    startDate: z.ZodDefault<z.ZodString>;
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
    description?: string | undefined;
    location?: string | null | undefined;
    startDate?: string | undefined;
    endDate?: string | null | undefined;
    isCurrent?: boolean | undefined;
}>;
export declare const extractedProjectValueSchema: z.ZodObject<{
    title: z.ZodString;
    description: z.ZodDefault<z.ZodString>;
    techStack: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    liveUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    repoUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    title: string;
    description: string;
    techStack: string[];
    repoUrl?: string | null | undefined;
    liveUrl?: string | null | undefined;
}, {
    title: string;
    description?: string | undefined;
    techStack?: string[] | undefined;
    repoUrl?: string | null | undefined;
    liveUrl?: string | null | undefined;
}>;
export declare const extractedAchievementValueSchema: z.ZodObject<{
    title: z.ZodString;
    issuerOrEvent: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    awardedAt: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    description: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    credentialUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    title: string;
    description?: string | null | undefined;
    issuerOrEvent?: string | null | undefined;
    awardedAt?: string | null | undefined;
    credentialUrl?: string | null | undefined;
}, {
    title: string;
    description?: string | null | undefined;
    issuerOrEvent?: string | null | undefined;
    awardedAt?: string | null | undefined;
    credentialUrl?: string | null | undefined;
}>;
export declare const extractedCertificationValueSchema: z.ZodObject<{
    title: z.ZodString;
    issuer: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    issuedAt: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    credentialUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    title: string;
    credentialUrl?: string | null | undefined;
    issuer?: string | null | undefined;
    issuedAt?: string | null | undefined;
}, {
    title: string;
    credentialUrl?: string | null | undefined;
    issuer?: string | null | undefined;
    issuedAt?: string | null | undefined;
}>;
export declare const extractedLanguageValueSchema: z.ZodObject<{
    name: z.ZodString;
    proficiency: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    name: string;
    proficiency?: string | null | undefined;
}, {
    name: string;
    proficiency?: string | null | undefined;
}>;
export declare function createExtractionEnvelopeSchema<T extends z.ZodTypeAny>(valueSchema: T): z.ZodObject<{
    originalValue: z.ZodString;
    normalizedValue: T;
    source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
    confidenceScore: z.ZodDefault<z.ZodNumber>;
    reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
    isDuplicate: z.ZodDefault<z.ZodBoolean>;
    duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
}, "strip", z.ZodTypeAny, z.objectUtil.addQuestionMarks<z.baseObjectOutputType<{
    originalValue: z.ZodString;
    normalizedValue: T;
    source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
    confidenceScore: z.ZodDefault<z.ZodNumber>;
    reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
    isDuplicate: z.ZodDefault<z.ZodBoolean>;
    duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
}>, any> extends infer T_1 ? { [k in keyof T_1]: T_1[k]; } : never, z.baseObjectInputType<{
    originalValue: z.ZodString;
    normalizedValue: T;
    source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
    confidenceScore: z.ZodDefault<z.ZodNumber>;
    reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
    isDuplicate: z.ZodDefault<z.ZodBoolean>;
    duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
}> extends infer T_2 ? { [k_1 in keyof T_2]: T_2[k_1]; } : never>;
export declare const structuredProfileExtractionSchema: z.ZodObject<{
    personalInfo: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        originalValue: z.ZodString;
        normalizedValue: z.ZodObject<{
            fullName: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            headline: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            email: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            location: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            linkedinUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            websiteUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        }, {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        }>;
        source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
        confidenceScore: z.ZodDefault<z.ZodNumber>;
        reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
        isDuplicate: z.ZodDefault<z.ZodBoolean>;
        duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        originalValue: string;
        normalizedValue: {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }, {
        originalValue: string;
        normalizedValue: {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }>>>;
    professionalSummary: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        originalValue: z.ZodString;
        normalizedValue: z.ZodString;
        source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
        confidenceScore: z.ZodDefault<z.ZodNumber>;
        reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
        isDuplicate: z.ZodDefault<z.ZodBoolean>;
        duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        originalValue: string;
        normalizedValue: string;
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }, {
        originalValue: string;
        normalizedValue: string;
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }>>>;
    skills: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodString;
        normalizedValue: z.ZodObject<{
            name: z.ZodString;
            kind: z.ZodDefault<z.ZodEnum<["technical", "soft"]>>;
            category: z.ZodOptional<z.ZodString>;
        }, "strip", z.ZodTypeAny, {
            name: string;
            kind: "technical" | "soft";
            category?: string | undefined;
        }, {
            name: string;
            category?: string | undefined;
            kind?: "technical" | "soft" | undefined;
        }>;
        source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
        confidenceScore: z.ZodDefault<z.ZodNumber>;
        reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
        isDuplicate: z.ZodDefault<z.ZodBoolean>;
        duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        originalValue: string;
        normalizedValue: {
            name: string;
            kind: "technical" | "soft";
            category?: string | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }, {
        originalValue: string;
        normalizedValue: {
            name: string;
            category?: string | undefined;
            kind?: "technical" | "soft" | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }>, "many">>;
    education: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodString;
        normalizedValue: z.ZodObject<{
            institution: z.ZodString;
            degree: z.ZodDefault<z.ZodString>;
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
            degree?: string | undefined;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        }>;
        source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
        confidenceScore: z.ZodDefault<z.ZodNumber>;
        reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
        isDuplicate: z.ZodDefault<z.ZodBoolean>;
        duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        originalValue: string;
        normalizedValue: {
            institution: string;
            degree: string;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }, {
        originalValue: string;
        normalizedValue: {
            institution: string;
            degree?: string | undefined;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }>, "many">>;
    experience: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodString;
        normalizedValue: z.ZodObject<{
            title: z.ZodString;
            company: z.ZodString;
            location: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            startDate: z.ZodDefault<z.ZodString>;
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
            description?: string | undefined;
            location?: string | null | undefined;
            startDate?: string | undefined;
            endDate?: string | null | undefined;
            isCurrent?: boolean | undefined;
        }>;
        source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
        confidenceScore: z.ZodDefault<z.ZodNumber>;
        reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
        isDuplicate: z.ZodDefault<z.ZodBoolean>;
        duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        originalValue: string;
        normalizedValue: {
            title: string;
            description: string;
            company: string;
            startDate: string;
            isCurrent: boolean;
            location?: string | null | undefined;
            endDate?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }, {
        originalValue: string;
        normalizedValue: {
            title: string;
            company: string;
            description?: string | undefined;
            location?: string | null | undefined;
            startDate?: string | undefined;
            endDate?: string | null | undefined;
            isCurrent?: boolean | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }>, "many">>;
    projects: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodString;
        normalizedValue: z.ZodObject<{
            title: z.ZodString;
            description: z.ZodDefault<z.ZodString>;
            techStack: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
            liveUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            repoUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            title: string;
            description: string;
            techStack: string[];
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        }, {
            title: string;
            description?: string | undefined;
            techStack?: string[] | undefined;
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        }>;
        source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
        confidenceScore: z.ZodDefault<z.ZodNumber>;
        reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
        isDuplicate: z.ZodDefault<z.ZodBoolean>;
        duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        originalValue: string;
        normalizedValue: {
            title: string;
            description: string;
            techStack: string[];
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }, {
        originalValue: string;
        normalizedValue: {
            title: string;
            description?: string | undefined;
            techStack?: string[] | undefined;
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }>, "many">>;
    achievements: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodString;
        normalizedValue: z.ZodObject<{
            title: z.ZodString;
            issuerOrEvent: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            awardedAt: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            description: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            credentialUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        }, {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        }>;
        source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
        confidenceScore: z.ZodDefault<z.ZodNumber>;
        reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
        isDuplicate: z.ZodDefault<z.ZodBoolean>;
        duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        originalValue: string;
        normalizedValue: {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }, {
        originalValue: string;
        normalizedValue: {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }>, "many">>;
    certifications: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodString;
        normalizedValue: z.ZodObject<{
            title: z.ZodString;
            issuer: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            issuedAt: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            credentialUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        }, {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        }>;
        source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
        confidenceScore: z.ZodDefault<z.ZodNumber>;
        reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
        isDuplicate: z.ZodDefault<z.ZodBoolean>;
        duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        originalValue: string;
        normalizedValue: {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }, {
        originalValue: string;
        normalizedValue: {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }>, "many">>;
    languages: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodString;
        normalizedValue: z.ZodObject<{
            name: z.ZodString;
            proficiency: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            name: string;
            proficiency?: string | null | undefined;
        }, {
            name: string;
            proficiency?: string | null | undefined;
        }>;
        source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "linkedin_text", "resume_pdf", "external_text"]>>;
        confidenceScore: z.ZodDefault<z.ZodNumber>;
        reviewStatus: z.ZodDefault<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
        isDuplicate: z.ZodDefault<z.ZodBoolean>;
        duplicateOf: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        duplicateReason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        originalValue: string;
        normalizedValue: {
            name: string;
            proficiency?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }, {
        originalValue: string;
        normalizedValue: {
            name: string;
            proficiency?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }>, "many">>;
    missingCategories: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    warnings: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
}, "strip", z.ZodTypeAny, {
    experience: {
        originalValue: string;
        normalizedValue: {
            title: string;
            description: string;
            company: string;
            startDate: string;
            isCurrent: boolean;
            location?: string | null | undefined;
            endDate?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }[];
    projects: {
        originalValue: string;
        normalizedValue: {
            title: string;
            description: string;
            techStack: string[];
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }[];
    skills: {
        originalValue: string;
        normalizedValue: {
            name: string;
            kind: "technical" | "soft";
            category?: string | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }[];
    education: {
        originalValue: string;
        normalizedValue: {
            institution: string;
            degree: string;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }[];
    achievements: {
        originalValue: string;
        normalizedValue: {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }[];
    certifications: {
        originalValue: string;
        normalizedValue: {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }[];
    warnings: string[];
    languages: {
        originalValue: string;
        normalizedValue: {
            name: string;
            proficiency?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    }[];
    missingCategories: string[];
    personalInfo?: {
        originalValue: string;
        normalizedValue: {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        };
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    } | null | undefined;
    professionalSummary?: {
        originalValue: string;
        normalizedValue: string;
        source: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text";
        confidenceScore: number;
        reviewStatus: "pending_review" | "accepted" | "edited" | "rejected";
        isDuplicate: boolean;
        warnings: string[];
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
    } | null | undefined;
}, {
    experience?: {
        originalValue: string;
        normalizedValue: {
            title: string;
            company: string;
            description?: string | undefined;
            location?: string | null | undefined;
            startDate?: string | undefined;
            endDate?: string | null | undefined;
            isCurrent?: boolean | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }[] | undefined;
    projects?: {
        originalValue: string;
        normalizedValue: {
            title: string;
            description?: string | undefined;
            techStack?: string[] | undefined;
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }[] | undefined;
    skills?: {
        originalValue: string;
        normalizedValue: {
            name: string;
            category?: string | undefined;
            kind?: "technical" | "soft" | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }[] | undefined;
    education?: {
        originalValue: string;
        normalizedValue: {
            institution: string;
            degree?: string | undefined;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }[] | undefined;
    achievements?: {
        originalValue: string;
        normalizedValue: {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }[] | undefined;
    certifications?: {
        originalValue: string;
        normalizedValue: {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }[] | undefined;
    warnings?: string[] | undefined;
    personalInfo?: {
        originalValue: string;
        normalizedValue: {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    } | null | undefined;
    professionalSummary?: {
        originalValue: string;
        normalizedValue: string;
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    } | null | undefined;
    languages?: {
        originalValue: string;
        normalizedValue: {
            name: string;
            proficiency?: string | null | undefined;
        };
        source?: "linkedin_pdf" | "linkedin_text" | "resume_pdf" | "external_text" | undefined;
        confidenceScore?: number | undefined;
        reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
        isDuplicate?: boolean | undefined;
        duplicateOf?: string | null | undefined;
        duplicateReason?: string | null | undefined;
        warnings?: string[] | undefined;
    }[] | undefined;
    missingCategories?: string[] | undefined;
}>;
export type StructuredProfileExtraction = z.infer<typeof structuredProfileExtractionSchema>;
/**
 * Raw JSON schema accepted directly from AI provider before server-side enrichment.
 * Allows partial sections so missing fields never break an entire import.
 */
export declare const rawAiExtractionSchema: z.ZodObject<{
    personalInfo: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        originalValue: z.ZodOptional<z.ZodString>;
        normalizedValue: z.ZodOptional<z.ZodObject<{
            fullName: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            headline: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            email: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            location: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            linkedinUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            websiteUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        }, {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        }>>;
        confidenceScore: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        originalValue?: string | undefined;
        normalizedValue?: {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        } | undefined;
        confidenceScore?: number | undefined;
    }, {
        originalValue?: string | undefined;
        normalizedValue?: {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        } | undefined;
        confidenceScore?: number | undefined;
    }>>>;
    professionalSummary: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        originalValue: z.ZodOptional<z.ZodString>;
        normalizedValue: z.ZodOptional<z.ZodString>;
        confidenceScore: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        originalValue?: string | undefined;
        normalizedValue?: string | undefined;
        confidenceScore?: number | undefined;
    }, {
        originalValue?: string | undefined;
        normalizedValue?: string | undefined;
        confidenceScore?: number | undefined;
    }>>>;
    skills: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodOptional<z.ZodString>;
        normalizedValue: z.ZodObject<{
            name: z.ZodString;
            kind: z.ZodDefault<z.ZodEnum<["technical", "soft"]>>;
            category: z.ZodOptional<z.ZodString>;
        }, "strip", z.ZodTypeAny, {
            name: string;
            kind: "technical" | "soft";
            category?: string | undefined;
        }, {
            name: string;
            category?: string | undefined;
            kind?: "technical" | "soft" | undefined;
        }>;
        confidenceScore: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        normalizedValue: {
            name: string;
            kind: "technical" | "soft";
            category?: string | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }, {
        normalizedValue: {
            name: string;
            category?: string | undefined;
            kind?: "technical" | "soft" | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }>, "many">>;
    education: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodOptional<z.ZodString>;
        normalizedValue: z.ZodObject<{
            institution: z.ZodString;
            degree: z.ZodDefault<z.ZodString>;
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
            degree?: string | undefined;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        }>;
        confidenceScore: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        normalizedValue: {
            institution: string;
            degree: string;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }, {
        normalizedValue: {
            institution: string;
            degree?: string | undefined;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }>, "many">>;
    experience: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodOptional<z.ZodString>;
        normalizedValue: z.ZodObject<{
            title: z.ZodString;
            company: z.ZodString;
            location: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            startDate: z.ZodDefault<z.ZodString>;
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
            description?: string | undefined;
            location?: string | null | undefined;
            startDate?: string | undefined;
            endDate?: string | null | undefined;
            isCurrent?: boolean | undefined;
        }>;
        confidenceScore: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        normalizedValue: {
            title: string;
            description: string;
            company: string;
            startDate: string;
            isCurrent: boolean;
            location?: string | null | undefined;
            endDate?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }, {
        normalizedValue: {
            title: string;
            company: string;
            description?: string | undefined;
            location?: string | null | undefined;
            startDate?: string | undefined;
            endDate?: string | null | undefined;
            isCurrent?: boolean | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }>, "many">>;
    projects: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodOptional<z.ZodString>;
        normalizedValue: z.ZodObject<{
            title: z.ZodString;
            description: z.ZodDefault<z.ZodString>;
            techStack: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
            liveUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            repoUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            title: string;
            description: string;
            techStack: string[];
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        }, {
            title: string;
            description?: string | undefined;
            techStack?: string[] | undefined;
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        }>;
        confidenceScore: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        normalizedValue: {
            title: string;
            description: string;
            techStack: string[];
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }, {
        normalizedValue: {
            title: string;
            description?: string | undefined;
            techStack?: string[] | undefined;
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }>, "many">>;
    achievements: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodOptional<z.ZodString>;
        normalizedValue: z.ZodObject<{
            title: z.ZodString;
            issuerOrEvent: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            awardedAt: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            description: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            credentialUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        }, {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        }>;
        confidenceScore: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        normalizedValue: {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }, {
        normalizedValue: {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }>, "many">>;
    certifications: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodOptional<z.ZodString>;
        normalizedValue: z.ZodObject<{
            title: z.ZodString;
            issuer: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            issuedAt: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            credentialUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        }, {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        }>;
        confidenceScore: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        normalizedValue: {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }, {
        normalizedValue: {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }>, "many">>;
    languages: z.ZodDefault<z.ZodArray<z.ZodObject<{
        originalValue: z.ZodOptional<z.ZodString>;
        normalizedValue: z.ZodObject<{
            name: z.ZodString;
            proficiency: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            name: string;
            proficiency?: string | null | undefined;
        }, {
            name: string;
            proficiency?: string | null | undefined;
        }>;
        confidenceScore: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        normalizedValue: {
            name: string;
            proficiency?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }, {
        normalizedValue: {
            name: string;
            proficiency?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }>, "many">>;
}, "strip", z.ZodTypeAny, {
    experience: {
        normalizedValue: {
            title: string;
            description: string;
            company: string;
            startDate: string;
            isCurrent: boolean;
            location?: string | null | undefined;
            endDate?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[];
    projects: {
        normalizedValue: {
            title: string;
            description: string;
            techStack: string[];
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[];
    skills: {
        normalizedValue: {
            name: string;
            kind: "technical" | "soft";
            category?: string | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[];
    education: {
        normalizedValue: {
            institution: string;
            degree: string;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[];
    achievements: {
        normalizedValue: {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[];
    certifications: {
        normalizedValue: {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[];
    languages: {
        normalizedValue: {
            name: string;
            proficiency?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[];
    personalInfo?: {
        originalValue?: string | undefined;
        normalizedValue?: {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        } | undefined;
        confidenceScore?: number | undefined;
    } | null | undefined;
    professionalSummary?: {
        originalValue?: string | undefined;
        normalizedValue?: string | undefined;
        confidenceScore?: number | undefined;
    } | null | undefined;
}, {
    experience?: {
        normalizedValue: {
            title: string;
            company: string;
            description?: string | undefined;
            location?: string | null | undefined;
            startDate?: string | undefined;
            endDate?: string | null | undefined;
            isCurrent?: boolean | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[] | undefined;
    projects?: {
        normalizedValue: {
            title: string;
            description?: string | undefined;
            techStack?: string[] | undefined;
            repoUrl?: string | null | undefined;
            liveUrl?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[] | undefined;
    skills?: {
        normalizedValue: {
            name: string;
            category?: string | undefined;
            kind?: "technical" | "soft" | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[] | undefined;
    education?: {
        normalizedValue: {
            institution: string;
            degree?: string | undefined;
            fieldOfStudy?: string | null | undefined;
            startYear?: number | null | undefined;
            endYear?: number | null | undefined;
            grade?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[] | undefined;
    achievements?: {
        normalizedValue: {
            title: string;
            description?: string | null | undefined;
            issuerOrEvent?: string | null | undefined;
            awardedAt?: string | null | undefined;
            credentialUrl?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[] | undefined;
    certifications?: {
        normalizedValue: {
            title: string;
            credentialUrl?: string | null | undefined;
            issuer?: string | null | undefined;
            issuedAt?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[] | undefined;
    personalInfo?: {
        originalValue?: string | undefined;
        normalizedValue?: {
            fullName?: string | null | undefined;
            headline?: string | null | undefined;
            location?: string | null | undefined;
            email?: string | null | undefined;
            linkedinUrl?: string | null | undefined;
            websiteUrl?: string | null | undefined;
        } | undefined;
        confidenceScore?: number | undefined;
    } | null | undefined;
    professionalSummary?: {
        originalValue?: string | undefined;
        normalizedValue?: string | undefined;
        confidenceScore?: number | undefined;
    } | null | undefined;
    languages?: {
        normalizedValue: {
            name: string;
            proficiency?: string | null | undefined;
        };
        originalValue?: string | undefined;
        confidenceScore?: number | undefined;
    }[] | undefined;
}>;
export type RawAiExtraction = z.infer<typeof rawAiExtractionSchema>;
export declare const submitTextImportSchema: z.ZodObject<{
    source: z.ZodDefault<z.ZodEnum<["linkedin_text", "external_text"]>>;
    rawText: z.ZodString;
    consentAccepted: z.ZodLiteral<true>;
    autoStart: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    source: "linkedin_text" | "external_text";
    rawText: string;
    consentAccepted: true;
    autoStart: boolean;
}, {
    rawText: string;
    consentAccepted: true;
    source?: "linkedin_text" | "external_text" | undefined;
    autoStart?: boolean | undefined;
}>;
export declare const startImportUploadSchema: z.ZodObject<{
    source: z.ZodDefault<z.ZodEnum<["linkedin_pdf", "resume_pdf"]>>;
    consentAccepted: z.ZodUnion<[z.ZodLiteral<true>, z.ZodLiteral<"true">]>;
    autoStart: z.ZodOptional<z.ZodUnion<[z.ZodBoolean, z.ZodEnum<["true", "false"]>]>>;
}, "strip", z.ZodTypeAny, {
    source: "linkedin_pdf" | "resume_pdf";
    consentAccepted: true | "true";
    autoStart?: boolean | "true" | "false" | undefined;
}, {
    consentAccepted: true | "true";
    source?: "linkedin_pdf" | "resume_pdf" | undefined;
    autoStart?: boolean | "true" | "false" | undefined;
}>;
export declare const updateImportRecordSchema: z.ZodObject<{
    reviewStatus: z.ZodOptional<z.ZodEnum<["pending_review", "accepted", "edited", "rejected"]>>;
    normalizedValue: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
}, "strip", z.ZodTypeAny, {
    normalizedValue?: Record<string, unknown> | undefined;
    reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
}, {
    normalizedValue?: Record<string, unknown> | undefined;
    reviewStatus?: "pending_review" | "accepted" | "edited" | "rejected" | undefined;
}>;
export declare const approveImportJobSchema: z.ZodObject<{
    recordIds: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
    acceptAllVerified: z.ZodOptional<z.ZodBoolean>;
    minConfidence: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    minConfidence: number;
    recordIds?: string[] | undefined;
    acceptAllVerified?: boolean | undefined;
}, {
    recordIds?: string[] | undefined;
    acceptAllVerified?: boolean | undefined;
    minConfidence?: number | undefined;
}>;
//# sourceMappingURL=profileImport.d.ts.map