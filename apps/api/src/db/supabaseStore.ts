import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  AtsAnalysisResult,
  CareerContextDocument,
  CentralizedRecordCategory,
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
import { env } from "../config/env.js";
import { createTimeoutFetch } from "../lib/httpTimeout.js";
import { logger } from "../lib/logger.js";
import type {
  AchievementRecord,
  AdminSettingsRecord,
  AiConversationRecord,
  AiMessageRecord,
  AtsAnalysisRecord,
  CareerContextSnapshotRecord,
  CareerProfileRecord,
  CareerRecordRow,
  CareerRoadmapRecord,
  CodingStatRecord,
  ConnectedAccountRecord,
  CreateSubmittedJobInput,
  EducationRecord,
  EncryptedCredentialRecord,
  EvidenceSourceRecord,
  ExperienceRecord,
  GitHubRepositoryRecord,
  JobListingFilterInput,
  JobListingRecord,
  JobProviderSource,
  JobRemoteType,
  KnowledgeNodeRecord,
  WeResumeStore,
  OAuthStateRecord,
  ProfileImportJobRecord,
  ProfileImportRecordRow,
  ProfileRecord,
  ProjectRecord,
  ResumeRecord,
  ResumeSuggestionRecord,
  ResumeVersionRecord,
  SyncJobRecord,
  UpsertAggregatedJobInput,
  UsageLogRecord,
  UserPreferencesRecord,
  UserSkillRecord,
} from "./types.js";
import { matchesJobFilters } from "./types.js";

function must<T>(res: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (res.error) throw new Error(res.error.message);
  return res.data as NonNullable<T>;
}

export class SupabaseWeResumeStore implements WeResumeStore {
  private admin: SupabaseClient;
  private ephemeralOAuthStates = new Map<string, OAuthStateRecord>();

