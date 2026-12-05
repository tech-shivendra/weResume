import { z } from "zod";

export const PROFILE_IMPORT_SOURCES = [
  "linkedin_pdf",
  "linkedin_text",
  "resume_pdf",
  "external_text",
] as const;

export type ProfileImportSource = (typeof PROFILE_IMPORT_SOURCES)[number];

export const PROFILE_IMPORT_JOB_STATUSES = [
  "pending",
  "importing",
  "review_required",
  "completed",
  "failed",
] as const;

export type ProfileImportJobStatus = (typeof PROFILE_IMPORT_JOB_STATUSES)[number];

export const PROFILE_IMPORT_RECORD_STATUSES = [
  "pending_review",
  "accepted",
  "edited",
  "rejected",
] as const;

export type ProfileImportRecordStatus = (typeof PROFILE_IMPORT_RECORD_STATUSES)[number];

export const PROFILE_IMPORT_CATEGORIES = [
  "personal_info",
  "professional_summary",
  "technical_skill",
  "soft_skill",
  "education",
  "experience",
  "project",
  "achievement",
  "certification",
  "language",
] as const;

export type ProfileImportCategory = (typeof PROFILE_IMPORT_CATEGORIES)[number];

export const extractedPersonalInfoValueSchema = z.object({
  fullName: z.string().trim().max(120).nullable().optional(),
  headline: z.string().trim().max(220).nullable().optional(),
  email: z.string().trim().max(160).nullable().optional(),
  location: z.string().trim().max(120).nullable().optional(),
  linkedinUrl: z.string().trim().max(300).nullable().optional(),
  websiteUrl: z.string().trim().max(300).nullable().optional(),
});

export const extractedSkillValueSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["technical", "soft"]).default("technical"),
  category: z.string().trim().max(60).optional(),
});

export const extractedEducationValueSchema = z.object({
  institution: z.string().trim().min(1).max(160),
  degree: z.string().trim().max(140).default(""),
  fieldOfStudy: z.string().trim().max(140).nullable().optional(),
  startYear: z.number().int().min(1950).max(2100).nullable().optional(),
  endYear: z.number().int().min(1950).max(2100).nullable().optional(),
  grade: z.string().trim().max(50).nullable().optional(),
});

export const extractedExperienceValueSchema = z.object({
  title: z.string().trim().min(1).max(140),
  company: z.string().trim().min(1).max(140),
  location: z.string().trim().max(120).nullable().optional(),
  startDate: z.string().trim().max(40).default(""),
  endDate: z.string().trim().max(40).nullable().optional(),
  isCurrent: z.boolean().default(false),
  description: z.string().trim().max(2500).default(""),
});

export const extractedProjectValueSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2500).default(""),
  techStack: z.array(z.string().trim().min(1).max(60)).max(25).default([]),
  liveUrl: z.string().trim().max(300).nullable().optional(),
  repoUrl: z.string().trim().max(300).nullable().optional(),
});

export const extractedAchievementValueSchema = z.object({
  title: z.string().trim().min(1).max(180),
  issuerOrEvent: z.string().trim().max(160).nullable().optional(),
  awardedAt: z.string().trim().max(40).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  credentialUrl: z.string().trim().max(300).nullable().optional(),
});

export const extractedCertificationValueSchema = z.object({
  title: z.string().trim().min(1).max(180),
  issuer: z.string().trim().max(160).nullable().optional(),
  issuedAt: z.string().trim().max(40).nullable().optional(),
  credentialUrl: z.string().trim().max(300).nullable().optional(),
});

export const extractedLanguageValueSchema = z.object({
  name: z.string().trim().min(1).max(80),
  proficiency: z.string().trim().max(80).nullable().optional(),
});

export function createExtractionEnvelopeSchema<T extends z.ZodTypeAny>(valueSchema: T) {
  return z.object({
    originalValue: z.string().trim().min(1).max(4000),
    normalizedValue: valueSchema,
    source: z.enum(PROFILE_IMPORT_SOURCES).default("linkedin_text"),
    confidenceScore: z.number().min(0).max(1).default(0.75),
    reviewStatus: z.enum(PROFILE_IMPORT_RECORD_STATUSES).default("pending_review"),
    isDuplicate: z.boolean().default(false),
    duplicateOf: z.string().nullable().optional(),
    duplicateReason: z.string().nullable().optional(),
    warnings: z.array(z.string()).default([]),
  });
}

