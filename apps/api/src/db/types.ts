import type {
  AtsAnalysisResult,
  CareerContextDocument,
  CentralizedRecordCategory,
  ConnectionStatus,
  GitHubProjectIntelligenceReport,
  GitHubUserRole,
  PlatformProvider,
  ProfileImportCategory,
  ProfileImportJobStatus,
  ProfileImportRecordStatus,
  ProfileImportSource,
  ProvenanceType,
  ReadinessResult,
  ResumeContent,
  SkillLevel,
  StructuredProfileExtraction,
  SyncLifecycleState,
  VerificationStatus,
} from "@nova/shared";

export interface ProfileRecord {
  id: string;
  fullName: string | null;
  email: string | null;
  avatarUrl: string | null;
  headline: string | null;
  role?: "user" | "admin";
  onboardingStep: number;
  onboardingCompletedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserPreferencesRecord {
  id: string;
  userId: string;
  targetRole: string;
  customRole: string | null;
  experienceLevel: string;
  customExperience: string | null;
  country: string;
  preferredCity: string | null;
  workMode: "remote" | "hybrid" | "onsite" | "flexible";
  employmentType: "internship" | "full_time" | "part_time" | "contract" | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectedAccountRecord {
  id: string;
  userId: string;
  provider: PlatformProvider;
  externalUserId: string | null;
  usernameOrUrl: string | null;
  authMode: "oauth" | "public_handle" | "profile_url" | "manual_verified";
  status: ConnectionStatus;
  syncState?: SyncLifecycleState;
  cursorOrEtag?: string | null;
  lastIncrementalSyncAt?: string | null;
  scopes: string[];
  metadata: Record<string, unknown>;
  lastSyncedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EncryptedCredentialRecord {
  id: string;
  connectedAccountId: string;
  userId: string;
  ciphertext: string;
  iv: string;
  authTag: string;
  tokenType: string;
  expiresAt: string | null;
}

export interface SyncJobRecord {
  id: string;
  userId: string;
  connectedAccountId: string;
  provider: PlatformProvider;
  idempotencyKey: string;
  status: "queued" | "running" | "succeeded" | "failed";
  attemptCount: number;
  nextRetryAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  recordsSynced: number;
  errorMessage: string | null;
  createdAt: string;
}

export interface CareerProfileRecord {
  id: string;
  userId: string;
  summary: string | null;
  languages: Array<{ name: string; proficiency?: string | null }>;
  readinessScore: number;
  readinessBreakdown: ReadinessResult | Record<string, never>;
  lastComputedAt: string | null;
}

export interface ProfileImportJobRecord {
  id: string;
  userId: string;
  source: ProfileImportSource;
  status: ProfileImportJobStatus;
  consentAccepted: boolean;
  consentAcceptedAt: string | null;
  fileName: string | null;
  fileMimeType: string | null;
  fileSizeBytes: number | null;
  rawCharCount: number;
  transientInputText: string | null;
  structuredPayload: Partial<StructuredProfileExtraction> | Record<string, never>;
  missingCategories: string[];
  warnings: string[];
  errorMessage: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileImportRecordRow {
  id: string;
  jobId: string;
  userId: string;
  category: ProfileImportCategory;
  originalValue: string;
  normalizedValue: unknown;
  source: ProfileImportSource;
  confidenceScore: number;
  reviewStatus: ProfileImportRecordStatus;
  isDuplicate: boolean;
  duplicateOf: string | null;
  duplicateReason: string | null;
  warnings: string[];
  appliedEntityId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExperienceRecord {
  id: string;
  userId: string;
  title: string;
  company: string;
  location: string | null;
  startDate: string;
  endDate: string | null;
  isCurrent: boolean;
  description: string;
  provenance: ProvenanceType;
  userApproved: boolean;
  conflictFlagged: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EducationRecord {
  id: string;
  userId: string;
  institution: string;
  degree: string;
  fieldOfStudy: string | null;
  startYear: number | null;
  endYear: number | null;
  grade: string | null;
  provenance: ProvenanceType;
  userApproved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserSkillRecord {
  id: string;
  userId: string;
  skillId: string;
  name: string;
  category: string;
  level: SkillLevel;
  evidenceCount: number;
  provenance: ProvenanceType;
  userApproved: boolean;
}

export interface ProjectRecord {
  id: string;
  userId: string;
  title: string;
  description: string;
  techStack: string[];
  repoUrl: string | null;
  liveUrl: string | null;
  stars: number;
  externalId: string | null;
  provenance: ProvenanceType;
  userApproved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CodingStatRecord {
  id: string;
  userId: string;
  provider: PlatformProvider;
  handle: string;
  metrics: Record<string, unknown>;
  fetchedAt: string;
}

export interface AchievementRecord {
  id: string;
  userId: string;
  title: string;
  issuerOrEvent: string | null;
  type: "certification" | "achievement" | "competition";
  awardedAt: string | null;
  credentialUrl: string | null;
  provenance: ProvenanceType;
  userApproved: boolean;
  createdAt: string;
}

export interface EvidenceSourceRecord {
  id: string;
  userId: string;
  entityType: string;
  entityId: string;
  provider: string;
  externalRecordId: string | null;
  sourceUrl: string | null;
  collectedAt: string;
  lastVerifiedAt: string | null;
  confidenceStatus: "verified" | "self_reported" | "ai_inferred" | "needs_review";
  userApproved: boolean;
}

export interface ResumeRecord {
  id: string;
  userId: string;
  title: string;
  targetRole: string;
  activeVersionId: string | null;
  sectionOrder: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ResumeVersionRecord {
  id: string;
  resumeId: string;
  userId: string;
  versionNumber: number;
  targetRole: string;
  changeSummary: string;
  approvalState: "draft" | "approved" | "pending_ai";
  content: ResumeContent;
  pdfStoragePath: string | null;
  createdAt: string;
}

export interface ResumeSuggestionRecord {
  id: string;
  resumeId: string;
  userId: string;
  evidenceSourceId: string | null;
  section: string;
  title: string;
  sourceLabel: string;
  proposedContent: Record<string, unknown>;
  status: "pending" | "accepted" | "edited" | "rejected";
  createdAt: string;
}

export interface AtsAnalysisRecord {
  id: string;
  userId: string;
  resumeVersionId: string | null;
  jobTitle: string | null;
  jobDescription: string;
  overallScore: number;
  result: AtsAnalysisResult;
  createdAt: string;
}

export type JobProviderSource = "adzuna" | "greenhouse" | "lever" | "remotive" | "user_submitted";
export type JobRemoteType = "remote" | "hybrid" | "onsite" | "flexible" | "unknown";

export interface JobListingRecord {
  id: string;
  userId: string | null;
  sourceType: "authorized_api" | "user_submitted";
  externalId: string | null;
  title: string;
  company: string;
  location: string;
  remoteType: JobRemoteType;
  workMode: "remote" | "hybrid" | "onsite" | "flexible";
  employmentType: "internship" | "full_time" | "part_time" | "contract";
  requiredSkills: string[];
  requirements: string[];
  description: string;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  postedAt: string | null;
  expiresAt: string | null;
  source: JobProviderSource;
  sourceUrl: string | null;
  applyUrl: string | null;
  isVerified: boolean;
  lastFetchedAt: string | null;
  createdAt: string;
}

export interface JobListingFilterInput {
  q?: string;
  workMode?: string;
  remoteType?: string;
  employmentType?: string;
  location?: string;
  minSalary?: number;
  postedDays?: number;
  includeExpired?: boolean;
}

export interface CreateSubmittedJobInput {
  title: string;
  company: string;
  location: string;
  workMode: "remote" | "hybrid" | "onsite" | "flexible";
  employmentType: "internship" | "full_time" | "part_time" | "contract";
  requiredSkills: string[];
  description: string;
  applyUrl?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  currency?: string | null;
}

export type UpsertAggregatedJobInput = Omit<JobListingRecord, "id" | "userId" | "createdAt">;

export function matchesJobFilters(job: JobListingRecord, filters?: JobListingFilterInput): boolean {
  if (!filters?.includeExpired && job.expiresAt) {
    const expMs = Date.parse(job.expiresAt);
    if (!Number.isNaN(expMs) && expMs <= Date.now()) return false;
  }
  if (filters?.workMode && filters.workMode !== "all" && job.workMode !== filters.workMode) {
    return false;
  }
  if (filters?.remoteType && filters.remoteType !== "all" && job.remoteType !== filters.remoteType) {
    return false;
  }
  if (filters?.employmentType && filters.employmentType !== "all" && job.employmentType !== filters.employmentType) {
    return false;
  }
  if (filters?.location) {
    const locQuery = filters.location.trim().toLowerCase();
    if (locQuery && !`${job.location} ${job.remoteType}`.toLowerCase().includes(locQuery)) {
      return false;
    }
  }
  if (typeof filters?.minSalary === "number" && Number.isFinite(filters.minSalary) && filters.minSalary > 0) {
    const ceiling = job.salaryMax ?? job.salaryMin;
    if (ceiling === null || ceiling < filters.minSalary) {
      return false;
    }
  }
  if (typeof filters?.postedDays === "number" && Number.isFinite(filters.postedDays) && filters.postedDays > 0) {
    const postedMs = Date.parse(job.postedAt ?? job.createdAt);
    const cutoffMs = Date.now() - filters.postedDays * 86_400_000;
    if (!Number.isNaN(postedMs) && postedMs < cutoffMs) {
      return false;
    }
  }
  if (filters?.q) {
    const q = filters.q.trim().toLowerCase();
    if (q) {
      const hay = `${job.title} ${job.company} ${job.location} ${job.source} ${job.requiredSkills.join(" ")} ${job.requirements.join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
  }
  return true;
}

export interface CareerRoadmapRecord {
  id: string;
  userId: string;
  targetRole: string;
  planType: "7_day" | "30_day" | "project" | "interview";
  title: string;
  createdAt: string;
  tasks: Array<{
    id: string;
    roadmapId: string;
    userId: string;
    sortOrder: number;
    title: string;
    description: string;
    evidenceGoal: string | null;
    completed: boolean;
  }>;
}

export interface AiConversationRecord {
  id: string;
  userId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiMessageRecord {
  id: string;
  conversationId: string;
  userId: string;
  role: "user" | "assistant";
  content: string;
  contextSummary: Record<string, unknown>;
  evidenceRefs: Array<{ label: string; source: string }>;
  createdAt: string;
}

export interface OAuthStateRecord {
  state: string;
  userId: string | null;
  provider: string;
  codeVerifier: string;
  nonce?: string | null;
  redirectTo: string | null;
  expiresAt: string;
}

export interface GitHubRepositoryRecord {
  id: string;
  userId: string;
  externalId: string;
  fullName: string;
  name: string;
  description: string | null;
  htmlUrl: string;
  homepage: string | null;
  visibility: "public" | "private";
  primaryLanguage: string | null;
  topics: string[];
  stars: number;
  forks: number;
  userRole: GitHubUserRole;
  commitCount: number;
  prCount: number;
  repoCreatedAt: string | null;
  repoUpdatedAt: string | null;
  lastAnalyzedAt: string | null;
  includedInProfile: boolean;
  includedInResume: boolean;
  analysisReport: GitHubProjectIntelligenceReport | null;
  fileTreeSummary: string[];
  evidenceUrls: string[];
  userApproved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CareerRecordRow {
  id: string;
  userId: string;
  category: CentralizedRecordCategory;
  title: string;
  description: string;
  sourcePlatform: string;
  sourceUrl: string | null;
  externalRecordId: string | null;
  evidence: string[];
  confidence: number;
  verificationStatus: VerificationStatus;
  firstObservedAt: string;
  lastUpdatedAt: string;
  userApproved: boolean;
  userEdited: boolean;
  conflictFlagged: boolean;
  changeHistory: Array<{ changedAt: string; source: string; summary: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeNodeRecord {
  id: string;
  userId: string;
  sourceRecordId: string | null;
  sourcePlatform: string;
  sourceType: string;
  title: string;
  content: string;
  metadata: Record<string, unknown>;
  embedding: number[] | null;
  relevanceWeight: number;
  userApproved: boolean;
  sourceUpdatedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CareerContextSnapshotRecord {
  id: string;
  userId: string;
  contextJson: CareerContextDocument;
  userNotes: string | null;
  refreshedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminSettingsRecord {
  id: string;
  enabledProviders: Record<string, boolean>;
  geminiModel: string;
  dailyAiRequestLimit: number;
  dailyRepoAnalysisLimit: number;
  dailySyncLimit: number;
  syncIntervalMinutes: number;
  featureFlags: Record<string, boolean>;
  updatedBy: string | null;
  updatedAt: string;
}

export interface UsageLogRecord {
  id: string;
  userId: string;
  actionType: "ai_chat" | "ai_import" | "repo_analysis" | "resume_gen" | "ats_check" | "platform_sync" | "embedding";
  provider: string | null;
  units: number;
  tokensUsed: number;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface WeResumeStore {
  // Local Auth helpers (used in local mode & tests; Supabase Auth used in supabase mode)
  createOrGetLocalUser(email: string, fullName?: string | null, avatarUrl?: string | null): Promise<ProfileRecord>;
  createOtpChallenge(email: string, code: string, expiresAt: string): Promise<void>;
  verifyOtpChallenge(email: string, code: string): Promise<{ valid: boolean; reason?: string }>;
  createLocalSession(sessionId: string, userId: string, expiresAt: string): Promise<void>;
  isLocalSessionValid(sessionId: string, userId: string): Promise<boolean>;
  revokeLocalSession(sessionId: string, userId: string): Promise<void>;

  // OAuth State
  saveOAuthState(record: OAuthStateRecord): Promise<void>;
  consumeOAuthState(state: string, provider: string): Promise<OAuthStateRecord | null>;

  // Profile & Preferences
  getProfile(userId: string): Promise<ProfileRecord | null>;
  ensureUserScaffold(userId: string, email?: string | null, fullName?: string | null, avatarUrl?: string | null): Promise<ProfileRecord>;
  updateProfile(userId: string, patch: Partial<Pick<ProfileRecord, "fullName" | "headline" | "avatarUrl" | "onboardingStep" | "onboardingCompletedAt">>): Promise<ProfileRecord>;
  getPreferences(userId: string): Promise<UserPreferencesRecord>;
  updatePreferences(userId: string, patch: Partial<Omit<UserPreferencesRecord, "id" | "userId" | "createdAt" | "updatedAt">>): Promise<UserPreferencesRecord>;

  // Connected Accounts & Credentials
  listConnectedAccounts(userId: string): Promise<ConnectedAccountRecord[]>;
  getConnectedAccount(userId: string, accountId: string): Promise<ConnectedAccountRecord | null>;
  getConnectedAccountByProvider(userId: string, provider: PlatformProvider): Promise<ConnectedAccountRecord | null>;
  upsertConnectedAccount(userId: string, input: {
    provider: PlatformProvider;
    externalUserId?: string | null;
    usernameOrUrl?: string | null;
    authMode: ConnectedAccountRecord["authMode"];
    status: ConnectionStatus;
    syncState?: SyncLifecycleState;
    cursorOrEtag?: string | null;
    lastIncrementalSyncAt?: string | null;
    scopes?: string[];
    metadata?: Record<string, unknown>;
    lastSyncedAt?: string | null;
    lastError?: string | null;
  }): Promise<ConnectedAccountRecord>;
  deleteConnectedAccount(userId: string, accountId: string): Promise<void>;
  saveEncryptedCredential(userId: string, connectedAccountId: string, payload: { ciphertext: string; iv: string; authTag: string; tokenType?: string; expiresAt?: string | null }): Promise<void>;
  getEncryptedCredential(userId: string, connectedAccountId: string): Promise<EncryptedCredentialRecord | null>;
  deleteEncryptedCredential(userId: string, connectedAccountId: string): Promise<void>;

  // Sync Jobs
  createSyncJob(userId: string, input: { connectedAccountId: string; provider: PlatformProvider; idempotencyKey: string }): Promise<SyncJobRecord>;
  getSyncJob(userId: string, jobId: string): Promise<SyncJobRecord | null>;
  listSyncJobs(userId: string, limit?: number): Promise<SyncJobRecord[]>;
  claimNextDueSyncJob(): Promise<SyncJobRecord | null>;
  updateSyncJob(jobId: string, patch: Partial<Pick<SyncJobRecord, "status" | "attemptCount" | "nextRetryAt" | "startedAt" | "finishedAt" | "recordsSynced" | "errorMessage">>): Promise<void>;

  // Career Profile & Sub-entities
  getCareerProfile(userId: string): Promise<CareerProfileRecord>;
  updateCareerProfile(userId: string, patch: { summary?: string | null; languages?: Array<{ name: string; proficiency?: string | null }>; readinessScore?: number; readinessBreakdown?: ReadinessResult; lastComputedAt?: string }): Promise<CareerProfileRecord>;

  listExperiences(userId: string): Promise<ExperienceRecord[]>;
  createExperience(userId: string, input: Omit<ExperienceRecord, "id" | "userId" | "createdAt" | "updatedAt">): Promise<ExperienceRecord>;
  updateExperience(userId: string, id: string, patch: Partial<ExperienceRecord>): Promise<ExperienceRecord | null>;
  deleteExperience(userId: string, id: string): Promise<boolean>;

  listEducation(userId: string): Promise<EducationRecord[]>;
  createEducation(userId: string, input: Omit<EducationRecord, "id" | "userId" | "createdAt" | "updatedAt">): Promise<EducationRecord>;
  deleteEducation(userId: string, id: string): Promise<boolean>;

  listUserSkills(userId: string): Promise<UserSkillRecord[]>;
  upsertUserSkill(userId: string, input: { name: string; category?: string; level: SkillLevel; evidenceCount?: number; provenance: ProvenanceType; userApproved?: boolean }): Promise<UserSkillRecord>;
  deleteUserSkill(userId: string, userSkillId: string): Promise<boolean>;

  listProjects(userId: string): Promise<ProjectRecord[]>;
  upsertProjectByExternalId(userId: string, input: Omit<ProjectRecord, "id" | "userId" | "createdAt" | "updatedAt">): Promise<{ record: ProjectRecord; created: boolean }>;
  createProject(userId: string, input: Omit<ProjectRecord, "id" | "userId" | "createdAt" | "updatedAt">): Promise<ProjectRecord>;
  updateProject(userId: string, id: string, patch: Partial<ProjectRecord>): Promise<ProjectRecord | null>;
  deleteProject(userId: string, id: string): Promise<boolean>;

  listCodingStats(userId: string): Promise<CodingStatRecord[]>;
  upsertCodingStat(userId: string, input: { provider: PlatformProvider; handle: string; metrics: Record<string, unknown> }): Promise<CodingStatRecord>;

  listAchievements(userId: string): Promise<AchievementRecord[]>;
  createAchievement(userId: string, input: Omit<AchievementRecord, "id" | "userId" | "createdAt">): Promise<AchievementRecord>;
  deleteAchievement(userId: string, id: string): Promise<boolean>;

  listEvidenceSources(userId: string): Promise<EvidenceSourceRecord[]>;
  upsertEvidenceSource(userId: string, input: Omit<EvidenceSourceRecord, "id" | "userId">): Promise<EvidenceSourceRecord>;

  // Resumes
  listResumes(userId: string): Promise<ResumeRecord[]>;
  getResume(userId: string, resumeId: string): Promise<ResumeRecord | null>;
  createResume(userId: string, input: { title: string; targetRole: string; sectionOrder: string[] }): Promise<ResumeRecord>;
  updateResume(userId: string, resumeId: string, patch: Partial<Pick<ResumeRecord, "title" | "targetRole" | "activeVersionId" | "sectionOrder">>): Promise<ResumeRecord | null>;
  deleteResume(userId: string, resumeId: string): Promise<boolean>;
  listResumeVersions(userId: string, resumeId: string): Promise<ResumeVersionRecord[]>;
  getResumeVersion(userId: string, versionId: string): Promise<ResumeVersionRecord | null>;
  createResumeVersion(userId: string, input: Omit<ResumeVersionRecord, "id" | "userId" | "createdAt">): Promise<ResumeVersionRecord>;
  listResumeSuggestions(userId: string, resumeId?: string): Promise<ResumeSuggestionRecord[]>;
  createResumeSuggestion(userId: string, input: Omit<ResumeSuggestionRecord, "id" | "userId" | "createdAt">): Promise<ResumeSuggestionRecord>;
  getResumeSuggestion(userId: string, suggestionId: string): Promise<ResumeSuggestionRecord | null>;
  updateResumeSuggestionStatus(userId: string, suggestionId: string, status: ResumeSuggestionRecord["status"]): Promise<ResumeSuggestionRecord | null>;

  // ATS
  createAtsAnalysis(userId: string, input: Omit<AtsAnalysisRecord, "id" | "userId" | "createdAt">): Promise<AtsAnalysisRecord>;
  listAtsAnalyses(userId: string): Promise<AtsAnalysisRecord[]>;
  getAtsAnalysis(userId: string, id: string): Promise<AtsAnalysisRecord | null>;

  // Jobs
  listJobs(userId: string, filters?: JobListingFilterInput): Promise<JobListingRecord[]>;
  getJob(userId: string, jobId: string): Promise<JobListingRecord | null>;
  createSubmittedJob(userId: string, input: CreateSubmittedJobInput): Promise<JobListingRecord>;
  upsertAggregatedJobs(jobs: UpsertAggregatedJobInput[]): Promise<number>;
  purgeExpiredJobs(nowIso?: string): Promise<number>;
  listSavedJobIds(userId: string): Promise<string[]>;
  saveJob(userId: string, jobId: string): Promise<void>;
  unsaveJob(userId: string, jobId: string): Promise<void>;

  // Roadmaps
  listRoadmaps(userId: string): Promise<CareerRoadmapRecord[]>;
  createRoadmap(userId: string, input: { targetRole: string; planType: CareerRoadmapRecord["planType"]; title: string; tasks: Array<{ sortOrder: number; title: string; description: string; evidenceGoal?: string | null }> }): Promise<CareerRoadmapRecord>;
  toggleRoadmapTask(userId: string, taskId: string, completed: boolean): Promise<boolean>;

  // AI Conversations
  listAiConversations(userId: string): Promise<AiConversationRecord[]>;
  createAiConversation(userId: string, title?: string): Promise<AiConversationRecord>;
  getAiConversation(userId: string, conversationId: string): Promise<{ conversation: AiConversationRecord; messages: AiMessageRecord[] } | null>;
  deleteAiConversation(userId: string, conversationId: string): Promise<boolean>;
  addAiMessage(userId: string, input: Omit<AiMessageRecord, "id" | "userId" | "createdAt">): Promise<AiMessageRecord>;

  // AI Profile Imports
  createProfileImportJob(
    userId: string,
    input: {
      source: ProfileImportSource;
      status: ProfileImportJobStatus;
      consentAccepted: boolean;
      consentAcceptedAt: string | null;
      fileName?: string | null;
      fileMimeType?: string | null;
      fileSizeBytes?: number | null;
      rawCharCount: number;
      transientInputText?: string | null;
    },
  ): Promise<ProfileImportJobRecord>;
  getProfileImportJob(userId: string, jobId: string): Promise<ProfileImportJobRecord | null>;
  listProfileImportJobs(userId: string, limit?: number): Promise<ProfileImportJobRecord[]>;
  updateProfileImportJob(
    userId: string,
    jobId: string,
    patch: Partial<
      Pick<
        ProfileImportJobRecord,
        | "status"
        | "transientInputText"
        | "structuredPayload"
        | "missingCategories"
        | "warnings"
        | "errorMessage"
        | "completedAt"
      >
    >,
  ): Promise<ProfileImportJobRecord | null>;
  deleteProfileImportJob(userId: string, jobId: string): Promise<boolean>;
  replaceProfileImportRecords(
    userId: string,
    jobId: string,
    records: Array<
      Omit<ProfileImportRecordRow, "id" | "jobId" | "userId" | "createdAt" | "updatedAt">
    >,
  ): Promise<ProfileImportRecordRow[]>;
  listProfileImportRecords(userId: string, jobId: string): Promise<ProfileImportRecordRow[]>;
  getProfileImportRecord(userId: string, jobId: string, recordId: string): Promise<ProfileImportRecordRow | null>;
  updateProfileImportRecord(
    userId: string,
    jobId: string,
    recordId: string,
    patch: Partial<
      Pick<ProfileImportRecordRow, "reviewStatus" | "normalizedValue" | "appliedEntityId" | "warnings">
    >,
  ): Promise<ProfileImportRecordRow | null>;

  // Privacy Export & Delete
  deleteUserAndAllData(userId: string): Promise<void>;

  // WeResume 2.0: Role, GitHub Intelligence, Centralized Records, Knowledge Base, Admin & Quotas
  setUserRole(userId: string, role: "user" | "admin"): Promise<void>;
  upsertGitHubRepository(
    userId: string,
    input: Omit<GitHubRepositoryRecord, "id" | "userId" | "createdAt" | "updatedAt">,
  ): Promise<GitHubRepositoryRecord>;
  listGitHubRepositories(userId: string): Promise<GitHubRepositoryRecord[]>;
  getGitHubRepository(userId: string, repoId: string): Promise<GitHubRepositoryRecord | null>;
  updateGitHubRepository(
    userId: string,
    repoId: string,
    patch: Partial<
      Pick<
        GitHubRepositoryRecord,
        | "includedInProfile"
        | "includedInResume"
        | "userApproved"
        | "analysisReport"
        | "lastAnalyzedAt"
        | "fileTreeSummary"
        | "evidenceUrls"
        | "userRole"
        | "commitCount"
        | "prCount"
      >
    >,
  ): Promise<GitHubRepositoryRecord | null>;
  upsertCareerRecord(
    userId: string,
    input: {
      category: CentralizedRecordCategory;
      title: string;
      description: string;
      sourcePlatform: string;
      sourceUrl?: string | null;
      externalRecordId?: string | null;
      evidence: string[];
      confidence: number;
      verificationStatus: VerificationStatus;
      userApproved: boolean;
    },
  ): Promise<{ record: CareerRecordRow; conflictDetected: boolean; preservedUserEdit: boolean }>;
  listCareerRecords(userId: string, category?: CentralizedRecordCategory): Promise<CareerRecordRow[]>;
  updateCareerRecord(
    userId: string,
    id: string,
    patch: Partial<Pick<CareerRecordRow, "title" | "description" | "userApproved" | "userEdited" | "verificationStatus">>,
  ): Promise<CareerRecordRow | null>;
  upsertKnowledgeNode(
    userId: string,
    input: Omit<KnowledgeNodeRecord, "id" | "userId" | "createdAt" | "updatedAt">,
  ): Promise<KnowledgeNodeRecord>;
  listKnowledgeNodes(userId: string): Promise<KnowledgeNodeRecord[]>;
  searchKnowledgeNodes(
    userId: string,
    queryEmbedding: number[] | null,
    limit?: number,
  ): Promise<Array<KnowledgeNodeRecord & { similarity?: number }>>;
  deleteKnowledgeNodesByPlatform(userId: string, platform: string): Promise<void>;
  getCareerContextSnapshot(userId: string): Promise<CareerContextSnapshotRecord | null>;
  upsertCareerContextSnapshot(
    userId: string,
    input: { contextJson: CareerContextDocument; userNotes?: string | null; refreshedAt: string },
  ): Promise<CareerContextSnapshotRecord>;
  getAdminSettings(): Promise<AdminSettingsRecord>;
  updateAdminSettings(
    patch: Partial<Omit<AdminSettingsRecord, "id" | "updatedAt" | "updatedBy">>,
    adminUserId: string,
  ): Promise<AdminSettingsRecord>;
  recordUsageLog(
    userId: string,
    input: {
      actionType: UsageLogRecord["actionType"];
      provider?: string | null;
      units?: number;
      tokensUsed?: number;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void>;
  getUsageSummary(
    userId: string,
    sinceIso: string,
  ): Promise<{ byAction: Record<string, { units: number; tokensUsed: number }> }>;
  getGlobalUsageMetrics(
    sinceIso: string,
  ): Promise<{ totalRequests: number; totalTokens: number; activeUsersCount: number; byAction: Record<string, { units: number; tokensUsed: number }> }>;
}
