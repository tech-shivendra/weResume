import type {
  AtsAnalysisResult,
  ConnectionStatus,
  PlatformProvider,
  ProvenanceType,
  ReadinessResult,
  ResumeContent,
  SkillLevel,
} from "@nova/shared";

export interface ProfileRecord {
  id: string;
  fullName: string | null;
  email: string | null;
  avatarUrl: string | null;
  headline: string | null;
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
  readinessScore: number;
  readinessBreakdown: ReadinessResult | Record<string, never>;
  lastComputedAt: string | null;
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

export interface JobListingRecord {
  id: string;
  userId: string | null;
  sourceType: "authorized_api" | "user_submitted" | "dev_sample";
  title: string;
  company: string;
  location: string;
  workMode: "remote" | "hybrid" | "onsite" | "flexible";
  employmentType: "internship" | "full_time" | "part_time" | "contract";
  requiredSkills: string[];
  description: string;
  applyUrl: string | null;
  createdAt: string;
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
  redirectTo: string | null;
  expiresAt: string;
}

export interface NovaStore {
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
  updateCareerProfile(userId: string, patch: { summary?: string | null; readinessScore?: number; readinessBreakdown?: ReadinessResult; lastComputedAt?: string }): Promise<CareerProfileRecord>;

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
  listJobs(userId: string, filters?: { q?: string; workMode?: string; employmentType?: string; includeDevSamples?: boolean }): Promise<JobListingRecord[]>;
  getJob(userId: string, jobId: string): Promise<JobListingRecord | null>;
  createSubmittedJob(userId: string, input: Omit<JobListingRecord, "id" | "userId" | "sourceType" | "createdAt">): Promise<JobListingRecord>;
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

  // Privacy Export & Delete
  deleteUserAndAllData(userId: string): Promise<void>;
}