export const structuredProfileExtractionSchema = z.object({
  personalInfo: createExtractionEnvelopeSchema(extractedPersonalInfoValueSchema).nullable().optional(),
  professionalSummary: createExtractionEnvelopeSchema(z.string().trim().min(1).max(3000))
    .nullable()
    .optional(),
  skills: z.array(createExtractionEnvelopeSchema(extractedSkillValueSchema)).default([]),
  education: z.array(createExtractionEnvelopeSchema(extractedEducationValueSchema)).default([]),
  experience: z.array(createExtractionEnvelopeSchema(extractedExperienceValueSchema)).default([]),
  projects: z.array(createExtractionEnvelopeSchema(extractedProjectValueSchema)).default([]),
  achievements: z.array(createExtractionEnvelopeSchema(extractedAchievementValueSchema)).default([]),
  certifications: z.array(createExtractionEnvelopeSchema(extractedCertificationValueSchema)).default([]),
  languages: z.array(createExtractionEnvelopeSchema(extractedLanguageValueSchema)).default([]),
  missingCategories: z.array(z.string()).default([]),
  warnings: z.array(z.string()).default([]),
});

export type StructuredProfileExtraction = z.infer<typeof structuredProfileExtractionSchema>;

/**
 * Raw JSON schema accepted directly from AI provider before server-side enrichment.
 * Allows partial sections so missing fields never break an entire import.
 */
export const rawAiExtractionSchema = z.object({
  personalInfo: z
    .object({
      originalValue: z.string().max(1500).optional(),
      normalizedValue: extractedPersonalInfoValueSchema.optional(),
      confidenceScore: z.number().min(0).max(1).optional(),
    })
    .nullable()
    .optional(),
  professionalSummary: z
    .object({
      originalValue: z.string().max(3000).optional(),
      normalizedValue: z.string().max(3000).optional(),
      confidenceScore: z.number().min(0).max(1).optional(),
    })
    .nullable()
    .optional(),
  skills: z
    .array(
      z.object({
        originalValue: z.string().max(400).optional(),
        normalizedValue: extractedSkillValueSchema,
        confidenceScore: z.number().min(0).max(1).optional(),
      }),
    )
    .default([]),
  education: z
    .array(
      z.object({
        originalValue: z.string().max(1000).optional(),
        normalizedValue: extractedEducationValueSchema,
        confidenceScore: z.number().min(0).max(1).optional(),
      }),
    )
    .default([]),
  experience: z
    .array(
      z.object({
        originalValue: z.string().max(3000).optional(),
        normalizedValue: extractedExperienceValueSchema,
        confidenceScore: z.number().min(0).max(1).optional(),
      }),
    )
    .default([]),
  projects: z
    .array(
      z.object({
        originalValue: z.string().max(3000).optional(),
        normalizedValue: extractedProjectValueSchema,
        confidenceScore: z.number().min(0).max(1).optional(),
      }),
    )
    .default([]),
  achievements: z
    .array(
      z.object({
        originalValue: z.string().max(1500).optional(),
        normalizedValue: extractedAchievementValueSchema,
        confidenceScore: z.number().min(0).max(1).optional(),
      }),
    )
    .default([]),
  certifications: z
    .array(
      z.object({
        originalValue: z.string().max(1500).optional(),
        normalizedValue: extractedCertificationValueSchema,
        confidenceScore: z.number().min(0).max(1).optional(),
      }),
    )
    .default([]),
  languages: z
    .array(
      z.object({
        originalValue: z.string().max(400).optional(),
        normalizedValue: extractedLanguageValueSchema,
        confidenceScore: z.number().min(0).max(1).optional(),
      }),
    )
    .default([]),
});

export type RawAiExtraction = z.infer<typeof rawAiExtractionSchema>;

export const submitTextImportSchema = z.object({
  source: z.enum(["linkedin_text", "external_text"]).default("linkedin_text"),
  rawText: z.string().trim().min(40, "Please paste at least 40 characters of profile content.").max(80000),
  consentAccepted: z.literal(true, {
    errorMap: () => ({ message: "Explicit user consent is required before extracting profile data." }),
  }),
  autoStart: z.boolean().default(true),
});

export const startImportUploadSchema = z.object({
  source: z.enum(["linkedin_pdf", "resume_pdf"]).default("linkedin_pdf"),
  consentAccepted: z.union([z.literal(true), z.literal("true")]),
  autoStart: z.union([z.boolean(), z.enum(["true", "false"])]).optional(),
});

export const updateImportRecordSchema = z.object({
  reviewStatus: z.enum(PROFILE_IMPORT_RECORD_STATUSES).optional(),
  normalizedValue: z.record(z.unknown()).optional(),
});

export const approveImportJobSchema = z.object({
  recordIds: z.array(z.string().uuid()).optional(),
  acceptAllVerified: z.boolean().optional(),
  minConfidence: z.number().min(0).max(1).default(0.7),
});
