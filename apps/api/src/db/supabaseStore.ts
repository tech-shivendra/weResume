import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  AtsAnalysisResult,
  PlatformProvider,
  ProvenanceType,
  ReadinessResult,
  ResumeContent,
  SkillLevel,
} from "@nova/shared";
import { env } from "../config/env.js";
import type {
  AchievementRecord,
  AiConversationRecord,
  AiMessageRecord,
  AtsAnalysisRecord,
  CareerProfileRecord,
  CareerRoadmapRecord,
  CodingStatRecord,
  ConnectedAccountRecord,
  EducationRecord,
  EncryptedCredentialRecord,
  EvidenceSourceRecord,
  ExperienceRecord,
  JobListingRecord,
  NovaStore,
  OAuthStateRecord,
  ProfileRecord,
  ProjectRecord,
  ResumeRecord,
  ResumeSuggestionRecord,
  ResumeVersionRecord,
  SyncJobRecord,
  UserPreferencesRecord,
  UserSkillRecord,
} from "./types.js";

function must<T>(res: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (res.error) throw new Error(res.error.message);
  return res.data as NonNullable<T>;
}

export class SupabaseNovaStore implements NovaStore {
  private admin: SupabaseClient;
  private ephemeralOAuthStates = new Map<string, OAuthStateRecord>();

  constructor() {
    this.admin = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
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
  }

  async consumeOAuthState(state: string, provider: string): Promise<OAuthStateRecord | null> {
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
      scopes?: string[];
      metadata?: Record<string, unknown>;
      lastSyncedAt?: string | null;
      lastError?: string | null;
    },
  ): Promise<ConnectedAccountRecord> {
    const data = must(
      await this.admin
        .from("connected_accounts")
        .upsert(
          {
            user_id: userId,
            provider: input.provider,
            external_user_id: input.externalUserId ?? null,
            username_or_url: input.usernameOrUrl ?? null,
            auth_mode: input.authMode,
            status: input.status,
            scopes: input.scopes ?? [],
            metadata: input.metadata ?? {},
            last_synced_at: input.lastSyncedAt ?? null,
            last_error: input.lastError ?? null,
          },
          { onConflict: "user_id,provider" },
        )
        .select("*")
        .single(),
    );
    return this.mapAccount(data);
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
      readinessScore: Number(r.readiness_score),
      readinessBreakdown: (r.readiness_breakdown as ReadinessResult) ?? {},
      lastComputedAt: (r.last_computed_at as string | null) ?? null,
    };
  }

  async updateCareerProfile(
    userId: string,
    patch: { summary?: string | null; readinessScore?: number; readinessBreakdown?: ReadinessResult; lastComputedAt?: string },
  ): Promise<CareerProfileRecord> {
    const payload: Record<string, unknown> = {};
    if (patch.summary !== undefined) payload.summary = patch.summary;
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

  async listJobs(
    userId: string,
    filters?: { q?: string; workMode?: string; employmentType?: string; includeDevSamples?: boolean },
  ): Promise<JobListingRecord[]> {
    const rows = must(
      await this.admin
        .from("job_listings")
        .select("*")
        .or(`user_id.is.null,user_id.eq.${userId}`)
        .order("created_at", { ascending: false }),
    );
    return rows
      .map((r) => ({
        id: String(r.id),
        userId: (r.user_id as string | null) ?? null,
        sourceType: r.source_type as JobListingRecord["sourceType"],
        title: String(r.title),
        company: String(r.company),
        location: String(r.location),
        workMode: r.work_mode as JobListingRecord["workMode"],
        employmentType: r.employment_type as JobListingRecord["employmentType"],
        requiredSkills: (r.required_skills as string[]) ?? [],
        description: String(r.description),
        applyUrl: (r.apply_url as string | null) ?? null,
        createdAt: String(r.created_at),
      }))
      .filter((job) => {
        if (!filters?.includeDevSamples && job.sourceType === "dev_sample") return false;
        if (filters?.workMode && filters.workMode !== "all" && job.workMode !== filters.workMode) return false;
        if (filters?.employmentType && filters.employmentType !== "all" && job.employmentType !== filters.employmentType) return false;
        if (filters?.q) {
          const q = filters.q.toLowerCase();
          const hay = `${job.title} ${job.company} ${job.location} ${job.requiredSkills.join(" ")}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }

  async getJob(userId: string, jobId: string): Promise<JobListingRecord | null> {
    return (await this.listJobs(userId, { includeDevSamples: true })).find((j) => j.id === jobId) ?? null;
  }

  async createSubmittedJob(
    userId: string,
    input: Omit<JobListingRecord, "id" | "userId" | "sourceType" | "createdAt">,
  ): Promise<JobListingRecord> {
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
          apply_url: input.applyUrl,
        })
        .select("*")
        .single(),
    );
    return (await this.getJob(userId, String(r.id)))!;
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

  async deleteUserAndAllData(userId: string): Promise<void> {
    // Delete Supabase Auth user, which cascades through profiles & all user_id FKs
    const { error } = await this.admin.auth.admin.deleteUser(userId);
    if (error) {
      throw new Error(error.message);
    }
  }
}