  constructor(adminClient?: SupabaseClient) {
    this.admin =
      adminClient ??
      createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { fetch: createTimeoutFetch(15_000) },
      });
  }

  getAdminClient(): SupabaseClient {
    return this.admin;
  }

  // Supabase Auth handles real email OTP / magic link & OIDC sessions in supabase mode
  async createOrGetLocalUser(): Promise<ProfileRecord> {
    throw new Error("Local user creation is disabled in supabase mode; use Supabase Auth.");
  }
  async createOtpChallenge(): Promise<void> {
    throw new Error("Local OTP challenge is disabled in supabase mode; use Supabase Auth.");
  }
  async verifyOtpChallenge(): Promise<{ valid: boolean; reason?: string }> {
    return { valid: false, reason: "Use Supabase Auth OTP verification." };
  }
  async createLocalSession(): Promise<void> {}
  async isLocalSessionValid(): Promise<boolean> {
    return true;
  }
  async revokeLocalSession(): Promise<void> {}

  async saveOAuthState(record: OAuthStateRecord): Promise<void> {
    this.ephemeralOAuthStates.set(record.state, record);
    try {
      const { error } = await this.admin.from("oauth_states").upsert({
        state: record.state,
        user_id: record.userId,
        provider: record.provider,
        code_verifier: record.codeVerifier,
        nonce: record.nonce ?? null,
        redirect_to: record.redirectTo,
        expires_at: record.expiresAt,
      });
      if (error) {
        logger.warn("Failed to persist OAuth state to Supabase", {
          provider: record.provider,
          error: error.message,
        });
      }
    } catch (err) {
      logger.warn("Supabase OAuth state persistence threw error", {
        provider: record.provider,
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  async consumeOAuthState(state: string, provider: string): Promise<OAuthStateRecord | null> {
    try {
      const { data, error } = await this.admin
        .from("oauth_states")
        .select("*")
        .eq("state", state)
        .eq("provider", provider)
        .maybeSingle();

      if (!error && data) {
        await this.admin.from("oauth_states").delete().eq("state", state);
        this.ephemeralOAuthStates.delete(state);
        const expiresAt = String(data.expires_at);
        if (new Date(expiresAt).getTime() < Date.now()) return null;
        return {
          state: String(data.state),
          userId: (data.user_id as string | null) ?? null,
          provider: String(data.provider),
          codeVerifier: String(data.code_verifier),
          nonce: (data.nonce as string | null) ?? null,
          redirectTo: (data.redirect_to as string | null) ?? null,
          expiresAt,
        };
      }
    } catch {
      // Fallback below
    }

    const rec = this.ephemeralOAuthStates.get(state);
    this.ephemeralOAuthStates.delete(state);
    if (!rec || rec.provider !== provider) return null;
    if (new Date(rec.expiresAt).getTime() < Date.now()) return null;
    return rec;
  }

  private mapProfile(r: Record<string, unknown>): ProfileRecord {
    return {
      id: String(r.id),
      fullName: (r.full_name as string | null) ?? null,
      email: (r.email as string | null) ?? null,
      avatarUrl: (r.avatar_url as string | null) ?? null,
      headline: (r.headline as string | null) ?? null,
      role: r.role === "admin" ? "admin" : "user",
      onboardingStep: Number(r.onboarding_step ?? 1),
      onboardingCompletedAt: (r.onboarding_completed_at as string | null) ?? null,
      deletedAt: (r.deleted_at as string | null) ?? null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async getProfile(userId: string): Promise<ProfileRecord | null> {
    const { data, error } = await this.admin
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapProfile(data) : null;
  }

  async ensureUserScaffold(
    userId: string,
    email?: string | null,
    fullName?: string | null,
    avatarUrl?: string | null,
  ): Promise<ProfileRecord> {
    const existing = await this.getProfile(userId);
    if (!existing) {
      must(
        await this.admin.from("profiles").upsert({
          id: userId,
          email: email ?? null,
          full_name: fullName ?? null,
          avatar_url: avatarUrl ?? null,
        }),
      );
    }
    await this.admin.from("user_preferences").upsert({ user_id: userId }, { onConflict: "user_id" });
    await this.admin.from("career_profiles").upsert({ user_id: userId }, { onConflict: "user_id" });
    return (await this.getProfile(userId))!;
  }

  async updateProfile(
    userId: string,
    patch: Partial<Pick<ProfileRecord, "fullName" | "headline" | "avatarUrl" | "onboardingStep" | "onboardingCompletedAt">>,
  ): Promise<ProfileRecord> {
    const payload: Record<string, unknown> = {};
    if (patch.fullName !== undefined) payload.full_name = patch.fullName;
    if (patch.headline !== undefined) payload.headline = patch.headline;
    if (patch.avatarUrl !== undefined) payload.avatar_url = patch.avatarUrl;
    if (patch.onboardingStep !== undefined) payload.onboarding_step = patch.onboardingStep;
    if (patch.onboardingCompletedAt !== undefined) payload.onboarding_completed_at = patch.onboardingCompletedAt;

    const data = must(
      await this.admin.from("profiles").update(payload).eq("id", userId).select("*").single(),
    );
    return this.mapProfile(data);
  }

  async getPreferences(userId: string): Promise<UserPreferencesRecord> {
    await this.ensureUserScaffold(userId);
    const r = must(
      await this.admin.from("user_preferences").select("*").eq("user_id", userId).single(),
    );
    return {
      id: String(r.id),
      userId: String(r.user_id),
      targetRole: String(r.target_role),
      customRole: (r.custom_role as string | null) ?? null,
      experienceLevel: String(r.experience_level),
      customExperience: (r.custom_experience as string | null) ?? null,
      country: String(r.country),
      preferredCity: (r.preferred_city as string | null) ?? null,
      workMode: r.work_mode as UserPreferencesRecord["workMode"],
      employmentType: (r.employment_type as UserPreferencesRecord["employmentType"]) ?? null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async updatePreferences(
    userId: string,
    patch: Partial<Omit<UserPreferencesRecord, "id" | "userId" | "createdAt" | "updatedAt">>,
  ): Promise<UserPreferencesRecord> {
    const payload: Record<string, unknown> = {};
    if (patch.targetRole !== undefined) payload.target_role = patch.targetRole;
    if (patch.customRole !== undefined) payload.custom_role = patch.customRole;
    if (patch.experienceLevel !== undefined) payload.experience_level = patch.experienceLevel;
    if (patch.customExperience !== undefined) payload.custom_experience = patch.customExperience;
    if (patch.country !== undefined) payload.country = patch.country;
    if (patch.preferredCity !== undefined) payload.preferred_city = patch.preferredCity;
    if (patch.workMode !== undefined) payload.work_mode = patch.workMode;
    if (patch.employmentType !== undefined) payload.employment_type = patch.employmentType;

    must(await this.admin.from("user_preferences").update(payload).eq("user_id", userId));
    return this.getPreferences(userId);
  }

  private mapAccount(r: Record<string, unknown>): ConnectedAccountRecord {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      provider: r.provider as PlatformProvider,
      externalUserId: (r.external_user_id as string | null) ?? null,
      usernameOrUrl: (r.username_or_url as string | null) ?? null,
      authMode: r.auth_mode as ConnectedAccountRecord["authMode"],
      status: r.status as ConnectedAccountRecord["status"],
      syncState: (r.sync_state as SyncLifecycleState | undefined) ?? "disconnected",
      cursorOrEtag: (r.cursor_or_etag as string | null) ?? null,
      lastIncrementalSyncAt: (r.last_incremental_sync_at as string | null) ?? null,
      scopes: (r.scopes as string[]) ?? [],
      metadata: (r.metadata as Record<string, unknown>) ?? {},
      lastSyncedAt: (r.last_synced_at as string | null) ?? null,
      lastError: (r.last_error as string | null) ?? null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async listConnectedAccounts(userId: string): Promise<ConnectedAccountRecord[]> {
    const rows = must(
      await this.admin.from("connected_accounts").select("*").eq("user_id", userId).order("created_at", { ascending: true }),
    );
    return rows.map((r) => this.mapAccount(r));
  }

  async getConnectedAccount(userId: string, accountId: string): Promise<ConnectedAccountRecord | null> {
    const { data, error } = await this.admin
      .from("connected_accounts")
      .select("*")
      .eq("id", accountId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapAccount(data) : null;
  }

  async getConnectedAccountByProvider(userId: string, provider: PlatformProvider): Promise<ConnectedAccountRecord | null> {
    const { data, error } = await this.admin
      .from("connected_accounts")
      .select("*")
      .eq("user_id", userId)
      .eq("provider", provider)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapAccount(data) : null;
  }

  async upsertConnectedAccount(
    userId: string,
    input: {
      provider: PlatformProvider;
      externalUserId?: string | null;
      usernameOrUrl?: string | null;
      authMode: ConnectedAccountRecord["authMode"];
      status: ConnectedAccountRecord["status"];
      syncState?: SyncLifecycleState;
      cursorOrEtag?: string | null;
      lastIncrementalSyncAt?: string | null;
      scopes?: string[];
      metadata?: Record<string, unknown>;
      lastSyncedAt?: string | null;
      lastError?: string | null;
    },
  ): Promise<ConnectedAccountRecord> {
    const resolvedSyncState: SyncLifecycleState =
      input.syncState ??
      (input.status === "connected"
        ? "up_to_date"
        : input.status === "needs_attention"
          ? "failed"
          : input.status === "pending"
            ? "connected"
            : "disconnected");

    const buildPatch = (): Record<string, unknown> => {
      const patch: Record<string, unknown> = {
        auth_mode: input.authMode,
        status: input.status,
        sync_state: resolvedSyncState,
      };
      if (input.externalUserId !== undefined) patch.external_user_id = input.externalUserId;
      if (input.usernameOrUrl !== undefined) patch.username_or_url = input.usernameOrUrl;
      if (input.cursorOrEtag !== undefined) patch.cursor_or_etag = input.cursorOrEtag;
      if (input.lastIncrementalSyncAt !== undefined) patch.last_incremental_sync_at = input.lastIncrementalSyncAt;
      if (input.scopes !== undefined) patch.scopes = input.scopes;
      if (input.metadata !== undefined) patch.metadata = input.metadata;
      if (input.lastSyncedAt !== undefined) patch.last_synced_at = input.lastSyncedAt;
      if (input.lastError !== undefined) patch.last_error = input.lastError;
      return patch;
    };

    const existing = await this.getConnectedAccountByProvider(userId, input.provider);
    if (existing) {
      // Sparse column update preserves omitted fields while still honoring explicit null, [], and {}.
      const data = must(
        await this.admin
          .from("connected_accounts")
          .update(buildPatch())
          .eq("id", existing.id)
          .eq("user_id", userId)
          .select("*")
          .single(),
      );
      return this.mapAccount(data);
    }

    const insertRes = await this.admin
      .from("connected_accounts")
      .insert({
        user_id: userId,
        provider: input.provider,
        external_user_id: input.externalUserId ?? null,
        username_or_url: input.usernameOrUrl ?? null,
        auth_mode: input.authMode,
        status: input.status,
        sync_state: resolvedSyncState,
        ...(input.cursorOrEtag !== undefined ? { cursor_or_etag: input.cursorOrEtag } : {}),
        ...(input.lastIncrementalSyncAt !== undefined
          ? { last_incremental_sync_at: input.lastIncrementalSyncAt }
          : {}),
        scopes: input.scopes ?? [],
        metadata: input.metadata ?? {},
        last_synced_at: input.lastSyncedAt ?? null,
        last_error: input.lastError ?? null,
      })
      .select("*")
      .single();

    if (insertRes.error && (insertRes.error as { code?: string }).code === "23505") {
      const raced = await this.getConnectedAccountByProvider(userId, input.provider);
      if (raced) {
        const data = must(
          await this.admin
            .from("connected_accounts")
            .update(buildPatch())
            .eq("id", raced.id)
            .eq("user_id", userId)
            .select("*")
            .single(),
        );
        return this.mapAccount(data);
      }
    }

    return this.mapAccount(must(insertRes));
  }

  async deleteConnectedAccount(userId: string, accountId: string): Promise<void> {
    must(await this.admin.from("connected_accounts").delete().eq("id", accountId).eq("user_id", userId));
  }

  async saveEncryptedCredential(
    userId: string,
    connectedAccountId: string,
    payload: { ciphertext: string; iv: string; authTag: string; tokenType?: string; expiresAt?: string | null },
  ): Promise<void> {
    must(
      await this.admin.from("encrypted_credentials").upsert(
        {
          user_id: userId,
          connected_account_id: connectedAccountId,
          ciphertext: payload.ciphertext,
          iv: payload.iv,
          auth_tag: payload.authTag,
          token_type: payload.tokenType ?? "Bearer",
          expires_at: payload.expiresAt ?? null,
        },
        { onConflict: "connected_account_id" },
      ),
    );
  }

  async getEncryptedCredential(userId: string, connectedAccountId: string): Promise<EncryptedCredentialRecord | null> {
    const { data, error } = await this.admin
      .from("encrypted_credentials")
      .select("*")
      .eq("connected_account_id", connectedAccountId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      id: String(data.id),
      connectedAccountId: String(data.connected_account_id),
      userId: String(data.user_id),
      ciphertext: String(data.ciphertext),
      iv: String(data.iv),
      authTag: String(data.auth_tag),
      tokenType: String(data.token_type ?? "Bearer"),
      expiresAt: (data.expires_at as string | null) ?? null,
    };
  }

  async deleteEncryptedCredential(userId: string, connectedAccountId: string): Promise<void> {
    must(
      await this.admin
        .from("encrypted_credentials")
        .delete()
        .eq("connected_account_id", connectedAccountId)
        .eq("user_id", userId),
    );
  }

  private mapSyncJob(r: Record<string, unknown>): SyncJobRecord {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      connectedAccountId: String(r.connected_account_id),
      provider: r.provider as PlatformProvider,
      idempotencyKey: String(r.idempotency_key),
      status: r.status as SyncJobRecord["status"],
      attemptCount: Number(r.attempt_count),
      nextRetryAt: (r.next_retry_at as string | null) ?? null,
      startedAt: (r.started_at as string | null) ?? null,
      finishedAt: (r.finished_at as string | null) ?? null,
      recordsSynced: Number(r.records_synced),
      errorMessage: (r.error_message as string | null) ?? null,
      createdAt: String(r.created_at),
    };
  }

  async createSyncJob(
    userId: string,
    input: { connectedAccountId: string; provider: PlatformProvider; idempotencyKey: string },
  ): Promise<SyncJobRecord> {
    const { data: existing } = await this.admin
      .from("sync_jobs")
      .select("*")
      .eq("idempotency_key", input.idempotencyKey)
      .maybeSingle();
    if (existing) return this.mapSyncJob(existing);

    const data = must(
      await this.admin
        .from("sync_jobs")
        .insert({
          user_id: userId,
          connected_account_id: input.connectedAccountId,
          provider: input.provider,
          idempotency_key: input.idempotencyKey,
        })
        .select("*")
        .single(),
    );
    return this.mapSyncJob(data);
  }

  async getSyncJob(userId: string, jobId: string): Promise<SyncJobRecord | null> {
    const { data, error } = await this.admin
      .from("sync_jobs")
      .select("*")
      .eq("id", jobId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapSyncJob(data) : null;
  }

  async listSyncJobs(userId: string, limit = 20): Promise<SyncJobRecord[]> {
    const rows = must(
      await this.admin
        .from("sync_jobs")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit),
    );
    return rows.map((r) => this.mapSyncJob(r));
  }

  async claimNextDueSyncJob(): Promise<SyncJobRecord | null> {
    const now = new Date().toISOString();
    const { data, error } = await this.admin
      .from("sync_jobs")
      .select("*")
      .eq("status", "queued")
      .or(`next_retry_at.is.null,next_retry_at.lte.${now}`)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;

    const { data: claimed } = await this.admin
      .from("sync_jobs")
      .update({ status: "running", started_at: now })
      .eq("id", data.id)
      .eq("status", "queued")
      .select("*")
      .maybeSingle();
    return claimed ? this.mapSyncJob(claimed) : null;
  }

  async updateSyncJob(
    jobId: string,
    patch: Partial<Pick<SyncJobRecord, "status" | "attemptCount" | "nextRetryAt" | "startedAt" | "finishedAt" | "recordsSynced" | "errorMessage">>,
  ): Promise<void> {
    const payload: Record<string, unknown> = {};
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.attemptCount !== undefined) payload.attempt_count = patch.attemptCount;
    if (patch.nextRetryAt !== undefined) payload.next_retry_at = patch.nextRetryAt;
    if (patch.startedAt !== undefined) payload.started_at = patch.startedAt;
    if (patch.finishedAt !== undefined) payload.finished_at = patch.finishedAt;
    if (patch.recordsSynced !== undefined) payload.records_synced = patch.recordsSynced;
    if (patch.errorMessage !== undefined) payload.error_message = patch.errorMessage;
    must(await this.admin.from("sync_jobs").update(payload).eq("id", jobId));
  }

  async getCareerProfile(userId: string): Promise<CareerProfileRecord> {
    await this.ensureUserScaffold(userId);
    const r = must(await this.admin.from("career_profiles").select("*").eq("user_id", userId).single());
    return {
      id: String(r.id),
      userId: String(r.user_id),
      summary: (r.summary as string | null) ?? null,
      languages: Array.isArray(r.languages)
        ? (r.languages as Array<{ name: string; proficiency?: string | null }>)
        : [],
      readinessScore: Number(r.readiness_score),
      readinessBreakdown: (r.readiness_breakdown as ReadinessResult) ?? {},
      lastComputedAt: (r.last_computed_at as string | null) ?? null,
    };
  }

  async updateCareerProfile(
    userId: string,
    patch: { summary?: string | null; languages?: Array<{ name: string; proficiency?: string | null }>; readinessScore?: number; readinessBreakdown?: ReadinessResult; lastComputedAt?: string },
  ): Promise<CareerProfileRecord> {
    const payload: Record<string, unknown> = {};
    if (patch.summary !== undefined) payload.summary = patch.summary;
    if (patch.languages !== undefined) payload.languages = patch.languages;
    if (patch.readinessScore !== undefined) payload.readiness_score = patch.readinessScore;
    if (patch.readinessBreakdown !== undefined) payload.readiness_breakdown = patch.readinessBreakdown;
    if (patch.lastComputedAt !== undefined) payload.last_computed_at = patch.lastComputedAt;
    must(await this.admin.from("career_profiles").update(payload).eq("user_id", userId));
    return this.getCareerProfile(userId);
  }

  async listExperiences(userId: string): Promise<ExperienceRecord[]> {
    const rows = must(
      await this.admin.from("experiences").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    );
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      company: String(r.company),
      location: (r.location as string | null) ?? null,
      startDate: String(r.start_date),
      endDate: (r.end_date as string | null) ?? null,
      isCurrent: Boolean(r.is_current),
      description: String(r.description),
      provenance: r.provenance as ProvenanceType,
      userApproved: Boolean(r.user_approved),
      conflictFlagged: Boolean(r.conflict_flagged),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async createExperience(userId: string, input: Omit<ExperienceRecord, "id" | "userId" | "createdAt" | "updatedAt">): Promise<ExperienceRecord> {
    const r = must(
      await this.admin
        .from("experiences")
        .insert({
          user_id: userId,
          title: input.title,
          company: input.company,
          location: input.location,
          start_date: input.startDate,
          end_date: input.endDate,
          is_current: input.isCurrent,
          description: input.description,
          provenance: input.provenance,
          user_approved: input.userApproved,
          conflict_flagged: input.conflictFlagged,
        })
        .select("*")
        .single(),
    );
    return (await this.listExperiences(userId)).find((e) => e.id === String(r.id))!;
  }

  async updateExperience(userId: string, id: string, patch: Partial<ExperienceRecord>): Promise<ExperienceRecord | null> {
    const payload: Record<string, unknown> = {};
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.company !== undefined) payload.company = patch.company;
    if (patch.location !== undefined) payload.location = patch.location;
    if (patch.startDate !== undefined) payload.start_date = patch.startDate;
    if (patch.endDate !== undefined) payload.end_date = patch.endDate;
    if (patch.isCurrent !== undefined) payload.is_current = patch.isCurrent;
    if (patch.description !== undefined) payload.description = patch.description;
    if (patch.userApproved !== undefined) payload.user_approved = patch.userApproved;
    if (patch.conflictFlagged !== undefined) payload.conflict_flagged = patch.conflictFlagged;

    const { data, error } = await this.admin
      .from("experiences")
      .update(payload)
      .eq("id", id)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return (await this.listExperiences(userId)).find((e) => e.id === id) ?? null;
  }

  async deleteExperience(userId: string, id: string): Promise<boolean> {
    const { data, error } = await this.admin.from("experiences").delete().eq("id", id).eq("user_id", userId).select("id");
    if (error) throw new Error(error.message);
    return (data?.length ?? 0) > 0;
  }

  async listEducation(userId: string): Promise<EducationRecord[]> {
    const rows = must(await this.admin.from("education").select("*").eq("user_id", userId).order("created_at", { ascending: false }));
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      institution: String(r.institution),
      degree: String(r.degree),
      fieldOfStudy: (r.field_of_study as string | null) ?? null,
      startYear: r.start_year != null ? Number(r.start_year) : null,
      endYear: r.end_year != null ? Number(r.end_year) : null,
      grade: (r.grade as string | null) ?? null,
      provenance: r.provenance as ProvenanceType,
      userApproved: Boolean(r.user_approved),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async createEducation(userId: string, input: Omit<EducationRecord, "id" | "userId" | "createdAt" | "updatedAt">): Promise<EducationRecord> {
    const r = must(
      await this.admin
        .from("education")
        .insert({
          user_id: userId,
          institution: input.institution,
          degree: input.degree,
          field_of_study: input.fieldOfStudy,
          start_year: input.startYear,
          end_year: input.endYear,
          grade: input.grade,
          provenance: input.provenance,
          user_approved: input.userApproved,
        })
        .select("id")
        .single(),
    );
    return (await this.listEducation(userId)).find((e) => e.id === String(r.id))!;
  }

  async deleteEducation(userId: string, id: string): Promise<boolean> {
    const { data, error } = await this.admin.from("education").delete().eq("id", id).eq("user_id", userId).select("id");
    if (error) throw new Error(error.message);
    return (data?.length ?? 0) > 0;
  }

  async listUserSkills(userId: string): Promise<UserSkillRecord[]> {
    const rows = must(
      await this.admin
        .from("user_skills")
        .select("id, user_id, skill_id, level, evidence_count, provenance, user_approved, skills(name, category)")
        .eq("user_id", userId)
        .order("evidence_count", { ascending: false }),
    );
    return rows.map((r) => {
      const skill = (r.skills as unknown as { name: string; category: string } | null) ?? { name: "Unknown", category: "general" };
      return {
        id: String(r.id),
        userId: String(r.user_id),
        skillId: String(r.skill_id),
        name: skill.name,
        category: skill.category,
        level: r.level as SkillLevel,
        evidenceCount: Number(r.evidence_count),
        provenance: r.provenance as ProvenanceType,
        userApproved: Boolean(r.user_approved),
      };
    });
  }

  async upsertUserSkill(
    userId: string,
    input: { name: string; category?: string; level: SkillLevel; evidenceCount?: number; provenance: ProvenanceType; userApproved?: boolean },
  ): Promise<UserSkillRecord> {
    const cleanName = input.name.trim();
    const { data: existingSkill } = await this.admin.from("skills").select("*").ilike("name", cleanName).maybeSingle();
    let skillId = existingSkill?.id as string | undefined;
    if (!skillId) {
      const created = must(
        await this.admin
          .from("skills")
          .insert({ name: cleanName, category: input.category ?? "general" })
          .select("id")
          .single(),
      );
      skillId = String(created.id);
    }

    must(
      await this.admin.from("user_skills").upsert(
        {
          user_id: userId,
          skill_id: skillId,
          level: input.level,
          evidence_count: input.evidenceCount ?? 1,
          provenance: input.provenance,
          user_approved: input.userApproved ?? true,
        },
        { onConflict: "user_id,skill_id" },
      ),
    );
    return (await this.listUserSkills(userId)).find((s) => s.skillId === skillId)!;
  }

  async deleteUserSkill(userId: string, userSkillId: string): Promise<boolean> {
    const { data, error } = await this.admin.from("user_skills").delete().eq("id", userSkillId).eq("user_id", userId).select("id");
    if (error) throw new Error(error.message);
    return (data?.length ?? 0) > 0;
  }

  private mapProject(r: Record<string, unknown>): ProjectRecord {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      description: String(r.description),
      techStack: (r.tech_stack as string[]) ?? [],
      repoUrl: (r.repo_url as string | null) ?? null,
      liveUrl: (r.live_url as string | null) ?? null,
      stars: Number(r.stars),
      externalId: (r.external_id as string | null) ?? null,
      provenance: r.provenance as ProvenanceType,
      userApproved: Boolean(r.user_approved),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async listProjects(userId: string): Promise<ProjectRecord[]> {
    const rows = must(
      await this.admin.from("projects").select("*").eq("user_id", userId).order("stars", { ascending: false }),
    );
    return rows.map((r) => this.mapProject(r));
  }

  async upsertProjectByExternalId(
    userId: string,
    input: Omit<ProjectRecord, "id" | "userId" | "createdAt" | "updatedAt">,
  ): Promise<{ record: ProjectRecord; created: boolean }> {
    if (input.externalId) {
      const { data: existing } = await this.admin
        .from("projects")
        .select("*")
        .eq("user_id", userId)
        .eq("external_id", input.externalId)
        .maybeSingle();
      if (existing) {
        const updated = must(
          await this.admin
            .from("projects")
            .update({
              title: input.title,
              description: input.description,
              tech_stack: input.techStack,
              repo_url: input.repoUrl,
              live_url: input.liveUrl,
              stars: input.stars,
            })
            .eq("id", existing.id)
            .select("*")
            .single(),
        );
        return { record: this.mapProject(updated), created: false };
      }
    }
    const created = await this.createProject(userId, input);
    return { record: created, created: true };
  }

  async createProject(userId: string, input: Omit<ProjectRecord, "id" | "userId" | "createdAt" | "updatedAt">): Promise<ProjectRecord> {
    const r = must(
      await this.admin
        .from("projects")
        .insert({
          user_id: userId,
          title: input.title,
          description: input.description,
          tech_stack: input.techStack,
          repo_url: input.repoUrl,
          live_url: input.liveUrl,
          stars: input.stars,
          external_id: input.externalId,
          provenance: input.provenance,
          user_approved: input.userApproved,
        })
        .select("*")
        .single(),
    );
    return this.mapProject(r);
  }

  async updateProject(userId: string, id: string, patch: Partial<ProjectRecord>): Promise<ProjectRecord | null> {
    const payload: Record<string, unknown> = {};
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.description !== undefined) payload.description = patch.description;
    if (patch.techStack !== undefined) payload.tech_stack = patch.techStack;
    if (patch.repoUrl !== undefined) payload.repo_url = patch.repoUrl;
    if (patch.liveUrl !== undefined) payload.live_url = patch.liveUrl;
    if (patch.stars !== undefined) payload.stars = patch.stars;
    if (patch.userApproved !== undefined) payload.user_approved = patch.userApproved;

    const { data, error } = await this.admin
      .from("projects")
      .update(payload)
      .eq("id", id)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapProject(data) : null;
  }

  async deleteProject(userId: string, id: string): Promise<boolean> {
    const { data, error } = await this.admin.from("projects").delete().eq("id", id).eq("user_id", userId).select("id");
    if (error) throw new Error(error.message);
    return (data?.length ?? 0) > 0;
  }

  async listCodingStats(userId: string): Promise<CodingStatRecord[]> {
    const rows = must(await this.admin.from("coding_stats").select("*").eq("user_id", userId));
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      provider: r.provider as PlatformProvider,
      handle: String(r.handle),
      metrics: (r.metrics as Record<string, unknown>) ?? {},
      fetchedAt: String(r.fetched_at),
    }));
  }

  async upsertCodingStat(userId: string, input: { provider: PlatformProvider; handle: string; metrics: Record<string, unknown> }): Promise<CodingStatRecord> {
    const r = must(
      await this.admin
        .from("coding_stats")
        .upsert(
          {
            user_id: userId,
            provider: input.provider,
            handle: input.handle,
            metrics: input.metrics,
            fetched_at: new Date().toISOString(),
          },
          { onConflict: "user_id,provider" },
        )
        .select("*")
        .single(),
    );
    return {
      id: String(r.id),
      userId: String(r.user_id),
      provider: r.provider as PlatformProvider,
      handle: String(r.handle),
      metrics: (r.metrics as Record<string, unknown>) ?? {},
      fetchedAt: String(r.fetched_at),
    };
  }

  async listAchievements(userId: string): Promise<AchievementRecord[]> {
    const rows = must(await this.admin.from("achievements").select("*").eq("user_id", userId).order("created_at", { ascending: false }));
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      issuerOrEvent: (r.issuer_or_event as string | null) ?? null,
      type: r.type as AchievementRecord["type"],
      awardedAt: (r.awarded_at as string | null) ?? null,
      credentialUrl: (r.credential_url as string | null) ?? null,
      provenance: r.provenance as ProvenanceType,
      userApproved: Boolean(r.user_approved),
      createdAt: String(r.created_at),
    }));
  }

  async createAchievement(userId: string, input: Omit<AchievementRecord, "id" | "userId" | "createdAt">): Promise<AchievementRecord> {
    const r = must(
      await this.admin
        .from("achievements")
        .insert({
          user_id: userId,
          title: input.title,
          issuer_or_event: input.issuerOrEvent,
          type: input.type,
          awarded_at: input.awardedAt,
          credential_url: input.credentialUrl,
          provenance: input.provenance,
          user_approved: input.userApproved,
        })
        .select("*")
        .single(),
    );
    return (await this.listAchievements(userId)).find((a) => a.id === String(r.id))!;
  }

  async deleteAchievement(userId: string, id: string): Promise<boolean> {
    const { data, error } = await this.admin.from("achievements").delete().eq("id", id).eq("user_id", userId).select("id");
    if (error) throw new Error(error.message);
    return (data?.length ?? 0) > 0;
  }

  async listEvidenceSources(userId: string): Promise<EvidenceSourceRecord[]> {
    const rows = must(await this.admin.from("evidence_sources").select("*").eq("user_id", userId).order("collected_at", { ascending: false }));
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      entityType: String(r.entity_type),
      entityId: String(r.entity_id),
      provider: String(r.provider),
      externalRecordId: (r.external_record_id as string | null) ?? null,
      sourceUrl: (r.source_url as string | null) ?? null,
      collectedAt: String(r.collected_at),
      lastVerifiedAt: (r.last_verified_at as string | null) ?? null,
      confidenceStatus: r.confidence_status as EvidenceSourceRecord["confidenceStatus"],
      userApproved: Boolean(r.user_approved),
    }));
  }

  async upsertEvidenceSource(userId: string, input: Omit<EvidenceSourceRecord, "id" | "userId">): Promise<EvidenceSourceRecord> {
    const { data: existing } = await this.admin
      .from("evidence_sources")
      .select("id")
      .eq("user_id", userId)
      .eq("entity_type", input.entityType)
      .eq("entity_id", input.entityId)
      .eq("provider", input.provider)
      .maybeSingle();

    if (existing) {
      const r = must(
        await this.admin
          .from("evidence_sources")
          .update({
            external_record_id: input.externalRecordId,
            source_url: input.sourceUrl,
            last_verified_at: input.lastVerifiedAt,
            confidence_status: input.confidenceStatus,
            user_approved: input.userApproved,
          })
          .eq("id", existing.id)
          .select("*")
          .single(),
      );
      return (await this.listEvidenceSources(userId)).find((e) => e.id === String(r.id))!;
    }

    const r = must(
      await this.admin
        .from("evidence_sources")
        .insert({
          user_id: userId,
          entity_type: input.entityType,
          entity_id: input.entityId,
          provider: input.provider,
          external_record_id: input.externalRecordId,
          source_url: input.sourceUrl,
          collected_at: input.collectedAt,
          last_verified_at: input.lastVerifiedAt,
          confidence_status: input.confidenceStatus,
          user_approved: input.userApproved,
        })
        .select("*")
        .single(),
    );
    return (await this.listEvidenceSources(userId)).find((e) => e.id === String(r.id))!;
  }

  async listResumes(userId: string): Promise<ResumeRecord[]> {
    const rows = must(await this.admin.from("resumes").select("*").eq("user_id", userId).order("updated_at", { ascending: false }));
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      targetRole: String(r.target_role),
      activeVersionId: (r.active_version_id as string | null) ?? null,
      sectionOrder: (r.section_order as string[]) ?? [],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async getResume(userId: string, resumeId: string): Promise<ResumeRecord | null> {
    return (await this.listResumes(userId)).find((r) => r.id === resumeId) ?? null;
  }

  async createResume(userId: string, input: { title: string; targetRole: string; sectionOrder: string[] }): Promise<ResumeRecord> {
    const r = must(
      await this.admin
        .from("resumes")
        .insert({ user_id: userId, title: input.title, target_role: input.targetRole, section_order: input.sectionOrder })
        .select("*")
        .single(),
    );
    return (await this.getResume(userId, String(r.id)))!;
  }

  async updateResume(
    userId: string,
    resumeId: string,
    patch: Partial<Pick<ResumeRecord, "title" | "targetRole" | "activeVersionId" | "sectionOrder">>,
  ): Promise<ResumeRecord | null> {
    const payload: Record<string, unknown> = {};
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.targetRole !== undefined) payload.target_role = patch.targetRole;
    if (patch.activeVersionId !== undefined) payload.active_version_id = patch.activeVersionId;
    if (patch.sectionOrder !== undefined) payload.section_order = patch.sectionOrder;

    const { data, error } = await this.admin.from("resumes").update(payload).eq("id", resumeId).eq("user_id", userId).select("id").maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.getResume(userId, resumeId) : null;
  }

  async deleteResume(userId: string, resumeId: string): Promise<boolean> {
    const { data, error } = await this.admin
      .from("resumes")
      .delete()
      .eq("id", resumeId)
      .eq("user_id", userId)
      .select("id");
    if (error) throw new Error(error.message);
    return (data?.length ?? 0) > 0;
  }

  async listResumeVersions(userId: string, resumeId: string): Promise<ResumeVersionRecord[]> {
    const rows = must(
      await this.admin
        .from("resume_versions")
        .select("*")
        .eq("resume_id", resumeId)
        .eq("user_id", userId)
        .order("version_number", { ascending: false }),
    );
    return rows.map((r) => ({
      id: String(r.id),
      resumeId: String(r.resume_id),
      userId: String(r.user_id),
      versionNumber: Number(r.version_number),
      targetRole: String(r.target_role),
      changeSummary: String(r.change_summary),
      approvalState: r.approval_state as ResumeVersionRecord["approvalState"],
      content: r.content as ResumeContent,
      pdfStoragePath: (r.pdf_storage_path as string | null) ?? null,
      createdAt: String(r.created_at),
    }));
  }

  async getResumeVersion(userId: string, versionId: string): Promise<ResumeVersionRecord | null> {
    const { data, error } = await this.admin
      .from("resume_versions")
      .select("*")
      .eq("id", versionId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      id: String(data.id),
      resumeId: String(data.resume_id),
      userId: String(data.user_id),
      versionNumber: Number(data.version_number),
      targetRole: String(data.target_role),
      changeSummary: String(data.change_summary),
      approvalState: data.approval_state as ResumeVersionRecord["approvalState"],
      content: data.content as ResumeContent,
      pdfStoragePath: (data.pdf_storage_path as string | null) ?? null,
      createdAt: String(data.created_at),
    };
  }

  async createResumeVersion(userId: string, input: Omit<ResumeVersionRecord, "id" | "userId" | "createdAt">): Promise<ResumeVersionRecord> {
    const r = must(
      await this.admin
        .from("resume_versions")
        .insert({
          resume_id: input.resumeId,
          user_id: userId,
          version_number: input.versionNumber,
          target_role: input.targetRole,
          change_summary: input.changeSummary,
          approval_state: input.approvalState,
          content: input.content,
          pdf_storage_path: input.pdfStoragePath,
        })
        .select("*")
        .single(),
    );
    return (await this.getResumeVersion(userId, String(r.id)))!;
  }

  async listResumeSuggestions(userId: string, resumeId?: string): Promise<ResumeSuggestionRecord[]> {
    let query = this.admin.from("resume_suggestions").select("*").eq("user_id", userId).order("created_at", { ascending: false });
    if (resumeId) query = query.eq("resume_id", resumeId);
    const rows = must(await query);
    return rows.map((r) => ({
      id: String(r.id),
      resumeId: String(r.resume_id),
      userId: String(r.user_id),
      evidenceSourceId: (r.evidence_source_id as string | null) ?? null,
      section: String(r.section),
      title: String(r.title),
      sourceLabel: String(r.source_label),
      proposedContent: (r.proposed_content as Record<string, unknown>) ?? {},
      status: r.status as ResumeSuggestionRecord["status"],
      createdAt: String(r.created_at),
    }));
  }

  async createResumeSuggestion(userId: string, input: Omit<ResumeSuggestionRecord, "id" | "userId" | "createdAt">): Promise<ResumeSuggestionRecord> {
    const r = must(
      await this.admin
        .from("resume_suggestions")
        .insert({
          resume_id: input.resumeId,
          user_id: userId,
          evidence_source_id: input.evidenceSourceId,
          section: input.section,
          title: input.title,
          source_label: input.sourceLabel,
          proposed_content: input.proposedContent,
          status: input.status,
        })
        .select("*")
        .single(),
    );
    return (await this.getResumeSuggestion(userId, String(r.id)))!;
  }

  async getResumeSuggestion(userId: string, suggestionId: string): Promise<ResumeSuggestionRecord | null> {
    return (await this.listResumeSuggestions(userId)).find((s) => s.id === suggestionId) ?? null;
  }

  async updateResumeSuggestionStatus(
    userId: string,
    suggestionId: string,
    status: ResumeSuggestionRecord["status"],
  ): Promise<ResumeSuggestionRecord | null> {
    const { data, error } = await this.admin
      .from("resume_suggestions")
      .update({ status })
      .eq("id", suggestionId)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.getResumeSuggestion(userId, suggestionId) : null;
  }

  async createAtsAnalysis(userId: string, input: Omit<AtsAnalysisRecord, "id" | "userId" | "createdAt">): Promise<AtsAnalysisRecord> {
    const r = must(
      await this.admin
        .from("ats_analyses")
        .insert({
          user_id: userId,
          resume_version_id: input.resumeVersionId,
          job_title: input.jobTitle,
          job_description: input.jobDescription,
          overall_score: input.overallScore,
          result: input.result,
        })
        .select("*")
        .single(),
    );
    return (await this.getAtsAnalysis(userId, String(r.id)))!;
  }

  async listAtsAnalyses(userId: string): Promise<AtsAnalysisRecord[]> {
    const rows = must(await this.admin.from("ats_analyses").select("*").eq("user_id", userId).order("created_at", { ascending: false }));
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      resumeVersionId: (r.resume_version_id as string | null) ?? null,
      jobTitle: (r.job_title as string | null) ?? null,
      jobDescription: String(r.job_description),
      overallScore: Number(r.overall_score),
      result: r.result as AtsAnalysisResult,
      createdAt: String(r.created_at),
    }));
  }

  async getAtsAnalysis(userId: string, id: string): Promise<AtsAnalysisRecord | null> {
    return (await this.listAtsAnalyses(userId)).find((a) => a.id === id) ?? null;
  }

  private mapJobListingRow(r: Record<string, unknown>): JobListingRecord {
    const requiredSkills = (r.required_skills as string[]) ?? [];
    const parsedReqs = (r.requirements as string[] | undefined) ?? [];
    const sourceType = r.source_type === "user_submitted" ? "user_submitted" : "authorized_api";
    const remoteType = (r.remote_type as JobRemoteType | undefined) ?? (r.work_mode as JobRemoteType) ?? "unknown";
    const source =
      (r.source_provider as JobProviderSource | undefined) ??
      (sourceType === "user_submitted" ? "user_submitted" : "remotive");
    return {
      id: String(r.id),
      userId: (r.user_id as string | null) ?? null,
      sourceType,
      externalId: (r.external_id as string | null | undefined) ?? null,
      title: String(r.title),
      company: String(r.company),
      location: String(r.location),
      remoteType,
      workMode: r.work_mode as JobListingRecord["workMode"],
      employmentType: r.employment_type as JobListingRecord["employmentType"],
      requiredSkills,
      requirements: parsedReqs.length > 0 ? parsedReqs : requiredSkills,
      description: String(r.description),
      salaryMin: typeof r.salary_min === "number" ? r.salary_min : r.salary_min != null ? Number(r.salary_min) : null,
      salaryMax: typeof r.salary_max === "number" ? r.salary_max : r.salary_max != null ? Number(r.salary_max) : null,
      currency: (r.currency as string | null | undefined) ?? null,
      postedAt: (r.posted_at as string | null | undefined) ?? String(r.created_at),
      expiresAt: (r.expires_at as string | null | undefined) ?? null,
      source,
      sourceUrl: (r.source_url as string | null | undefined) ?? ((r.apply_url as string | null) ?? null),
      applyUrl: (r.apply_url as string | null) ?? null,
      isVerified: Boolean(r.is_verified),
      lastFetchedAt: (r.last_fetched_at as string | null | undefined) ?? null,
      createdAt: String(r.created_at),
    };
  }

  async listJobs(
    userId: string,
    filters?: JobListingFilterInput,
  ): Promise<JobListingRecord[]> {
    const rows = must(
      await this.admin
        .from("job_listings")
        .select("*")
        .neq("source_type", "dev_sample")
        .or(`user_id.is.null,user_id.eq.${userId}`)
        .order("created_at", { ascending: false }),
    );
    return rows
      .map((r) => this.mapJobListingRow(r as Record<string, unknown>))
      .sort((a, b) => Date.parse(b.postedAt ?? b.createdAt) - Date.parse(a.postedAt ?? a.createdAt))
      .filter((job) => matchesJobFilters(job, filters));
  }

  async getJob(userId: string, jobId: string): Promise<JobListingRecord | null> {
    const { data, error } = await this.admin
      .from("job_listings")
      .select("*")
      .eq("id", jobId)
      .neq("source_type", "dev_sample")
      .or(`user_id.is.null,user_id.eq.${userId}`)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapJobListingRow(data as Record<string, unknown>) : null;
  }

  async createSubmittedJob(
    userId: string,
    input: CreateSubmittedJobInput,
  ): Promise<JobListingRecord> {
    const now = new Date().toISOString();
    const extendedPayload = {
      user_id: userId,
      source_type: "user_submitted",
      title: input.title,
      company: input.company,
      location: input.location,
      remote_type: input.workMode,
      work_mode: input.workMode,
      employment_type: input.employmentType,
      required_skills: input.requiredSkills,
      requirements: input.requiredSkills,
      description: input.description,
      salary_min: input.salaryMin ?? null,
      salary_max: input.salaryMax ?? null,
      currency: input.currency ?? null,
      posted_at: now,
      source_provider: "user_submitted",
      source_url: input.applyUrl ?? null,
      apply_url: input.applyUrl ?? null,
      is_verified: false,
      last_fetched_at: now,
    };

    const attempt = await this.admin.from("job_listings").insert(extendedPayload).select("*").single();
    if (!attempt.error && attempt.data) {
      return this.mapJobListingRow(attempt.data as Record<string, unknown>);
    }

    // Fallback for pre-0005 schema environments before migration 0005 is applied.
    const r = must(
      await this.admin
        .from("job_listings")
        .insert({
          user_id: userId,
          source_type: "user_submitted",
          title: input.title,
          company: input.company,
          location: input.location,
          work_mode: input.workMode,
          employment_type: input.employmentType,
          required_skills: input.requiredSkills,
          description: input.description,
          apply_url: input.applyUrl ?? null,
        })
        .select("*")
        .single(),
    );
    return this.mapJobListingRow(r as Record<string, unknown>);
  }

  async upsertAggregatedJobs(jobs: UpsertAggregatedJobInput[]): Promise<number> {
    const valid = jobs.filter((job) => Boolean(job.externalId));
    if (valid.length === 0) return 0;
    const now = new Date().toISOString();
    const rows = valid.map((job) => ({
      user_id: null,
      source_type: "authorized_api",
      external_id: job.externalId,
      title: job.title,
      company: job.company,
      location: job.location,
      remote_type: job.remoteType,
      work_mode: job.workMode,
      employment_type: job.employmentType,
      required_skills: job.requiredSkills,
      requirements: job.requirements.length > 0 ? job.requirements : job.requiredSkills,
      description: job.description,
      salary_min: job.salaryMin,
      salary_max: job.salaryMax,
      currency: job.currency,
      posted_at: job.postedAt ?? now,
      expires_at: job.expiresAt,
      source_provider: job.source,
      source_url: job.sourceUrl,
      apply_url: job.applyUrl,
      is_verified: job.isVerified,
      last_fetched_at: job.lastFetchedAt ?? now,
    }));

    const res = await this.admin
      .from("job_listings")
      .upsert(rows, { onConflict: "source_provider,external_id" });
    if (!res.error) {
      return rows.length;
    }

    // Only tolerate missing-column / schema-cache errors on pre-0005 databases; surface real conflict/constraint errors.
    if (res.error.message.includes("column") || res.error.message.includes("PGRST204")) {
      return 0;
    }
    throw new Error(res.error.message);
  }

  async purgeExpiredJobs(isoCutoff: string = new Date().toISOString()): Promise<number> {
    const res = await this.admin
      .from("job_listings")
      .delete({ count: "exact" })
      .eq("source_type", "authorized_api")
      .lte("expires_at", isoCutoff);
    if (res.error) {
      if (res.error.message.includes("expires_at")) return 0;
      throw new Error(res.error.message);
    }
    return res.count ?? 0;
  }

  async listSavedJobIds(userId: string): Promise<string[]> {
    const rows = must(await this.admin.from("saved_jobs").select("job_listing_id").eq("user_id", userId));
    return rows.map((r) => String(r.job_listing_id));
  }

  async saveJob(userId: string, jobId: string): Promise<void> {
    must(await this.admin.from("saved_jobs").upsert({ user_id: userId, job_listing_id: jobId }, { onConflict: "user_id,job_listing_id" }));
  }

  async unsaveJob(userId: string, jobId: string): Promise<void> {
    must(await this.admin.from("saved_jobs").delete().eq("user_id", userId).eq("job_listing_id", jobId));
  }

  async listRoadmaps(userId: string): Promise<CareerRoadmapRecord[]> {
    const maps = must(await this.admin.from("career_roadmaps").select("*").eq("user_id", userId).order("created_at", { ascending: false }));
    const result: CareerRoadmapRecord[] = [];
    for (const m of maps) {
      const tasks = must(
        await this.admin
          .from("roadmap_tasks")
          .select("*")
          .eq("roadmap_id", m.id)
          .eq("user_id", userId)
          .order("sort_order", { ascending: true }),
      );
      result.push({
        id: String(m.id),
        userId: String(m.user_id),
        targetRole: String(m.target_role),
        planType: m.plan_type as CareerRoadmapRecord["planType"],
        title: String(m.title),
        createdAt: String(m.created_at),
        tasks: tasks.map((t) => ({
          id: String(t.id),
          roadmapId: String(t.roadmap_id),
          userId: String(t.user_id),
          sortOrder: Number(t.sort_order),
          title: String(t.title),
          description: String(t.description),
          evidenceGoal: (t.evidence_goal as string | null) ?? null,
          completed: Boolean(t.completed),
        })),
      });
    }
    return result;
  }

  async createRoadmap(
    userId: string,
    input: {
      targetRole: string;
      planType: CareerRoadmapRecord["planType"];
      title: string;
      tasks: Array<{ sortOrder: number; title: string; description: string; evidenceGoal?: string | null }>;
    },
  ): Promise<CareerRoadmapRecord> {
    const m = must(
      await this.admin
        .from("career_roadmaps")
        .insert({ user_id: userId, target_role: input.targetRole, plan_type: input.planType, title: input.title })
        .select("*")
        .single(),
    );
    if (input.tasks.length > 0) {
      must(
        await this.admin.from("roadmap_tasks").insert(
          input.tasks.map((t) => ({
            roadmap_id: m.id,
            user_id: userId,
            sort_order: t.sortOrder,
            title: t.title,
            description: t.description,
            evidence_goal: t.evidenceGoal ?? null,
          })),
        ),
      );
    }
    return (await this.listRoadmaps(userId)).find((r) => r.id === String(m.id))!;
  }

  async toggleRoadmapTask(userId: string, taskId: string, completed: boolean): Promise<boolean> {
    const { data, error } = await this.admin
      .from("roadmap_tasks")
      .update({ completed })
      .eq("id", taskId)
      .eq("user_id", userId)
      .select("id");
    if (error) throw new Error(error.message);
    return (data?.length ?? 0) > 0;
  }

  async listAiConversations(userId: string): Promise<AiConversationRecord[]> {
    const rows = must(await this.admin.from("ai_conversations").select("*").eq("user_id", userId).order("updated_at", { ascending: false }));
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async createAiConversation(userId: string, title = "Career Copilot"): Promise<AiConversationRecord> {
    const r = must(await this.admin.from("ai_conversations").insert({ user_id: userId, title }).select("*").single());
    return (await this.listAiConversations(userId)).find((c) => c.id === String(r.id))!;
  }

  async getAiConversation(userId: string, conversationId: string): Promise<{ conversation: AiConversationRecord; messages: AiMessageRecord[] } | null> {
    const conv = (await this.listAiConversations(userId)).find((c) => c.id === conversationId);
    if (!conv) return null;
    const rows = must(
      await this.admin
        .from("ai_messages")
        .select("*")
        .eq("conversation_id", conversationId)
        .eq("user_id", userId)
        .order("created_at", { ascending: true }),
    );
    return {
      conversation: conv,
      messages: rows.map((r) => ({
        id: String(r.id),
        conversationId: String(r.conversation_id),
        userId: String(r.user_id),
        role: r.role as "user" | "assistant",
        content: String(r.content),
        contextSummary: (r.context_summary as Record<string, unknown>) ?? {},
        evidenceRefs: (r.evidence_refs as Array<{ label: string; source: string }>) ?? [],
        createdAt: String(r.created_at),
      })),
    };
  }

  async deleteAiConversation(userId: string, conversationId: string): Promise<boolean> {
    const { data, error } = await this.admin
      .from("ai_conversations")
      .delete()
      .eq("id", conversationId)
      .eq("user_id", userId)
      .select("id");
    if (error) throw new Error(error.message);
    return (data?.length ?? 0) > 0;
  }

  async addAiMessage(userId: string, input: Omit<AiMessageRecord, "id" | "userId" | "createdAt">): Promise<AiMessageRecord> {
    const r = must(
      await this.admin
        .from("ai_messages")
        .insert({
          conversation_id: input.conversationId,
          user_id: userId,
          role: input.role,
          content: input.content,
          context_summary: input.contextSummary,
          evidence_refs: input.evidenceRefs,
        })
        .select("*")
        .single(),
    );
    await this.admin.from("ai_conversations").update({ updated_at: new Date().toISOString() }).eq("id", input.conversationId).eq("user_id", userId);
    const conv = await this.getAiConversation(userId, input.conversationId);
    return conv!.messages.find((m) => m.id === String(r.id))!;
  }

  private mapImportJob(r: Record<string, unknown>): ProfileImportJobRecord {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      source: r.source as ProfileImportSource,
      status: r.status as ProfileImportJobStatus,
      consentAccepted: Boolean(r.consent_accepted),
      consentAcceptedAt: (r.consent_accepted_at as string | null) ?? null,
      fileName: (r.file_name as string | null) ?? null,
      fileMimeType: (r.file_mime_type as string | null) ?? null,
      fileSizeBytes:
        r.file_size_bytes !== null && r.file_size_bytes !== undefined ? Number(r.file_size_bytes) : null,
      rawCharCount: Number(r.raw_char_count ?? 0),
      transientInputText: (r.transient_input_text as string | null) ?? null,
      structuredPayload:
        (r.structured_payload as Partial<StructuredProfileExtraction> | Record<string, never>) ?? {},
      missingCategories: Array.isArray(r.missing_categories) ? (r.missing_categories as string[]) : [],
      warnings: Array.isArray(r.warnings) ? (r.warnings as string[]) : [],
      errorMessage: (r.error_message as string | null) ?? null,
      completedAt: (r.completed_at as string | null) ?? null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  private mapImportRecord(r: Record<string, unknown>): ProfileImportRecordRow {
    return {
      id: String(r.id),
      jobId: String(r.job_id),
      userId: String(r.user_id),
      category: r.category as ProfileImportCategory,
      originalValue: String(r.original_value),
      normalizedValue: r.normalized_value ?? {},
      source: r.source as ProfileImportSource,
      confidenceScore: Number(r.confidence_score ?? 0.75),
      reviewStatus: r.review_status as ProfileImportRecordStatus,
      isDuplicate: Boolean(r.is_duplicate),
      duplicateOf: (r.duplicate_of as string | null) ?? null,
      duplicateReason: (r.duplicate_reason as string | null) ?? null,
      warnings: Array.isArray(r.warnings) ? (r.warnings as string[]) : [],
      appliedEntityId: (r.applied_entity_id as string | null) ?? null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async createProfileImportJob(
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
  ): Promise<ProfileImportJobRecord> {
    await this.ensureUserScaffold(userId);
    const r = must(
      await this.admin
        .from("profile_import_jobs")
        .insert({
          user_id: userId,
          source: input.source,
          status: input.status,
          consent_accepted: input.consentAccepted,
          consent_accepted_at: input.consentAcceptedAt,
          file_name: input.fileName ?? null,
          file_mime_type: input.fileMimeType ?? null,
          file_size_bytes: input.fileSizeBytes ?? null,
          raw_char_count: input.rawCharCount,
          transient_input_text: input.transientInputText ?? null,
        })
        .select("*")
        .single(),
    );
    return this.mapImportJob(r);
  }

  async getProfileImportJob(userId: string, jobId: string): Promise<ProfileImportJobRecord | null> {
    const { data, error } = await this.admin
      .from("profile_import_jobs")
      .select("*")
      .eq("id", jobId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapImportJob(data) : null;
  }

  async listProfileImportJobs(userId: string, limit = 20): Promise<ProfileImportJobRecord[]> {
    const rows = must(
      await this.admin
        .from("profile_import_jobs")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit),
    );
    return rows.map((r) => this.mapImportJob(r));
  }

  async updateProfileImportJob(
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
  ): Promise<ProfileImportJobRecord | null> {
    const payload: Record<string, unknown> = {};
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.transientInputText !== undefined) payload.transient_input_text = patch.transientInputText;
    if (patch.structuredPayload !== undefined) payload.structured_payload = patch.structuredPayload;
    if (patch.missingCategories !== undefined) payload.missing_categories = patch.missingCategories;
    if (patch.warnings !== undefined) payload.warnings = patch.warnings;
    if (patch.errorMessage !== undefined) payload.error_message = patch.errorMessage;
    if (patch.completedAt !== undefined) payload.completed_at = patch.completedAt;
    const { data, error } = await this.admin
      .from("profile_import_jobs")
      .update(payload)
      .eq("id", jobId)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapImportJob(data) : null;
  }

  async deleteProfileImportJob(userId: string, jobId: string): Promise<boolean> {
    const { data, error } = await this.admin
      .from("profile_import_jobs")
      .delete()
      .eq("id", jobId)
      .eq("user_id", userId)
      .select("id");
    if (error) throw new Error(error.message);
    return (data?.length ?? 0) > 0;
  }

  async replaceProfileImportRecords(
    userId: string,
    jobId: string,
    records: Array<Omit<ProfileImportRecordRow, "id" | "jobId" | "userId" | "createdAt" | "updatedAt">>,
  ): Promise<ProfileImportRecordRow[]> {
    must(await this.admin.from("profile_import_records").delete().eq("job_id", jobId).eq("user_id", userId));
    if (records.length === 0) return [];
    const rows = must(
      await this.admin
        .from("profile_import_records")
        .insert(
          records.map((rec) => ({
            job_id: jobId,
            user_id: userId,
            category: rec.category,
            original_value: rec.originalValue,
            normalized_value: rec.normalizedValue,
            source: rec.source,
            confidence_score: rec.confidenceScore,
            review_status: rec.reviewStatus,
            is_duplicate: rec.isDuplicate,
            duplicate_of: rec.duplicateOf ?? null,
            duplicate_reason: rec.duplicateReason ?? null,
            warnings: rec.warnings ?? [],
            applied_entity_id: rec.appliedEntityId ?? null,
          })),
        )
        .select("*"),
    );
    return rows.map((r) => this.mapImportRecord(r));
  }

  async listProfileImportRecords(userId: string, jobId: string): Promise<ProfileImportRecordRow[]> {
    const rows = must(
      await this.admin
        .from("profile_import_records")
        .select("*")
        .eq("job_id", jobId)
        .eq("user_id", userId)
        .order("created_at", { ascending: true }),
    );
    return rows.map((r) => this.mapImportRecord(r));
  }

  async getProfileImportRecord(
    userId: string,
    jobId: string,
    recordId: string,
  ): Promise<ProfileImportRecordRow | null> {
    const { data, error } = await this.admin
      .from("profile_import_records")
      .select("*")
      .eq("id", recordId)
      .eq("job_id", jobId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapImportRecord(data) : null;
  }

  async updateProfileImportRecord(
    userId: string,
    jobId: string,
    recordId: string,
    patch: Partial<Pick<ProfileImportRecordRow, "reviewStatus" | "normalizedValue" | "appliedEntityId" | "warnings">>,
  ): Promise<ProfileImportRecordRow | null> {
    const payload: Record<string, unknown> = {};
    if (patch.reviewStatus !== undefined) payload.review_status = patch.reviewStatus;
    if (patch.normalizedValue !== undefined) payload.normalized_value = patch.normalizedValue;
    if (patch.appliedEntityId !== undefined) payload.applied_entity_id = patch.appliedEntityId;
    if (patch.warnings !== undefined) payload.warnings = patch.warnings;
    const { data, error } = await this.admin
      .from("profile_import_records")
      .update(payload)
      .eq("id", recordId)
      .eq("job_id", jobId)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapImportRecord(data) : null;
  }

  async deleteUserAndAllData(userId: string): Promise<void> {
    // Delete Supabase Auth user, which cascades through profiles & all user_id FKs
    const { error } = await this.admin.auth.admin.deleteUser(userId);
    if (error) {
      throw new Error(error.message);
    }
  }

  async setUserRole(userId: string, role: "user" | "admin"): Promise<void> {
    must(await this.admin.from("profiles").update({ role }).eq("id", userId));
  }

  private mapGitHubRepo(r: Record<string, unknown>): GitHubRepositoryRecord {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      externalId: String(r.external_id),
      fullName: String(r.full_name),
      name: String(r.name),
      description: (r.description as string | null) ?? null,
      htmlUrl: String(r.html_url),
      homepage: (r.homepage as string | null) ?? null,
      visibility: r.visibility === "private" ? "private" : "public",
      primaryLanguage: (r.primary_language as string | null) ?? null,
      topics: Array.isArray(r.topics) ? (r.topics as string[]) : [],
      stars: Number(r.stars ?? 0),
      forks: Number(r.forks ?? 0),
      userRole: (r.user_role as GitHubUserRole) || "owner",
      commitCount: Number(r.commit_count ?? 0),
      prCount: Number(r.pr_count ?? 0),
      repoCreatedAt: (r.repo_created_at as string | null) ?? null,
      repoUpdatedAt: (r.repo_updated_at as string | null) ?? null,
      lastAnalyzedAt: (r.last_analyzed_at as string | null) ?? null,
      includedInProfile: Boolean(r.included_in_profile),
      includedInResume: Boolean(r.included_in_resume),
      analysisReport: (r.analysis_report as GitHubProjectIntelligenceReport | null) ?? null,
      fileTreeSummary: Array.isArray(r.file_tree_summary) ? (r.file_tree_summary as string[]) : [],
      evidenceUrls: Array.isArray(r.evidence_urls) ? (r.evidence_urls as string[]) : [],
      userApproved: Boolean(r.user_approved),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async upsertGitHubRepository(
    userId: string,
    input: Omit<GitHubRepositoryRecord, "id" | "userId" | "createdAt" | "updatedAt">,
  ): Promise<GitHubRepositoryRecord> {
    const r = must(
      await this.admin
        .from("github_repositories")
        .upsert(
          {
            user_id: userId,
            external_id: input.externalId,
            full_name: input.fullName,
            name: input.name,
            description: input.description,
            html_url: input.htmlUrl,
            homepage: input.homepage,
            visibility: input.visibility,
            primary_language: input.primaryLanguage,
            topics: input.topics,
            stars: input.stars,
            forks: input.forks,
            user_role: input.userRole,
            commit_count: input.commitCount,
            pr_count: input.prCount,
            repo_created_at: input.repoCreatedAt,
            repo_updated_at: input.repoUpdatedAt,
            ...(input.lastAnalyzedAt ? { last_analyzed_at: input.lastAnalyzedAt } : {}),
            ...(input.analysisReport !== undefined ? { analysis_report: input.analysisReport } : {}),
            file_tree_summary: input.fileTreeSummary,
            evidence_urls: input.evidenceUrls,
            included_in_profile: input.includedInProfile,
            included_in_resume: input.includedInResume,
            user_approved: input.userApproved,
          },
          { onConflict: "user_id,external_id" },
        )
        .select("*")
        .single(),
    );
    return this.mapGitHubRepo(r);
  }

  async listGitHubRepositories(userId: string): Promise<GitHubRepositoryRecord[]> {
    const rows = must(
      await this.admin
        .from("github_repositories")
        .select("*")
        .eq("user_id", userId)
        .order("stars", { ascending: false }),
    );
    return rows.map((r) => this.mapGitHubRepo(r));
  }

  async getGitHubRepository(userId: string, repoId: string): Promise<GitHubRepositoryRecord | null> {
    const { data, error } = await this.admin
      .from("github_repositories")
      .select("*")
      .eq("id", repoId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapGitHubRepo(data) : null;
  }

  async updateGitHubRepository(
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
  ): Promise<GitHubRepositoryRecord | null> {
    const payload: Record<string, unknown> = {};
    if (patch.includedInProfile !== undefined) payload.included_in_profile = patch.includedInProfile;
    if (patch.includedInResume !== undefined) payload.included_in_resume = patch.includedInResume;
    if (patch.userApproved !== undefined) payload.user_approved = patch.userApproved;
    if (patch.analysisReport !== undefined) payload.analysis_report = patch.analysisReport;
    if (patch.lastAnalyzedAt !== undefined) payload.last_analyzed_at = patch.lastAnalyzedAt;
    if (patch.fileTreeSummary !== undefined) payload.file_tree_summary = patch.fileTreeSummary;
    if (patch.evidenceUrls !== undefined) payload.evidence_urls = patch.evidenceUrls;
    if (patch.userRole !== undefined) payload.user_role = patch.userRole;
    if (patch.commitCount !== undefined) payload.commit_count = patch.commitCount;
    if (patch.prCount !== undefined) payload.pr_count = patch.prCount;
    const { data, error } = await this.admin
      .from("github_repositories")
      .update(payload)
      .eq("id", repoId)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapGitHubRepo(data) : null;
  }

  private mapCareerRecord(r: Record<string, unknown>): CareerRecordRow {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      category: r.category as CentralizedRecordCategory,
      title: String(r.title),
      description: String(r.description),
      sourcePlatform: String(r.source_platform),
      sourceUrl: (r.source_url as string | null) ?? null,
      externalRecordId: (r.external_record_id as string | null) ?? null,
      evidence: Array.isArray(r.evidence) ? (r.evidence as string[]) : [],
      confidence: Number(r.confidence ?? 0.8),
      verificationStatus: r.verification_status as VerificationStatus,
      firstObservedAt: String(r.first_observed_at),
      lastUpdatedAt: String(r.last_updated_at),
      userApproved: Boolean(r.user_approved),
      userEdited: Boolean(r.user_edited),
      conflictFlagged: Boolean(r.conflict_flagged),
      changeHistory: Array.isArray(r.change_history)
        ? (r.change_history as CareerRecordRow["changeHistory"])
        : [],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async upsertCareerRecord(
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
  ): Promise<{ record: CareerRecordRow; conflictDetected: boolean; preservedUserEdit: boolean }> {
    const ts = new Date().toISOString();
    const { data: existingRow } = input.externalRecordId
      ? await this.admin
          .from("career_records")
          .select("*")
          .eq("user_id", userId)
          .eq("source_platform", input.sourcePlatform)
          .eq("external_record_id", input.externalRecordId)
          .maybeSingle()
      : await this.admin
          .from("career_records")
          .select("*")
          .eq("user_id", userId)
          .eq("category", input.category)
          .ilike("title", input.title)
          .maybeSingle();

    if (existingRow) {
      const cur = this.mapCareerRecord(existingRow);
      const changed = cur.title !== input.title || cur.description !== input.description;
      if (cur.userEdited && changed) {
        const nextHistory = [
          ...cur.changeHistory,
          {
            changedAt: ts,
            source: input.sourcePlatform,
            summary: `Incoming sync update flagged without overwriting user edit: "${input.title}"`,
          },
        ].slice(-20);
        const updated = must(
          await this.admin
            .from("career_records")
            .update({ conflict_flagged: true, change_history: nextHistory, last_updated_at: ts })
            .eq("id", cur.id)
            .eq("user_id", userId)
            .select("*")
            .single(),
        );
        return {
          record: this.mapCareerRecord(updated),
          conflictDetected: true,
          preservedUserEdit: true,
        };
      }

      const nextHistory = changed
        ? [
            ...cur.changeHistory,
            { changedAt: ts, source: input.sourcePlatform, summary: `Synced update (${input.title})` },
          ].slice(-20)
        : cur.changeHistory;

      const updated = must(
        await this.admin
          .from("career_records")
          .update({
            title: input.title,
            description: input.description,
            source_url: input.sourceUrl ?? cur.sourceUrl,
            evidence: Array.from(new Set([...cur.evidence, ...input.evidence])),
            confidence: input.confidence,
            verification_status: input.verificationStatus,
            last_updated_at: ts,
            change_history: nextHistory,
          })
          .eq("id", cur.id)
          .eq("user_id", userId)
          .select("*")
          .single(),
      );
      return {
        record: this.mapCareerRecord(updated),
        conflictDetected: false,
        preservedUserEdit: false,
      };
    }

    const created = must(
      await this.admin
        .from("career_records")
        .insert({
          user_id: userId,
          category: input.category,
          title: input.title,
          description: input.description,
          source_platform: input.sourcePlatform,
          source_url: input.sourceUrl ?? null,
          external_record_id: input.externalRecordId ?? null,
          evidence: input.evidence,
          confidence: input.confidence,
          verification_status: input.verificationStatus,
          first_observed_at: ts,
          last_updated_at: ts,
          user_approved: input.userApproved,
          change_history: [{ changedAt: ts, source: input.sourcePlatform, summary: "Initial import" }],
        })
        .select("*")
        .single(),
    );
    return {
      record: this.mapCareerRecord(created),
      conflictDetected: false,
      preservedUserEdit: false,
    };
  }

  async listCareerRecords(userId: string, category?: CentralizedRecordCategory): Promise<CareerRecordRow[]> {
    let q = this.admin.from("career_records").select("*").eq("user_id", userId);
    if (category) q = q.eq("category", category);
    const rows = must(await q.order("last_updated_at", { ascending: false }));
    return rows.map((r) => this.mapCareerRecord(r));
  }

  async updateCareerRecord(
    userId: string,
    id: string,
    patch: Partial<Pick<CareerRecordRow, "title" | "description" | "userApproved" | "userEdited" | "verificationStatus">>,
  ): Promise<CareerRecordRow | null> {
    const { data: existing } = await this.admin
      .from("career_records")
      .select("*")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!existing) return null;
    const cur = this.mapCareerRecord(existing);
    const ts = new Date().toISOString();
    const { data, error } = await this.admin
      .from("career_records")
      .update({
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.userApproved !== undefined ? { user_approved: patch.userApproved } : {}),
        user_edited: patch.userEdited !== undefined ? patch.userEdited : true,
        ...(patch.verificationStatus !== undefined ? { verification_status: patch.verificationStatus } : {}),
        conflict_flagged: false,
        change_history: [...cur.changeHistory, { changedAt: ts, source: "user", summary: "User edited record" }].slice(
          -20,
        ),
      })
      .eq("id", id)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapCareerRecord(data) : null;
  }

  private mapKnowledgeNode(r: Record<string, unknown>): KnowledgeNodeRecord {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      sourceRecordId: (r.source_record_id as string | null) ?? null,
      sourcePlatform: String(r.source_platform),
      sourceType: String(r.source_type),
      title: String(r.title),
      content: String(r.content),
      metadata: (r.metadata as Record<string, unknown>) ?? {},
      embedding: null,
      relevanceWeight: Number(r.relevance_weight ?? 0.85),
      userApproved: Boolean(r.user_approved),
      sourceUpdatedAt: String(r.source_updated_at),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async upsertKnowledgeNode(
    userId: string,
    input: Omit<KnowledgeNodeRecord, "id" | "userId" | "createdAt" | "updatedAt">,
  ): Promise<KnowledgeNodeRecord> {
    if (input.sourceRecordId) {
      const { data: existing } = await this.admin
        .from("career_knowledge_nodes")
        .select("*")
        .eq("user_id", userId)
        .eq("source_record_id", input.sourceRecordId)
        .maybeSingle();

      if (existing) {
        const updated = must(
          await this.admin
            .from("career_knowledge_nodes")
            .update({
              source_platform: input.sourcePlatform,
              source_type: input.sourceType,
              title: input.title,
              content: input.content,
              metadata: input.metadata,
              embedding: input.embedding ? JSON.stringify(input.embedding) : null,
              relevance_weight: input.relevanceWeight,
              user_approved: input.userApproved,
              source_updated_at: input.sourceUpdatedAt,
            })
            .eq("id", existing.id)
            .eq("user_id", userId)
            .select("*")
            .single(),
        );
        return this.mapKnowledgeNode(updated);
      }
    }

    const created = must(
      await this.admin
        .from("career_knowledge_nodes")
        .insert({
          user_id: userId,
          source_record_id: input.sourceRecordId,
          source_platform: input.sourcePlatform,
          source_type: input.sourceType,
          title: input.title,
          content: input.content,
          metadata: input.metadata,
          embedding: input.embedding ? JSON.stringify(input.embedding) : null,
          relevance_weight: input.relevanceWeight,
          user_approved: input.userApproved,
          source_updated_at: input.sourceUpdatedAt,
        })
        .select("*")
        .single(),
    );
    return this.mapKnowledgeNode(created);
  }

  async listKnowledgeNodes(userId: string): Promise<KnowledgeNodeRecord[]> {
    const rows = must(
      await this.admin
        .from("career_knowledge_nodes")
        .select("id,user_id,source_record_id,source_platform,source_type,title,content,metadata,relevance_weight,user_approved,source_updated_at,created_at,updated_at")
        .eq("user_id", userId)
        .order("source_updated_at", { ascending: false }),
    );
    return rows.map((r) => this.mapKnowledgeNode(r));
  }

  async searchKnowledgeNodes(
    userId: string,
    queryEmbedding: number[] | null,
    limit = 8,
  ): Promise<Array<KnowledgeNodeRecord & { similarity?: number }>> {
    if (queryEmbedding && queryEmbedding.length === 768) {
      const { data, error } = await this.admin.rpc("match_career_knowledge", {
        p_user_id: userId,
        p_query_embedding: JSON.stringify(queryEmbedding),
        p_match_count: limit,
      });
      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map((r: Record<string, unknown>) => ({
          id: String(r.id),
          userId,
          sourceRecordId: null,
          sourcePlatform: String(r.source_platform),
          sourceType: String(r.source_type),
          title: String(r.title),
          content: String(r.content),
          metadata: (r.metadata as Record<string, unknown>) ?? {},
          embedding: null,
          relevanceWeight: Number(r.relevance_weight ?? 0.85),
          userApproved: true,
          sourceUpdatedAt: String(r.source_updated_at),
          createdAt: String(r.source_updated_at),
          updatedAt: String(r.source_updated_at),
          similarity: Number(r.similarity ?? 0),
        }));
      }
    }
    const nodes = await this.listKnowledgeNodes(userId);
    return nodes.filter((n) => n.userApproved).slice(0, limit);
  }

  async deleteKnowledgeNodesByPlatform(userId: string, platform: string): Promise<void> {
    must(
      await this.admin
        .from("career_knowledge_nodes")
        .delete()
        .eq("user_id", userId)
        .eq("source_platform", platform),
    );
  }

  async getCareerContextSnapshot(userId: string): Promise<CareerContextSnapshotRecord | null> {
    const { data, error } = await this.admin
      .from("career_context_snapshots")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      id: String(data.id),
      userId: String(data.user_id),
      contextJson: data.context_json as CareerContextDocument,
      userNotes: (data.user_notes as string | null) ?? null,
      refreshedAt: String(data.refreshed_at),
      createdAt: String(data.created_at),
      updatedAt: String(data.updated_at),
    };
  }

  async upsertCareerContextSnapshot(
    userId: string,
    input: { contextJson: CareerContextDocument; userNotes?: string | null; refreshedAt: string },
  ): Promise<CareerContextSnapshotRecord> {
    const r = must(
      await this.admin
        .from("career_context_snapshots")
        .upsert(
          {
            user_id: userId,
            context_json: input.contextJson,
            ...(input.userNotes !== undefined ? { user_notes: input.userNotes } : {}),
            refreshed_at: input.refreshedAt,
          },
          { onConflict: "user_id" },
        )
        .select("*")
        .single(),
    );
    return {
      id: String(r.id),
      userId: String(r.user_id),
      contextJson: r.context_json as CareerContextDocument,
      userNotes: (r.user_notes as string | null) ?? null,
      refreshedAt: String(r.refreshed_at),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async getAdminSettings(): Promise<AdminSettingsRecord> {
    const { data } = await this.admin.from("admin_settings").select("*").eq("id", "default").maybeSingle();
    if (!data) {
      const defaults = {
        id: "default",
        enabled_providers: {
          github: true,
          linkedin: true,
          leetcode: true,
          codeforces: true,
          codechef: true,
          geeksforgeeks: true,
          hackerrank: true,
          unstop: true,
          figma: false,
          google_drive: false,
          kaggle: false,
          gitlab: false,
          stackoverflow: false,
        },
        gemini_model: "gemini-2.5-flash",
        daily_ai_request_limit: 60,
        daily_repo_analysis_limit: 20,
        daily_sync_limit: 30,
        sync_interval_minutes: 360,
        feature_flags: { githubPrivateRepos: true, ragKnowledgeBase: true, backgroundAutoSync: true },
      };
      const inserted = must(await this.admin.from("admin_settings").upsert(defaults).select("*").single());
      return {
        id: "default",
        enabledProviders: inserted.enabled_providers as Record<string, boolean>,
        geminiModel: String(inserted.gemini_model),
        dailyAiRequestLimit: Number(inserted.daily_ai_request_limit),
        dailyRepoAnalysisLimit: Number(inserted.daily_repo_analysis_limit),
        dailySyncLimit: Number(inserted.daily_sync_limit),
        syncIntervalMinutes: Number(inserted.sync_interval_minutes),
        featureFlags: inserted.feature_flags as Record<string, boolean>,
        updatedBy: (inserted.updated_by as string | null) ?? null,
        updatedAt: String(inserted.updated_at),
      };
    }
    return {
      id: String(data.id),
      enabledProviders: data.enabled_providers as Record<string, boolean>,
      geminiModel: String(data.gemini_model),
      dailyAiRequestLimit: Number(data.daily_ai_request_limit),
      dailyRepoAnalysisLimit: Number(data.daily_repo_analysis_limit),
      dailySyncLimit: Number(data.daily_sync_limit),
      syncIntervalMinutes: Number(data.sync_interval_minutes),
      featureFlags: data.feature_flags as Record<string, boolean>,
      updatedBy: (data.updated_by as string | null) ?? null,
      updatedAt: String(data.updated_at),
    };
  }

  async updateAdminSettings(
    patch: Partial<Omit<AdminSettingsRecord, "id" | "updatedAt" | "updatedBy">>,
    adminUserId: string,
  ): Promise<AdminSettingsRecord> {
    const cur = await this.getAdminSettings();
    const r = must(
      await this.admin
        .from("admin_settings")
        .upsert({
          id: "default",
          enabled_providers: patch.enabledProviders
            ? { ...cur.enabledProviders, ...patch.enabledProviders }
            : cur.enabledProviders,
          gemini_model: patch.geminiModel ?? cur.geminiModel,
          daily_ai_request_limit: patch.dailyAiRequestLimit ?? cur.dailyAiRequestLimit,
          daily_repo_analysis_limit: patch.dailyRepoAnalysisLimit ?? cur.dailyRepoAnalysisLimit,
          daily_sync_limit: patch.dailySyncLimit ?? cur.dailySyncLimit,
          sync_interval_minutes: patch.syncIntervalMinutes ?? cur.syncIntervalMinutes,
          feature_flags: patch.featureFlags ? { ...cur.featureFlags, ...patch.featureFlags } : cur.featureFlags,
          updated_by: adminUserId,
        })
        .select("*")
        .single(),
    );
    return {
      id: "default",
      enabledProviders: r.enabled_providers as Record<string, boolean>,
      geminiModel: String(r.gemini_model),
      dailyAiRequestLimit: Number(r.daily_ai_request_limit),
      dailyRepoAnalysisLimit: Number(r.daily_repo_analysis_limit),
      dailySyncLimit: Number(r.daily_sync_limit),
      syncIntervalMinutes: Number(r.sync_interval_minutes),
      featureFlags: r.feature_flags as Record<string, boolean>,
      updatedBy: (r.updated_by as string | null) ?? null,
      updatedAt: String(r.updated_at),
    };
  }

  async recordUsageLog(
    userId: string,
    input: {
      actionType: UsageLogRecord["actionType"];
      provider?: string | null;
      units?: number;
      tokensUsed?: number;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    must(
      await this.admin.from("usage_logs").insert({
        user_id: userId,
        action_type: input.actionType,
        provider: input.provider ?? null,
        units: input.units ?? 1,
        tokens_used: input.tokensUsed ?? 0,
        metadata: input.metadata ?? {},
      }),
    );
  }

  async getUsageSummary(
    userId: string,
    sinceIso: string,
  ): Promise<{ byAction: Record<string, { units: number; tokensUsed: number }> }> {
    const rows = must(
      await this.admin
        .from("usage_logs")
        .select("action_type,units,tokens_used")
        .eq("user_id", userId)
        .gte("created_at", sinceIso),
    );
    const byAction: Record<string, { units: number; tokensUsed: number }> = {};
    for (const r of rows) {
      const action = String(r.action_type);
      byAction[action] = {
        units: (byAction[action]?.units ?? 0) + Number(r.units ?? 0),
        tokensUsed: (byAction[action]?.tokensUsed ?? 0) + Number(r.tokens_used ?? 0),
      };
    }
    return { byAction };
  }

  async getGlobalUsageMetrics(
    sinceIso: string,
  ): Promise<{
    totalRequests: number;
    totalTokens: number;
    activeUsersCount: number;
    byAction: Record<string, { units: number; tokensUsed: number }>;
  }> {
    const rows = must(
      await this.admin
        .from("usage_logs")
        .select("user_id,action_type,units,tokens_used")
        .gte("created_at", sinceIso)
        .limit(5000),
    );
    const users = new Set<string>();
    let totalRequests = 0;
    let totalTokens = 0;
    const byAction: Record<string, { units: number; tokensUsed: number }> = {};
    for (const r of rows) {
      users.add(String(r.user_id));
      const action = String(r.action_type);
      const u = Number(r.units ?? 0);
      const t = Number(r.tokens_used ?? 0);
      totalRequests += u;
      totalTokens += t;
      byAction[action] = {
        units: (byAction[action]?.units ?? 0) + u,
        tokensUsed: (byAction[action]?.tokensUsed ?? 0) + t,
      };
    }
    return { totalRequests, totalTokens, activeUsersCount: users.size, byAction };
  }
}
