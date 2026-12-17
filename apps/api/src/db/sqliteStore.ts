import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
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

function nowIso(): string {
  return new Date().toISOString();
}

function uuid(): string {
  return crypto.randomUUID();
}

export class SqliteWeResumeStore implements WeResumeStore {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.initSchema();
  }

  private initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        full_name TEXT,
        email TEXT UNIQUE,
        avatar_url TEXT,
        headline TEXT,
        role TEXT NOT NULL DEFAULT 'user',
        onboarding_step INTEGER NOT NULL DEFAULT 1,
        onboarding_completed_at TEXT,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS local_sessions (
        session_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS otp_challenges (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        consumed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS oauth_states (
        state TEXT PRIMARY KEY,
        user_id TEXT,
        provider TEXT NOT NULL,
        code_verifier TEXT NOT NULL,
        nonce TEXT,
        redirect_to TEXT,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_preferences (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
        target_role TEXT NOT NULL DEFAULT 'Frontend Developer',
        custom_role TEXT,
        experience_level TEXT NOT NULL DEFAULT 'Student / Fresher',
        custom_experience TEXT,
        country TEXT NOT NULL DEFAULT 'India',
        preferred_city TEXT,
        work_mode TEXT NOT NULL DEFAULT 'remote',
        employment_type TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS connected_accounts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        external_user_id TEXT,
        username_or_url TEXT,
        auth_mode TEXT NOT NULL DEFAULT 'oauth',
        status TEXT NOT NULL DEFAULT 'pending',
        sync_state TEXT NOT NULL DEFAULT 'disconnected',
        cursor_or_etag TEXT,
        last_incremental_sync_at TEXT,
        scopes TEXT NOT NULL DEFAULT '[]',
        metadata TEXT NOT NULL DEFAULT '{}',
        last_synced_at TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(user_id, provider)
      );

      CREATE TABLE IF NOT EXISTS encrypted_credentials (
        id TEXT PRIMARY KEY,
        connected_account_id TEXT NOT NULL UNIQUE REFERENCES connected_accounts(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        ciphertext TEXT NOT NULL,
        iv TEXT NOT NULL,
        auth_tag TEXT NOT NULL,
        token_type TEXT NOT NULL DEFAULT 'Bearer',
        expires_at TEXT
      );

      CREATE TABLE IF NOT EXISTS sync_jobs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        connected_account_id TEXT NOT NULL REFERENCES connected_accounts(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'queued',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_retry_at TEXT,
        started_at TEXT,
        finished_at TEXT,
        records_synced INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS career_profiles (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
        summary TEXT,
        languages TEXT NOT NULL DEFAULT '[]',
        readiness_score INTEGER NOT NULL DEFAULT 0,
        readiness_breakdown TEXT NOT NULL DEFAULT '{}',
        last_computed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS experiences (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        company TEXT NOT NULL,
        location TEXT,
        start_date TEXT NOT NULL,
        end_date TEXT,
        is_current INTEGER NOT NULL DEFAULT 0,
        description TEXT NOT NULL DEFAULT '',
        provenance TEXT NOT NULL DEFAULT 'user',
        user_approved INTEGER NOT NULL DEFAULT 1,
        conflict_flagged INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS education (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        institution TEXT NOT NULL,
        degree TEXT NOT NULL,
        field_of_study TEXT,
        start_year INTEGER,
        end_year INTEGER,
        grade TEXT,
        provenance TEXT NOT NULL DEFAULT 'user',
        user_approved INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS skills (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL DEFAULT 'general'
      );

      CREATE TABLE IF NOT EXISTS user_skills (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
        level TEXT NOT NULL DEFAULT 'developing',
        evidence_count INTEGER NOT NULL DEFAULT 0,
        provenance TEXT NOT NULL DEFAULT 'user',
        user_approved INTEGER NOT NULL DEFAULT 1,
        UNIQUE(user_id, skill_id)
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        tech_stack TEXT NOT NULL DEFAULT '[]',
        repo_url TEXT,
        live_url TEXT,
        stars INTEGER NOT NULL DEFAULT 0,
        external_id TEXT,
        provenance TEXT NOT NULL DEFAULT 'user',
        user_approved INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_sqlite_projects_ext ON projects(user_id, external_id) WHERE external_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS coding_stats (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        handle TEXT NOT NULL,
        metrics TEXT NOT NULL DEFAULT '{}',
        fetched_at TEXT NOT NULL,
        UNIQUE(user_id, provider)
      );

      CREATE TABLE IF NOT EXISTS achievements (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        issuer_or_event TEXT,
        type TEXT NOT NULL DEFAULT 'achievement',
        awarded_at TEXT,
        credential_url TEXT,
        provenance TEXT NOT NULL DEFAULT 'user',
        user_approved INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS evidence_sources (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        external_record_id TEXT,
        source_url TEXT,
        collected_at TEXT NOT NULL,
        last_verified_at TEXT,
        confidence_status TEXT NOT NULL DEFAULT 'verified',
        user_approved INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS resumes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        target_role TEXT NOT NULL,
        active_version_id TEXT,
        section_order TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS resume_versions (
        id TEXT PRIMARY KEY,
        resume_id TEXT NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        version_number INTEGER NOT NULL,
        target_role TEXT NOT NULL,
        change_summary TEXT NOT NULL,
        approval_state TEXT NOT NULL,
        content TEXT NOT NULL,
        pdf_storage_path TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(resume_id, version_number)
      );

      CREATE TABLE IF NOT EXISTS resume_suggestions (
        id TEXT PRIMARY KEY,
        resume_id TEXT NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        evidence_source_id TEXT,
        section TEXT NOT NULL,
        title TEXT NOT NULL,
        source_label TEXT NOT NULL,
        proposed_content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ats_analyses (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        resume_version_id TEXT,
        job_title TEXT,
        job_description TEXT NOT NULL,
        overall_score INTEGER NOT NULL,
        result TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS job_listings (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,
        source_type TEXT NOT NULL,
        external_id TEXT,
        title TEXT NOT NULL,
        company TEXT NOT NULL,
        location TEXT NOT NULL,
        remote_type TEXT NOT NULL DEFAULT 'unknown',
        work_mode TEXT NOT NULL,
        employment_type TEXT NOT NULL,
        required_skills TEXT NOT NULL DEFAULT '[]',
        requirements TEXT NOT NULL DEFAULT '[]',
        description TEXT NOT NULL,
        salary_min REAL,
        salary_max REAL,
        currency TEXT,
        posted_at TEXT,
        expires_at TEXT,
        source_provider TEXT NOT NULL DEFAULT 'user_submitted',
        source_url TEXT,
        apply_url TEXT,
        is_verified INTEGER NOT NULL DEFAULT 0,
        last_fetched_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS saved_jobs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        job_listing_id TEXT NOT NULL REFERENCES job_listings(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        UNIQUE(user_id, job_listing_id)
      );

      CREATE TABLE IF NOT EXISTS career_roadmaps (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        target_role TEXT NOT NULL,
        plan_type TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS roadmap_tasks (
        id TEXT PRIMARY KEY,
        roadmap_id TEXT NOT NULL REFERENCES career_roadmaps(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        sort_order INTEGER NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        evidence_goal TEXT,
        completed INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS ai_conversations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        context_summary TEXT NOT NULL DEFAULT '{}',
        evidence_refs TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS profile_import_jobs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        source TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        consent_accepted INTEGER NOT NULL DEFAULT 0,
        consent_accepted_at TEXT,
        file_name TEXT,
        file_mime_type TEXT,
        file_size_bytes INTEGER,
        raw_char_count INTEGER NOT NULL DEFAULT 0,
        transient_input_text TEXT,
        structured_payload TEXT NOT NULL DEFAULT '{}',
        missing_categories TEXT NOT NULL DEFAULT '[]',
        warnings TEXT NOT NULL DEFAULT '[]',
        error_message TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS profile_import_records (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES profile_import_jobs(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        category TEXT NOT NULL,
        original_value TEXT NOT NULL,
        normalized_value TEXT NOT NULL,
        source TEXT NOT NULL,
        confidence_score REAL NOT NULL DEFAULT 0.75,
        review_status TEXT NOT NULL DEFAULT 'pending_review',
        is_duplicate INTEGER NOT NULL DEFAULT 0,
        duplicate_of TEXT,
        duplicate_reason TEXT,
        warnings TEXT NOT NULL DEFAULT '[]',
        applied_entity_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS github_repositories (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        external_id TEXT NOT NULL,
        full_name TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        html_url TEXT NOT NULL,
        homepage TEXT,
        visibility TEXT NOT NULL DEFAULT 'public',
        primary_language TEXT,
        topics TEXT NOT NULL DEFAULT '[]',
        stars INTEGER NOT NULL DEFAULT 0,
        forks INTEGER NOT NULL DEFAULT 0,
        user_role TEXT NOT NULL DEFAULT 'owner',
        commit_count INTEGER NOT NULL DEFAULT 0,
        pr_count INTEGER NOT NULL DEFAULT 0,
        repo_created_at TEXT,
        repo_updated_at TEXT,
        last_analyzed_at TEXT,
        included_in_profile INTEGER NOT NULL DEFAULT 1,
        included_in_resume INTEGER NOT NULL DEFAULT 0,
        analysis_report TEXT,
        file_tree_summary TEXT NOT NULL DEFAULT '[]',
        evidence_urls TEXT NOT NULL DEFAULT '[]',
        user_approved INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(user_id, external_id)
      );

      CREATE TABLE IF NOT EXISTS career_records (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        source_platform TEXT NOT NULL,
        source_url TEXT,
        external_record_id TEXT,
        evidence TEXT NOT NULL DEFAULT '[]',
        confidence REAL NOT NULL DEFAULT 0.8,
        verification_status TEXT NOT NULL DEFAULT 'verified',
        first_observed_at TEXT NOT NULL,
        last_updated_at TEXT NOT NULL,
        user_approved INTEGER NOT NULL DEFAULT 1,
        user_edited INTEGER NOT NULL DEFAULT 0,
        conflict_flagged INTEGER NOT NULL DEFAULT 0,
        change_history TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS career_knowledge_nodes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        source_record_id TEXT,
        source_platform TEXT NOT NULL,
        source_type TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        metadata TEXT NOT NULL DEFAULT '{}',
        embedding TEXT,
        relevance_weight REAL NOT NULL DEFAULT 0.85,
        user_approved INTEGER NOT NULL DEFAULT 1,
        source_updated_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS career_context_snapshots (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
        context_json TEXT NOT NULL DEFAULT '{}',
        user_notes TEXT,
        refreshed_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_settings (
        id TEXT PRIMARY KEY,
        enabled_providers TEXT NOT NULL,
        gemini_model TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
        daily_ai_request_limit INTEGER NOT NULL DEFAULT 60,
        daily_repo_analysis_limit INTEGER NOT NULL DEFAULT 20,
        daily_sync_limit INTEGER NOT NULL DEFAULT 30,
        sync_interval_minutes INTEGER NOT NULL DEFAULT 360,
        feature_flags TEXT NOT NULL DEFAULT '{}',
        updated_by TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS usage_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        action_type TEXT NOT NULL,
        provider TEXT,
        units INTEGER NOT NULL DEFAULT 1,
        tokens_used INTEGER NOT NULL DEFAULT 0,
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
    `);
    for (const ddl of [
      "ALTER TABLE oauth_states ADD COLUMN nonce TEXT",
      "ALTER TABLE career_profiles ADD COLUMN languages TEXT NOT NULL DEFAULT '[]'",
      "ALTER TABLE profiles ADD COLUMN role TEXT NOT NULL DEFAULT 'user'",
      "ALTER TABLE connected_accounts ADD COLUMN sync_state TEXT NOT NULL DEFAULT 'disconnected'",
      "ALTER TABLE connected_accounts ADD COLUMN cursor_or_etag TEXT",
      "ALTER TABLE connected_accounts ADD COLUMN last_incremental_sync_at TEXT",
      "ALTER TABLE job_listings ADD COLUMN external_id TEXT",
      "ALTER TABLE job_listings ADD COLUMN remote_type TEXT NOT NULL DEFAULT 'unknown'",
      "ALTER TABLE job_listings ADD COLUMN requirements TEXT NOT NULL DEFAULT '[]'",
      "ALTER TABLE job_listings ADD COLUMN salary_min REAL",
      "ALTER TABLE job_listings ADD COLUMN salary_max REAL",
      "ALTER TABLE job_listings ADD COLUMN currency TEXT",
      "ALTER TABLE job_listings ADD COLUMN posted_at TEXT",
      "ALTER TABLE job_listings ADD COLUMN expires_at TEXT",
      "ALTER TABLE job_listings ADD COLUMN source_provider TEXT NOT NULL DEFAULT 'user_submitted'",
      "ALTER TABLE job_listings ADD COLUMN source_url TEXT",
      "ALTER TABLE job_listings ADD COLUMN is_verified INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE job_listings ADD COLUMN last_fetched_at TEXT",
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_job_listings_provider_ext ON job_listings (source_provider, external_id) WHERE external_id IS NOT NULL",
      "DELETE FROM job_listings WHERE source_type = 'dev_sample'",
    ]) {
      try {
        this.db.exec(ddl);
      } catch {
        // Column already exists on newer databases
      }
    }
  }

  private mapProfile(row: Record<string, unknown>): ProfileRecord {
    return {
      id: String(row.id),
      fullName: (row.full_name as string | null) ?? null,
      email: (row.email as string | null) ?? null,
      avatarUrl: (row.avatar_url as string | null) ?? null,
      headline: (row.headline as string | null) ?? null,
      role: row.role === "admin" ? "admin" : "user",
      onboardingStep: Number(row.onboarding_step ?? 1),
      onboardingCompletedAt: (row.onboarding_completed_at as string | null) ?? null,
      deletedAt: (row.deleted_at as string | null) ?? null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async createOrGetLocalUser(email: string, fullName?: string | null, avatarUrl?: string | null): Promise<ProfileRecord> {
    const normalized = email.trim().toLowerCase();
    const existing = this.db.prepare("SELECT * FROM profiles WHERE email = ?").get(normalized) as Record<string, unknown> | undefined;
    if (existing) {
      if ((fullName && !existing.full_name) || (avatarUrl && !existing.avatar_url)) {
        this.db.prepare("UPDATE profiles SET full_name = COALESCE(full_name, ?), avatar_url = COALESCE(avatar_url, ?), updated_at = ? WHERE id = ?")
          .run(fullName ?? null, avatarUrl ?? null, nowIso(), String(existing.id));
        const updated = this.db.prepare("SELECT * FROM profiles WHERE id = ?").get(String(existing.id)) as Record<string, unknown>;
        return this.mapProfile(updated);
      }
      return this.mapProfile(existing);
    }

    const userId = uuid();
    return this.ensureUserScaffold(userId, normalized, fullName ?? null, avatarUrl ?? null);
  }

  async ensureUserScaffold(userId: string, email?: string | null, fullName?: string | null, avatarUrl?: string | null): Promise<ProfileRecord> {
    const ts = nowIso();
    const existing = this.db.prepare("SELECT * FROM profiles WHERE id = ?").get(userId) as Record<string, unknown> | undefined;
    if (!existing) {
      this.db.prepare(
        "INSERT INTO profiles (id, full_name, email, avatar_url, onboarding_step, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)",
      ).run(userId, fullName ?? null, email ?? null, avatarUrl ?? null, ts, ts);
    }
    this.db.prepare(
      "INSERT OR IGNORE INTO user_preferences (id, user_id, target_role, experience_level, country, work_mode, created_at, updated_at) VALUES (?, ?, 'Frontend Developer', 'Student / Fresher', 'India', 'remote', ?, ?)",
    ).run(uuid(), userId, ts, ts);
    this.db.prepare(
      "INSERT OR IGNORE INTO career_profiles (id, user_id, readiness_score, readiness_breakdown) VALUES (?, ?, 0, '{}')",
    ).run(uuid(), userId);

    const row = this.db.prepare("SELECT * FROM profiles WHERE id = ?").get(userId) as Record<string, unknown>;
    return this.mapProfile(row);
  }

  async createOtpChallenge(email: string, code: string, expiresAt: string): Promise<void> {
    const hash = crypto.createHash("sha256").update(code).digest("hex");
    this.db.prepare(
      "INSERT INTO otp_challenges (id, email, code_hash, expires_at, consumed, created_at) VALUES (?, ?, ?, ?, 0, ?)",
    ).run(uuid(), email.trim().toLowerCase(), hash, expiresAt, nowIso());
  }

  async verifyOtpChallenge(email: string, code: string): Promise<{ valid: boolean; reason?: string }> {
    const normalized = email.trim().toLowerCase();
    const row = this.db.prepare(
      "SELECT * FROM otp_challenges WHERE email = ? AND consumed = 0 ORDER BY created_at DESC LIMIT 1",
    ).get(normalized) as Record<string, unknown> | undefined;

    if (!row) return { valid: false, reason: "No active verification code found. Request a new code." };
    if (new Date(String(row.expires_at)).getTime() < Date.now()) {
      return { valid: false, reason: "Verification code has expired. Request a new code." };
    }
    const hash = crypto.createHash("sha256").update(code.trim()).digest("hex");
    if (hash !== String(row.code_hash)) {
      return { valid: false, reason: "Invalid verification code." };
    }
    this.db.prepare("UPDATE otp_challenges SET consumed = 1 WHERE id = ?").run(String(row.id));
    return { valid: true };
  }

  async createLocalSession(sessionId: string, userId: string, expiresAt: string): Promise<void> {
    this.db.prepare("INSERT INTO local_sessions (session_id, user_id, expires_at, revoked) VALUES (?, ?, ?, 0)")
      .run(sessionId, userId, expiresAt);
  }

  async isLocalSessionValid(sessionId: string, userId: string): Promise<boolean> {
    const row = this.db.prepare("SELECT * FROM local_sessions WHERE session_id = ? AND user_id = ? AND revoked = 0")
      .get(sessionId, userId) as Record<string, unknown> | undefined;
    if (!row) return false;
    return new Date(String(row.expires_at)).getTime() > Date.now();
  }

  async revokeLocalSession(sessionId: string, userId: string): Promise<void> {
    this.db.prepare("UPDATE local_sessions SET revoked = 1 WHERE session_id = ? AND user_id = ?").run(sessionId, userId);
  }

  async saveOAuthState(record: OAuthStateRecord): Promise<void> {
    this.db.prepare(
      "INSERT INTO oauth_states (state, user_id, provider, code_verifier, nonce, redirect_to, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(
      record.state,
      record.userId,
      record.provider,
      record.codeVerifier,
      record.nonce ?? null,
      record.redirectTo,
      record.expiresAt,
    );
  }

  async consumeOAuthState(state: string, provider: string): Promise<OAuthStateRecord | null> {
    const row = this.db.prepare("SELECT * FROM oauth_states WHERE state = ? AND provider = ?").get(state, provider) as Record<string, unknown> | undefined;
    if (!row) return null;
    this.db.prepare("DELETE FROM oauth_states WHERE state = ?").run(state);
    if (new Date(String(row.expires_at)).getTime() < Date.now()) return null;
    return {
      state: String(row.state),
      userId: (row.user_id as string | null) ?? null,
      provider: String(row.provider),
      codeVerifier: String(row.code_verifier),
      nonce: (row.nonce as string | null) ?? null,
      redirectTo: (row.redirect_to as string | null) ?? null,
      expiresAt: String(row.expires_at),
    };
  }

  async getProfile(userId: string): Promise<ProfileRecord | null> {
    const row = this.db.prepare("SELECT * FROM profiles WHERE id = ? AND deleted_at IS NULL").get(userId) as Record<string, unknown> | undefined;
    return row ? this.mapProfile(row) : null;
  }

  async updateProfile(
    userId: string,
    patch: Partial<Pick<ProfileRecord, "fullName" | "headline" | "avatarUrl" | "onboardingStep" | "onboardingCompletedAt">>,
  ): Promise<ProfileRecord> {
    await this.ensureUserScaffold(userId);
    const current = (await this.getProfile(userId))!;
    const ts = nowIso();
    this.db.prepare(
      `UPDATE profiles SET
        full_name = ?, headline = ?, avatar_url = ?, onboarding_step = ?, onboarding_completed_at = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      patch.fullName !== undefined ? patch.fullName : current.fullName,
      patch.headline !== undefined ? patch.headline : current.headline,
      patch.avatarUrl !== undefined ? patch.avatarUrl : current.avatarUrl,
      patch.onboardingStep !== undefined ? patch.onboardingStep : current.onboardingStep,
      patch.onboardingCompletedAt !== undefined ? patch.onboardingCompletedAt : current.onboardingCompletedAt,
      ts,
      userId,
    );
    return (await this.getProfile(userId))!;
  }

  async getPreferences(userId: string): Promise<UserPreferencesRecord> {
    await this.ensureUserScaffold(userId);
    const row = this.db.prepare("SELECT * FROM user_preferences WHERE user_id = ?").get(userId) as Record<string, unknown>;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      targetRole: String(row.target_role),
      customRole: (row.custom_role as string | null) ?? null,
      experienceLevel: String(row.experience_level),
      customExperience: (row.custom_experience as string | null) ?? null,
      country: String(row.country),
      preferredCity: (row.preferred_city as string | null) ?? null,
      workMode: row.work_mode as UserPreferencesRecord["workMode"],
      employmentType: (row.employment_type as UserPreferencesRecord["employmentType"]) ?? null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async updatePreferences(
    userId: string,
    patch: Partial<Omit<UserPreferencesRecord, "id" | "userId" | "createdAt" | "updatedAt">>,
  ): Promise<UserPreferencesRecord> {
    const cur = await this.getPreferences(userId);
    this.db.prepare(
      `UPDATE user_preferences SET
        target_role = ?, custom_role = ?, experience_level = ?, custom_experience = ?,
        country = ?, preferred_city = ?, work_mode = ?, employment_type = ?, updated_at = ?
       WHERE user_id = ?`,
    ).run(
      patch.targetRole ?? cur.targetRole,
      patch.customRole !== undefined ? patch.customRole : cur.customRole,
      patch.experienceLevel ?? cur.experienceLevel,
      patch.customExperience !== undefined ? patch.customExperience : cur.customExperience,
      patch.country ?? cur.country,
      patch.preferredCity !== undefined ? patch.preferredCity : cur.preferredCity,
      patch.workMode ?? cur.workMode,
      patch.employmentType !== undefined ? patch.employmentType : cur.employmentType,
      nowIso(),
      userId,
    );
    return this.getPreferences(userId);
  }

  private mapAccount(row: Record<string, unknown>): ConnectedAccountRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      provider: row.provider as PlatformProvider,
      externalUserId: (row.external_user_id as string | null) ?? null,
      usernameOrUrl: (row.username_or_url as string | null) ?? null,
      authMode: row.auth_mode as ConnectedAccountRecord["authMode"],
      status: row.status as ConnectedAccountRecord["status"],
      syncState: (row.sync_state as SyncLifecycleState | undefined) ?? "disconnected",
      cursorOrEtag: (row.cursor_or_etag as string | null) ?? null,
      lastIncrementalSyncAt: (row.last_incremental_sync_at as string | null) ?? null,
      scopes: JSON.parse(String(row.scopes || "[]")) as string[],
      metadata: JSON.parse(String(row.metadata || "{}")) as Record<string, unknown>,
      lastSyncedAt: (row.last_synced_at as string | null) ?? null,
      lastError: (row.last_error as string | null) ?? null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listConnectedAccounts(userId: string): Promise<ConnectedAccountRecord[]> {
    const rows = this.db.prepare("SELECT * FROM connected_accounts WHERE user_id = ? ORDER BY created_at ASC").all(userId) as Record<string, unknown>[];
    return rows.map((r) => this.mapAccount(r));
  }

  async getConnectedAccount(userId: string, accountId: string): Promise<ConnectedAccountRecord | null> {
    const row = this.db.prepare("SELECT * FROM connected_accounts WHERE id = ? AND user_id = ?").get(accountId, userId) as Record<string, unknown> | undefined;
    return row ? this.mapAccount(row) : null;
  }

  async getConnectedAccountByProvider(userId: string, provider: PlatformProvider): Promise<ConnectedAccountRecord | null> {
    const row = this.db.prepare("SELECT * FROM connected_accounts WHERE user_id = ? AND provider = ?").get(userId, provider) as Record<string, unknown> | undefined;
    return row ? this.mapAccount(row) : null;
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
    const existing = await this.getConnectedAccountByProvider(userId, input.provider);
    const ts = nowIso();
    const resolvedSyncState: SyncLifecycleState =
      input.syncState ??
      (input.status === "connected"
        ? "up_to_date"
        : input.status === "needs_attention"
          ? "failed"
          : input.status === "pending"
            ? "connected"
            : "disconnected");

    if (existing) {
      this.db.prepare(
        `UPDATE connected_accounts SET
          external_user_id = ?, username_or_url = ?, auth_mode = ?, status = ?, sync_state = ?, cursor_or_etag = ?, last_incremental_sync_at = ?,
          scopes = ?, metadata = ?, last_synced_at = ?, last_error = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).run(
        input.externalUserId !== undefined ? input.externalUserId : existing.externalUserId,
        input.usernameOrUrl !== undefined ? input.usernameOrUrl : existing.usernameOrUrl,
        input.authMode,
        input.status,
        resolvedSyncState,
        input.cursorOrEtag !== undefined ? input.cursorOrEtag : existing.cursorOrEtag ?? null,
        input.lastIncrementalSyncAt !== undefined
          ? input.lastIncrementalSyncAt
          : existing.lastIncrementalSyncAt ?? null,
        JSON.stringify(input.scopes ?? existing.scopes),
        JSON.stringify(input.metadata ?? existing.metadata),
        input.lastSyncedAt !== undefined ? input.lastSyncedAt : existing.lastSyncedAt,
        input.lastError !== undefined ? input.lastError : existing.lastError,
        ts,
        existing.id,
        userId,
      );
      return (await this.getConnectedAccount(userId, existing.id))!;
    }
    const id = uuid();
    this.db.prepare(
      `INSERT INTO connected_accounts (id, user_id, provider, external_user_id, username_or_url, auth_mode, status, sync_state, cursor_or_etag, last_incremental_sync_at, scopes, metadata, last_synced_at, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      userId,
      input.provider,
      input.externalUserId ?? null,
      input.usernameOrUrl ?? null,
      input.authMode,
      input.status,
      resolvedSyncState,
      input.cursorOrEtag ?? null,
      input.lastIncrementalSyncAt ?? null,
      JSON.stringify(input.scopes ?? []),
      JSON.stringify(input.metadata ?? {}),
      input.lastSyncedAt ?? null,
      input.lastError ?? null,
      ts,
      ts,
    );
    return (await this.getConnectedAccount(userId, id))!;
  }

  async deleteConnectedAccount(userId: string, accountId: string): Promise<void> {
    this.db.prepare("DELETE FROM connected_accounts WHERE id = ? AND user_id = ?").run(accountId, userId);
  }

  async saveEncryptedCredential(
    userId: string,
    connectedAccountId: string,
    payload: { ciphertext: string; iv: string; authTag: string; tokenType?: string; expiresAt?: string | null },
  ): Promise<void> {
    const existing = this.db.prepare("SELECT id FROM encrypted_credentials WHERE connected_account_id = ? AND user_id = ?")
      .get(connectedAccountId, userId) as { id: string } | undefined;
    if (existing) {
      this.db.prepare(
        "UPDATE encrypted_credentials SET ciphertext = ?, iv = ?, auth_tag = ?, token_type = ?, expires_at = ? WHERE id = ?",
      ).run(payload.ciphertext, payload.iv, payload.authTag, payload.tokenType ?? "Bearer", payload.expiresAt ?? null, existing.id);
      return;
    }
    this.db.prepare(
      "INSERT INTO encrypted_credentials (id, connected_account_id, user_id, ciphertext, iv, auth_tag, token_type, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(uuid(), connectedAccountId, userId, payload.ciphertext, payload.iv, payload.authTag, payload.tokenType ?? "Bearer", payload.expiresAt ?? null);
  }

  async getEncryptedCredential(userId: string, connectedAccountId: string): Promise<EncryptedCredentialRecord | null> {
    const row = this.db.prepare("SELECT * FROM encrypted_credentials WHERE connected_account_id = ? AND user_id = ?")
      .get(connectedAccountId, userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      connectedAccountId: String(row.connected_account_id),
      userId: String(row.user_id),
      ciphertext: String(row.ciphertext),
      iv: String(row.iv),
      authTag: String(row.auth_tag),
      tokenType: String(row.token_type),
      expiresAt: (row.expires_at as string | null) ?? null,
    };
  }

  async deleteEncryptedCredential(userId: string, connectedAccountId: string): Promise<void> {
    this.db.prepare("DELETE FROM encrypted_credentials WHERE connected_account_id = ? AND user_id = ?").run(connectedAccountId, userId);
  }

  private mapSyncJob(row: Record<string, unknown>): SyncJobRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      connectedAccountId: String(row.connected_account_id),
      provider: row.provider as PlatformProvider,
      idempotencyKey: String(row.idempotency_key),
      status: row.status as SyncJobRecord["status"],
      attemptCount: Number(row.attempt_count),
      nextRetryAt: (row.next_retry_at as string | null) ?? null,
      startedAt: (row.started_at as string | null) ?? null,
      finishedAt: (row.finished_at as string | null) ?? null,
      recordsSynced: Number(row.records_synced),
      errorMessage: (row.error_message as string | null) ?? null,
      createdAt: String(row.created_at),
    };
  }

  async createSyncJob(
    userId: string,
    input: { connectedAccountId: string; provider: PlatformProvider; idempotencyKey: string },
  ): Promise<SyncJobRecord> {
    const existing = this.db.prepare("SELECT * FROM sync_jobs WHERE idempotency_key = ?").get(input.idempotencyKey) as Record<string, unknown> | undefined;
    if (existing) return this.mapSyncJob(existing);
    const id = uuid();
    this.db.prepare(
      "INSERT INTO sync_jobs (id, user_id, connected_account_id, provider, idempotency_key, status, attempt_count, created_at) VALUES (?, ?, ?, ?, ?, 'queued', 0, ?)",
    ).run(id, userId, input.connectedAccountId, input.provider, input.idempotencyKey, nowIso());
    return (await this.getSyncJob(userId, id))!;
  }

  async getSyncJob(userId: string, jobId: string): Promise<SyncJobRecord | null> {
    const row = this.db.prepare("SELECT * FROM sync_jobs WHERE id = ? AND user_id = ?").get(jobId, userId) as Record<string, unknown> | undefined;
    return row ? this.mapSyncJob(row) : null;
  }

  async listSyncJobs(userId: string, limit = 20): Promise<SyncJobRecord[]> {
    const rows = this.db.prepare("SELECT * FROM sync_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").all(userId, limit) as Record<string, unknown>[];
    return rows.map((r) => this.mapSyncJob(r));
  }

  async claimNextDueSyncJob(): Promise<SyncJobRecord | null> {
    const ts = nowIso();
    const row = this.db.prepare(
      "SELECT * FROM sync_jobs WHERE status = 'queued' AND (next_retry_at IS NULL OR next_retry_at <= ?) ORDER BY created_at ASC LIMIT 1",
    ).get(ts) as Record<string, unknown> | undefined;
    if (!row) return null;
    this.db.prepare("UPDATE sync_jobs SET status = 'running', started_at = ? WHERE id = ? AND status = 'queued'").run(ts, String(row.id));
    const claimed = this.db.prepare("SELECT * FROM sync_jobs WHERE id = ?").get(String(row.id)) as Record<string, unknown>;
    return this.mapSyncJob(claimed);
  }

  async updateSyncJob(
    jobId: string,
    patch: Partial<Pick<SyncJobRecord, "status" | "attemptCount" | "nextRetryAt" | "startedAt" | "finishedAt" | "recordsSynced" | "errorMessage">>,
  ): Promise<void> {
    const row = this.db.prepare("SELECT * FROM sync_jobs WHERE id = ?").get(jobId) as Record<string, unknown> | undefined;
    if (!row) return;
    this.db.prepare(
      `UPDATE sync_jobs SET
        status = ?, attempt_count = ?, next_retry_at = ?, started_at = ?, finished_at = ?, records_synced = ?, error_message = ?
       WHERE id = ?`,
    ).run(
      patch.status ?? String(row.status),
      patch.attemptCount ?? Number(row.attempt_count),
      patch.nextRetryAt !== undefined ? patch.nextRetryAt : (row.next_retry_at as string | null),
      patch.startedAt !== undefined ? patch.startedAt : (row.started_at as string | null),
      patch.finishedAt !== undefined ? patch.finishedAt : (row.finished_at as string | null),
      patch.recordsSynced ?? Number(row.records_synced),
      patch.errorMessage !== undefined ? patch.errorMessage : (row.error_message as string | null),
      jobId,
    );
  }

  async getCareerProfile(userId: string): Promise<CareerProfileRecord> {
    await this.ensureUserScaffold(userId);
    const row = this.db.prepare("SELECT * FROM career_profiles WHERE user_id = ?").get(userId) as Record<string, unknown>;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      summary: (row.summary as string | null) ?? null,
      languages: JSON.parse(String(row.languages || "[]")) as Array<{ name: string; proficiency?: string | null }>,
      readinessScore: Number(row.readiness_score),
      readinessBreakdown: JSON.parse(String(row.readiness_breakdown || "{}")) as ReadinessResult | Record<string, never>,
      lastComputedAt: (row.last_computed_at as string | null) ?? null,
    };
  }

  async updateCareerProfile(
    userId: string,
    patch: { summary?: string | null; languages?: Array<{ name: string; proficiency?: string | null }>; readinessScore?: number; readinessBreakdown?: ReadinessResult; lastComputedAt?: string },
  ): Promise<CareerProfileRecord> {
    const cur = await this.getCareerProfile(userId);
    this.db.prepare(
      "UPDATE career_profiles SET summary = ?, languages = ?, readiness_score = ?, readiness_breakdown = ?, last_computed_at = ? WHERE user_id = ?",
    ).run(
      patch.summary !== undefined ? patch.summary : cur.summary,
      JSON.stringify(patch.languages !== undefined ? patch.languages : cur.languages),
      patch.readinessScore !== undefined ? patch.readinessScore : cur.readinessScore,
      patch.readinessBreakdown !== undefined ? JSON.stringify(patch.readinessBreakdown) : JSON.stringify(cur.readinessBreakdown),
      patch.lastComputedAt ?? cur.lastComputedAt,
      userId,
    );
    return this.getCareerProfile(userId);
  }

  async listExperiences(userId: string): Promise<ExperienceRecord[]> {
    const rows = this.db.prepare("SELECT * FROM experiences WHERE user_id = ? ORDER BY created_at DESC").all(userId) as Record<string, unknown>[];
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
    const id = uuid();
    const ts = nowIso();
    this.db.prepare(
      `INSERT INTO experiences (id, user_id, title, company, location, start_date, end_date, is_current, description, provenance, user_approved, conflict_flagged, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id, userId, input.title, input.company, input.location, input.startDate, input.endDate,
      input.isCurrent ? 1 : 0, input.description, input.provenance, input.userApproved ? 1 : 0, input.conflictFlagged ? 1 : 0, ts, ts,
    );
    return (await this.listExperiences(userId)).find((e) => e.id === id)!;
  }

  async updateExperience(userId: string, id: string, patch: Partial<ExperienceRecord>): Promise<ExperienceRecord | null> {
    const existing = (await this.listExperiences(userId)).find((e) => e.id === id);
    if (!existing) return null;
    this.db.prepare(
      `UPDATE experiences SET title = ?, company = ?, location = ?, start_date = ?, end_date = ?, is_current = ?, description = ?, user_approved = ?, conflict_flagged = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    ).run(
      patch.title ?? existing.title,
      patch.company ?? existing.company,
      patch.location !== undefined ? patch.location : existing.location,
      patch.startDate ?? existing.startDate,
      patch.endDate !== undefined ? patch.endDate : existing.endDate,
      (patch.isCurrent ?? existing.isCurrent) ? 1 : 0,
      patch.description ?? existing.description,
      (patch.userApproved ?? existing.userApproved) ? 1 : 0,
      (patch.conflictFlagged ?? existing.conflictFlagged) ? 1 : 0,
      nowIso(),
      id,
      userId,
    );
    return (await this.listExperiences(userId)).find((e) => e.id === id) ?? null;
  }

  async deleteExperience(userId: string, id: string): Promise<boolean> {
    const res = this.db.prepare("DELETE FROM experiences WHERE id = ? AND user_id = ?").run(id, userId);
    return res.changes > 0;
  }

  async listEducation(userId: string): Promise<EducationRecord[]> {
    const rows = this.db.prepare("SELECT * FROM education WHERE user_id = ? ORDER BY created_at DESC").all(userId) as Record<string, unknown>[];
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
    const id = uuid();
    const ts = nowIso();
    this.db.prepare(
      `INSERT INTO education (id, user_id, institution, degree, field_of_study, start_year, end_year, grade, provenance, user_approved, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, userId, input.institution, input.degree, input.fieldOfStudy, input.startYear, input.endYear, input.grade, input.provenance, input.userApproved ? 1 : 0, ts, ts);
    return (await this.listEducation(userId)).find((e) => e.id === id)!;
  }

  async deleteEducation(userId: string, id: string): Promise<boolean> {
    const res = this.db.prepare("DELETE FROM education WHERE id = ? AND user_id = ?").run(id, userId);
    return res.changes > 0;
  }

  async listUserSkills(userId: string): Promise<UserSkillRecord[]> {
    const rows = this.db.prepare(
      `SELECT us.*, s.name, s.category FROM user_skills us
       JOIN skills s ON s.id = us.skill_id
       WHERE us.user_id = ? ORDER BY us.evidence_count DESC, s.name ASC`,
    ).all(userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      skillId: String(r.skill_id),
      name: String(r.name),
      category: String(r.category),
      level: r.level as SkillLevel,
      evidenceCount: Number(r.evidence_count),
      provenance: r.provenance as ProvenanceType,
      userApproved: Boolean(r.user_approved),
    }));
  }

  async upsertUserSkill(
    userId: string,
    input: { name: string; category?: string; level: SkillLevel; evidenceCount?: number; provenance: ProvenanceType; userApproved?: boolean },
  ): Promise<UserSkillRecord> {
    const cleanName = input.name.trim();
    let skillRow = this.db.prepare("SELECT * FROM skills WHERE lower(name) = lower(?)").get(cleanName) as Record<string, unknown> | undefined;
    if (!skillRow) {
      const skillId = uuid();
      this.db.prepare("INSERT INTO skills (id, name, category) VALUES (?, ?, ?)").run(skillId, cleanName, input.category ?? "general");
      skillRow = { id: skillId, name: cleanName, category: input.category ?? "general" };
    }
    const skillId = String(skillRow.id);
    const existing = this.db.prepare("SELECT * FROM user_skills WHERE user_id = ? AND skill_id = ?").get(userId, skillId) as Record<string, unknown> | undefined;
    if (existing) {
      const nextCount = Math.max(Number(existing.evidence_count), input.evidenceCount ?? 1);
      const nextLevel = nextCount >= 2 && input.level === "developing" ? "strong" : input.level;
      this.db.prepare(
        "UPDATE user_skills SET level = ?, evidence_count = ?, provenance = ?, user_approved = ? WHERE id = ?",
      ).run(nextLevel, nextCount, input.provenance, (input.userApproved ?? true) ? 1 : 0, String(existing.id));
    } else {
      this.db.prepare(
        "INSERT INTO user_skills (id, user_id, skill_id, level, evidence_count, provenance, user_approved) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).run(uuid(), userId, skillId, input.level, input.evidenceCount ?? 1, input.provenance, (input.userApproved ?? true) ? 1 : 0);
    }
    return (await this.listUserSkills(userId)).find((s) => s.skillId === skillId)!;
  }

  async deleteUserSkill(userId: string, userSkillId: string): Promise<boolean> {
    const res = this.db.prepare("DELETE FROM user_skills WHERE id = ? AND user_id = ?").run(userSkillId, userId);
    return res.changes > 0;
  }

  private mapProject(r: Record<string, unknown>): ProjectRecord {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      description: String(r.description),
      techStack: JSON.parse(String(r.tech_stack || "[]")) as string[],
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
    const rows = this.db.prepare("SELECT * FROM projects WHERE user_id = ? ORDER BY stars DESC, created_at DESC").all(userId) as Record<string, unknown>[];
    return rows.map((r) => this.mapProject(r));
  }

  async upsertProjectByExternalId(
    userId: string,
    input: Omit<ProjectRecord, "id" | "userId" | "createdAt" | "updatedAt">,
  ): Promise<{ record: ProjectRecord; created: boolean }> {
    if (input.externalId) {
      const existing = this.db.prepare("SELECT * FROM projects WHERE user_id = ? AND external_id = ?").get(userId, input.externalId) as Record<string, unknown> | undefined;
      if (existing) {
        this.db.prepare(
          "UPDATE projects SET title = ?, description = ?, tech_stack = ?, repo_url = ?, live_url = ?, stars = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        ).run(
          input.title, input.description, JSON.stringify(input.techStack), input.repoUrl, input.liveUrl, input.stars, nowIso(), String(existing.id), userId,
        );
        const updated = this.db.prepare("SELECT * FROM projects WHERE id = ?").get(String(existing.id)) as Record<string, unknown>;
        return { record: this.mapProject(updated), created: false };
      }
    }
    const created = await this.createProject(userId, input);
    return { record: created, created: true };
  }

  async createProject(userId: string, input: Omit<ProjectRecord, "id" | "userId" | "createdAt" | "updatedAt">): Promise<ProjectRecord> {
    const id = uuid();
    const ts = nowIso();
    this.db.prepare(
      `INSERT INTO projects (id, user_id, title, description, tech_stack, repo_url, live_url, stars, external_id, provenance, user_approved, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id, userId, input.title, input.description, JSON.stringify(input.techStack), input.repoUrl, input.liveUrl,
      input.stars, input.externalId, input.provenance, input.userApproved ? 1 : 0, ts, ts,
    );
    return (await this.listProjects(userId)).find((p) => p.id === id)!;
  }

  async updateProject(userId: string, id: string, patch: Partial<ProjectRecord>): Promise<ProjectRecord | null> {
    const existing = (await this.listProjects(userId)).find((p) => p.id === id);
    if (!existing) return null;
    this.db.prepare(
      "UPDATE projects SET title = ?, description = ?, tech_stack = ?, repo_url = ?, live_url = ?, stars = ?, user_approved = ?, updated_at = ? WHERE id = ? AND user_id = ?",
    ).run(
      patch.title ?? existing.title,
      patch.description ?? existing.description,
      JSON.stringify(patch.techStack ?? existing.techStack),
      patch.repoUrl !== undefined ? patch.repoUrl : existing.repoUrl,
      patch.liveUrl !== undefined ? patch.liveUrl : existing.liveUrl,
      patch.stars ?? existing.stars,
      (patch.userApproved ?? existing.userApproved) ? 1 : 0,
      nowIso(),
      id,
      userId,
    );
    return (await this.listProjects(userId)).find((p) => p.id === id) ?? null;
  }

  async deleteProject(userId: string, id: string): Promise<boolean> {
    const res = this.db.prepare("DELETE FROM projects WHERE id = ? AND user_id = ?").run(id, userId);
    return res.changes > 0;
  }

  async listCodingStats(userId: string): Promise<CodingStatRecord[]> {
    const rows = this.db.prepare("SELECT * FROM coding_stats WHERE user_id = ? ORDER BY fetched_at DESC").all(userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      provider: r.provider as PlatformProvider,
      handle: String(r.handle),
      metrics: JSON.parse(String(r.metrics || "{}")) as Record<string, unknown>,
      fetchedAt: String(r.fetched_at),
    }));
  }

  async upsertCodingStat(userId: string, input: { provider: PlatformProvider; handle: string; metrics: Record<string, unknown> }): Promise<CodingStatRecord> {
    const existing = this.db.prepare("SELECT * FROM coding_stats WHERE user_id = ? AND provider = ?").get(userId, input.provider) as Record<string, unknown> | undefined;
    const ts = nowIso();
    if (existing) {
      this.db.prepare("UPDATE coding_stats SET handle = ?, metrics = ?, fetched_at = ? WHERE id = ?")
        .run(input.handle, JSON.stringify(input.metrics), ts, String(existing.id));
    } else {
      this.db.prepare("INSERT INTO coding_stats (id, user_id, provider, handle, metrics, fetched_at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(uuid(), userId, input.provider, input.handle, JSON.stringify(input.metrics), ts);
    }
    return (await this.listCodingStats(userId)).find((s) => s.provider === input.provider)!;
  }

  async listAchievements(userId: string): Promise<AchievementRecord[]> {
    const rows = this.db.prepare("SELECT * FROM achievements WHERE user_id = ? ORDER BY created_at DESC").all(userId) as Record<string, unknown>[];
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
    const id = uuid();
    const ts = nowIso();
    this.db.prepare(
      "INSERT INTO achievements (id, user_id, title, issuer_or_event, type, awarded_at, credential_url, provenance, user_approved, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, userId, input.title, input.issuerOrEvent, input.type, input.awardedAt, input.credentialUrl, input.provenance, input.userApproved ? 1 : 0, ts);
    return (await this.listAchievements(userId)).find((a) => a.id === id)!;
  }

  async deleteAchievement(userId: string, id: string): Promise<boolean> {
    const res = this.db.prepare("DELETE FROM achievements WHERE id = ? AND user_id = ?").run(id, userId);
    return res.changes > 0;
  }

  async listEvidenceSources(userId: string): Promise<EvidenceSourceRecord[]> {
    const rows = this.db.prepare("SELECT * FROM evidence_sources WHERE user_id = ? ORDER BY collected_at DESC").all(userId) as Record<string, unknown>[];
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
    const existing = this.db.prepare(
      "SELECT * FROM evidence_sources WHERE user_id = ? AND entity_type = ? AND entity_id = ? AND provider = ?",
    ).get(userId, input.entityType, input.entityId, input.provider) as Record<string, unknown> | undefined;
    if (existing) {
      this.db.prepare(
        "UPDATE evidence_sources SET external_record_id = ?, source_url = ?, last_verified_at = ?, confidence_status = ?, user_approved = ? WHERE id = ?",
      ).run(input.externalRecordId, input.sourceUrl, input.lastVerifiedAt, input.confidenceStatus, input.userApproved ? 1 : 0, String(existing.id));
      return (await this.listEvidenceSources(userId)).find((e) => e.id === String(existing.id))!;
    }
    const id = uuid();
    this.db.prepare(
      "INSERT INTO evidence_sources (id, user_id, entity_type, entity_id, provider, external_record_id, source_url, collected_at, last_verified_at, confidence_status, user_approved) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, userId, input.entityType, input.entityId, input.provider, input.externalRecordId, input.sourceUrl, input.collectedAt, input.lastVerifiedAt, input.confidenceStatus, input.userApproved ? 1 : 0);
    return (await this.listEvidenceSources(userId)).find((e) => e.id === id)!;
  }

  async listResumes(userId: string): Promise<ResumeRecord[]> {
    const rows = this.db.prepare("SELECT * FROM resumes WHERE user_id = ? ORDER BY updated_at DESC").all(userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      targetRole: String(r.target_role),
      activeVersionId: (r.active_version_id as string | null) ?? null,
      sectionOrder: JSON.parse(String(r.section_order)) as string[],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async getResume(userId: string, resumeId: string): Promise<ResumeRecord | null> {
    return (await this.listResumes(userId)).find((r) => r.id === resumeId) ?? null;
  }

  async createResume(userId: string, input: { title: string; targetRole: string; sectionOrder: string[] }): Promise<ResumeRecord> {
    const id = uuid();
    const ts = nowIso();
    this.db.prepare(
      "INSERT INTO resumes (id, user_id, title, target_role, section_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(id, userId, input.title, input.targetRole, JSON.stringify(input.sectionOrder), ts, ts);
    return (await this.getResume(userId, id))!;
  }

  async updateResume(
    userId: string,
    resumeId: string,
    patch: Partial<Pick<ResumeRecord, "title" | "targetRole" | "activeVersionId" | "sectionOrder">>,
  ): Promise<ResumeRecord | null> {
    const existing = await this.getResume(userId, resumeId);
    if (!existing) return null;
    this.db.prepare(
      "UPDATE resumes SET title = ?, target_role = ?, active_version_id = ?, section_order = ?, updated_at = ? WHERE id = ? AND user_id = ?",
    ).run(
      patch.title ?? existing.title,
      patch.targetRole ?? existing.targetRole,
      patch.activeVersionId !== undefined ? patch.activeVersionId : existing.activeVersionId,
      JSON.stringify(patch.sectionOrder ?? existing.sectionOrder),
      nowIso(),
      resumeId,
      userId,
    );
    return this.getResume(userId, resumeId);
  }

  async deleteResume(userId: string, resumeId: string): Promise<boolean> {
    const res = this.db.prepare("DELETE FROM resumes WHERE id = ? AND user_id = ?").run(resumeId, userId);
    return res.changes > 0;
  }

  async listResumeVersions(userId: string, resumeId: string): Promise<ResumeVersionRecord[]> {
    const rows = this.db.prepare("SELECT * FROM resume_versions WHERE resume_id = ? AND user_id = ? ORDER BY version_number DESC")
      .all(resumeId, userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      resumeId: String(r.resume_id),
      userId: String(r.user_id),
      versionNumber: Number(r.version_number),
      targetRole: String(r.target_role),
      changeSummary: String(r.change_summary),
      approvalState: r.approval_state as ResumeVersionRecord["approvalState"],
      content: JSON.parse(String(r.content)) as ResumeContent,
      pdfStoragePath: (r.pdf_storage_path as string | null) ?? null,
      createdAt: String(r.created_at),
    }));
  }

  async getResumeVersion(userId: string, versionId: string): Promise<ResumeVersionRecord | null> {
    const row = this.db.prepare("SELECT * FROM resume_versions WHERE id = ? AND user_id = ?").get(versionId, userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      resumeId: String(row.resume_id),
      userId: String(row.user_id),
      versionNumber: Number(row.version_number),
      targetRole: String(row.target_role),
      changeSummary: String(row.change_summary),
      approvalState: row.approval_state as ResumeVersionRecord["approvalState"],
      content: JSON.parse(String(row.content)) as ResumeContent,
      pdfStoragePath: (row.pdf_storage_path as string | null) ?? null,
      createdAt: String(row.created_at),
    };
  }

  async createResumeVersion(userId: string, input: Omit<ResumeVersionRecord, "id" | "userId" | "createdAt">): Promise<ResumeVersionRecord> {
    const id = uuid();
    this.db.prepare(
      `INSERT INTO resume_versions (id, resume_id, user_id, version_number, target_role, change_summary, approval_state, content, pdf_storage_path, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id, input.resumeId, userId, input.versionNumber, input.targetRole, input.changeSummary, input.approvalState,
      JSON.stringify(input.content), input.pdfStoragePath, nowIso(),
    );
    return (await this.getResumeVersion(userId, id))!;
  }

  async listResumeSuggestions(userId: string, resumeId?: string): Promise<ResumeSuggestionRecord[]> {
    const rows = resumeId
      ? (this.db.prepare("SELECT * FROM resume_suggestions WHERE user_id = ? AND resume_id = ? ORDER BY created_at DESC").all(userId, resumeId) as Record<string, unknown>[])
      : (this.db.prepare("SELECT * FROM resume_suggestions WHERE user_id = ? ORDER BY created_at DESC").all(userId) as Record<string, unknown>[]);
    return rows.map((r) => ({
      id: String(r.id),
      resumeId: String(r.resume_id),
      userId: String(r.user_id),
      evidenceSourceId: (r.evidence_source_id as string | null) ?? null,
      section: String(r.section),
      title: String(r.title),
      sourceLabel: String(r.source_label),
      proposedContent: JSON.parse(String(r.proposed_content)) as Record<string, unknown>,
      status: r.status as ResumeSuggestionRecord["status"],
      createdAt: String(r.created_at),
    }));
  }

  async createResumeSuggestion(userId: string, input: Omit<ResumeSuggestionRecord, "id" | "userId" | "createdAt">): Promise<ResumeSuggestionRecord> {
    const id = uuid();
    this.db.prepare(
      `INSERT INTO resume_suggestions (id, resume_id, user_id, evidence_source_id, section, title, source_label, proposed_content, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, input.resumeId, userId, input.evidenceSourceId, input.section, input.title, input.sourceLabel, JSON.stringify(input.proposedContent), input.status, nowIso());
    return (await this.getResumeSuggestion(userId, id))!;
  }

  async getResumeSuggestion(userId: string, suggestionId: string): Promise<ResumeSuggestionRecord | null> {
    return (await this.listResumeSuggestions(userId)).find((s) => s.id === suggestionId) ?? null;
  }

  async updateResumeSuggestionStatus(
    userId: string,
    suggestionId: string,
    status: ResumeSuggestionRecord["status"],
  ): Promise<ResumeSuggestionRecord | null> {
    const res = this.db.prepare("UPDATE resume_suggestions SET status = ? WHERE id = ? AND user_id = ?").run(status, suggestionId, userId);
    if (res.changes === 0) return null;
    return this.getResumeSuggestion(userId, suggestionId);
  }

  async createAtsAnalysis(userId: string, input: Omit<AtsAnalysisRecord, "id" | "userId" | "createdAt">): Promise<AtsAnalysisRecord> {
    const id = uuid();
    this.db.prepare(
      "INSERT INTO ats_analyses (id, user_id, resume_version_id, job_title, job_description, overall_score, result, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, userId, input.resumeVersionId, input.jobTitle, input.jobDescription, input.overallScore, JSON.stringify(input.result), nowIso());
    return (await this.getAtsAnalysis(userId, id))!;
  }

  async listAtsAnalyses(userId: string): Promise<AtsAnalysisRecord[]> {
    const rows = this.db.prepare("SELECT * FROM ats_analyses WHERE user_id = ? ORDER BY created_at DESC").all(userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      resumeVersionId: (r.resume_version_id as string | null) ?? null,
      jobTitle: (r.job_title as string | null) ?? null,
      jobDescription: String(r.job_description),
      overallScore: Number(r.overall_score),
      result: JSON.parse(String(r.result)) as AtsAnalysisResult,
      createdAt: String(r.created_at),
    }));
  }

  async getAtsAnalysis(userId: string, id: string): Promise<AtsAnalysisRecord | null> {
    return (await this.listAtsAnalyses(userId)).find((a) => a.id === id) ?? null;
  }

  private mapJobListingRow(r: Record<string, unknown>): JobListingRecord {
    const requiredSkills = JSON.parse(String(r.required_skills || "[]")) as string[];
    const parsedReqs = r.requirements ? (JSON.parse(String(r.requirements || "[]")) as string[]) : [];
    const sourceType = r.source_type === "user_submitted" ? "user_submitted" : "authorized_api";
    const remoteType = (r.remote_type as JobRemoteType | undefined) ?? (r.work_mode as JobRemoteType) ?? "unknown";
    const source = (r.source_provider as JobProviderSource | undefined) ?? (sourceType === "user_submitted" ? "user_submitted" : "remotive");
    return {
      id: String(r.id),
      userId: (r.user_id as string | null) ?? null,
      sourceType,
      externalId: (r.external_id as string | null) ?? null,
      title: String(r.title),
      company: String(r.company),
      location: String(r.location),
      remoteType,
      workMode: r.work_mode as JobListingRecord["workMode"],
      employmentType: r.employment_type as JobListingRecord["employmentType"],
      requiredSkills,
      requirements: parsedReqs.length > 0 ? parsedReqs : requiredSkills,
      description: String(r.description),
      salaryMin: typeof r.salary_min === "number" ? r.salary_min : null,
      salaryMax: typeof r.salary_max === "number" ? r.salary_max : null,
      currency: (r.currency as string | null) ?? null,
      postedAt: (r.posted_at as string | null) ?? String(r.created_at),
      expiresAt: (r.expires_at as string | null) ?? null,
      source,
      sourceUrl: (r.source_url as string | null) ?? ((r.apply_url as string | null) ?? null),
      applyUrl: (r.apply_url as string | null) ?? null,
      isVerified: Boolean(r.is_verified),
      lastFetchedAt: (r.last_fetched_at as string | null) ?? null,
      createdAt: String(r.created_at),
    };
  }

  async listJobs(
    userId: string,
    filters?: JobListingFilterInput,
  ): Promise<JobListingRecord[]> {
    const rows = this.db.prepare(
      "SELECT * FROM job_listings WHERE source_type != 'dev_sample' AND (user_id IS NULL OR user_id = ?) ORDER BY COALESCE(posted_at, created_at) DESC",
    ).all(userId) as Record<string, unknown>[];
    return rows
      .map((r) => this.mapJobListingRow(r))
      .filter((job) => matchesJobFilters(job, filters));
  }

  async getJob(userId: string, jobId: string): Promise<JobListingRecord | null> {
    const row = this.db
      .prepare("SELECT * FROM job_listings WHERE id = ? AND source_type != 'dev_sample' AND (user_id IS NULL OR user_id = ?) LIMIT 1")
      .get(jobId, userId) as Record<string, unknown> | undefined;
    return row ? this.mapJobListingRow(row) : null;
  }

  async createSubmittedJob(
    userId: string,
    input: CreateSubmittedJobInput,
  ): Promise<JobListingRecord> {
    const id = uuid();
    const now = nowIso();
    this.db.prepare(
      `INSERT INTO job_listings (
        id, user_id, source_type, external_id, title, company, location, remote_type,
        work_mode, employment_type, required_skills, requirements, description,
        salary_min, salary_max, currency, posted_at, expires_at, source_provider,
        source_url, apply_url, is_verified, last_fetched_at, created_at
      ) VALUES (?, ?, 'user_submitted', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'user_submitted', ?, ?, 0, ?, ?)`,
    ).run(
      id,
      userId,
      input.title,
      input.company,
      input.location,
      input.workMode,
      input.workMode,
      input.employmentType,
      JSON.stringify(input.requiredSkills),
      JSON.stringify(input.requiredSkills),
      input.description,
      input.salaryMin ?? null,
      input.salaryMax ?? null,
      input.currency ?? null,
      now,
      input.applyUrl ?? null,
      input.applyUrl ?? null,
      now,
      now,
    );
    return (await this.getJob(userId, id))!;
  }

  async upsertAggregatedJobs(jobs: UpsertAggregatedJobInput[]): Promise<number> {
    const now = nowIso();
    let count = 0;
    const findExisting = this.db.prepare(
      "SELECT id FROM job_listings WHERE source_provider = ? AND external_id = ? LIMIT 1",
    );
    const updateStmt = this.db.prepare(
      `UPDATE job_listings SET
        title = ?, company = ?, location = ?, remote_type = ?, work_mode = ?,
        employment_type = ?, required_skills = ?, requirements = ?, description = ?,
        salary_min = ?, salary_max = ?, currency = ?, posted_at = ?, expires_at = ?,
        source_url = ?, apply_url = ?, is_verified = ?, last_fetched_at = ?
      WHERE id = ?`,
    );
    const insertStmt = this.db.prepare(
      `INSERT INTO job_listings (
        id, user_id, source_type, external_id, title, company, location, remote_type,
        work_mode, employment_type, required_skills, requirements, description,
        salary_min, salary_max, currency, posted_at, expires_at, source_provider,
        source_url, apply_url, is_verified, last_fetched_at, created_at
      ) VALUES (?, NULL, 'authorized_api', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const job of jobs) {
      if (!job.externalId) continue;
      const existing = findExisting.get(job.source, job.externalId) as { id: string } | undefined;
      const reqJson = JSON.stringify(job.requirements.length > 0 ? job.requirements : job.requiredSkills);
      const skillsJson = JSON.stringify(job.requiredSkills);
      const fetchedAt = job.lastFetchedAt ?? now;
      if (existing) {
        updateStmt.run(
          job.title,
          job.company,
          job.location,
          job.remoteType,
          job.workMode,
          job.employmentType,
          skillsJson,
          reqJson,
          job.description,
          job.salaryMin,
          job.salaryMax,
          job.currency,
          job.postedAt,
          job.expiresAt,
          job.sourceUrl,
          job.applyUrl,
          job.isVerified ? 1 : 0,
          fetchedAt,
          existing.id,
        );
      } else {
        insertStmt.run(
          uuid(),
          job.externalId,
          job.title,
          job.company,
          job.location,
          job.remoteType,
          job.workMode,
          job.employmentType,
          skillsJson,
          reqJson,
          job.description,
          job.salaryMin,
          job.salaryMax,
          job.currency,
          job.postedAt,
          job.expiresAt,
          job.source,
          job.sourceUrl,
          job.applyUrl,
          job.isVerified ? 1 : 0,
          fetchedAt,
          job.postedAt ?? now,
        );
      }
      count += 1;
    }
    return count;
  }

  async purgeExpiredJobs(isoCutoff: string = nowIso()): Promise<number> {
    const res = this.db
      .prepare("DELETE FROM job_listings WHERE source_type = 'authorized_api' AND expires_at IS NOT NULL AND expires_at <= ?")
      .run(isoCutoff);
    return Number(res.changes ?? 0);
  }

  async listSavedJobIds(userId: string): Promise<string[]> {
    const rows = this.db.prepare("SELECT job_listing_id FROM saved_jobs WHERE user_id = ?").all(userId) as Array<{ job_listing_id: string }>;
    return rows.map((r) => r.job_listing_id);
  }

  async saveJob(userId: string, jobId: string): Promise<void> {
    this.db.prepare("INSERT OR IGNORE INTO saved_jobs (id, user_id, job_listing_id, created_at) VALUES (?, ?, ?, ?)")
      .run(uuid(), userId, jobId, nowIso());
  }

  async unsaveJob(userId: string, jobId: string): Promise<void> {
    this.db.prepare("DELETE FROM saved_jobs WHERE user_id = ? AND job_listing_id = ?").run(userId, jobId);
  }

  async listRoadmaps(userId: string): Promise<CareerRoadmapRecord[]> {
    const maps = this.db.prepare("SELECT * FROM career_roadmaps WHERE user_id = ? ORDER BY created_at DESC").all(userId) as Record<string, unknown>[];
    return maps.map((m) => {
      const tasks = this.db.prepare("SELECT * FROM roadmap_tasks WHERE roadmap_id = ? AND user_id = ? ORDER BY sort_order ASC")
        .all(String(m.id), userId) as Record<string, unknown>[];
      return {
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
      };
    });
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
    const roadmapId = uuid();
    this.db.prepare("INSERT INTO career_roadmaps (id, user_id, target_role, plan_type, title, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(roadmapId, userId, input.targetRole, input.planType, input.title, nowIso());
    for (const task of input.tasks) {
      this.db.prepare(
        "INSERT INTO roadmap_tasks (id, roadmap_id, user_id, sort_order, title, description, evidence_goal, completed) VALUES (?, ?, ?, ?, ?, ?, ?, 0)",
      ).run(uuid(), roadmapId, userId, task.sortOrder, task.title, task.description, task.evidenceGoal ?? null);
    }
    return (await this.listRoadmaps(userId)).find((r) => r.id === roadmapId)!;
  }

  async toggleRoadmapTask(userId: string, taskId: string, completed: boolean): Promise<boolean> {
    const res = this.db.prepare("UPDATE roadmap_tasks SET completed = ? WHERE id = ? AND user_id = ?").run(completed ? 1 : 0, taskId, userId);
    return res.changes > 0;
  }

  async listAiConversations(userId: string): Promise<AiConversationRecord[]> {
    const rows = this.db.prepare("SELECT * FROM ai_conversations WHERE user_id = ? ORDER BY updated_at DESC").all(userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async createAiConversation(userId: string, title = "Career Copilot"): Promise<AiConversationRecord> {
    const id = uuid();
    const ts = nowIso();
    this.db.prepare("INSERT INTO ai_conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, userId, title, ts, ts);
    return (await this.listAiConversations(userId)).find((c) => c.id === id)!;
  }

  async getAiConversation(userId: string, conversationId: string): Promise<{ conversation: AiConversationRecord; messages: AiMessageRecord[] } | null> {
    const conv = (await this.listAiConversations(userId)).find((c) => c.id === conversationId);
    if (!conv) return null;
    const rows = this.db.prepare("SELECT * FROM ai_messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC")
      .all(conversationId, userId) as Record<string, unknown>[];
    return {
      conversation: conv,
      messages: rows.map((r) => ({
        id: String(r.id),
        conversationId: String(r.conversation_id),
        userId: String(r.user_id),
        role: r.role as "user" | "assistant",
        content: String(r.content),
        contextSummary: JSON.parse(String(r.context_summary || "{}")) as Record<string, unknown>,
        evidenceRefs: JSON.parse(String(r.evidence_refs || "[]")) as Array<{ label: string; source: string }>,
        createdAt: String(r.created_at),
      })),
    };
  }

  async deleteAiConversation(userId: string, conversationId: string): Promise<boolean> {
    const res = this.db.prepare("DELETE FROM ai_conversations WHERE id = ? AND user_id = ?").run(conversationId, userId);
    return res.changes > 0;
  }

  async addAiMessage(userId: string, input: Omit<AiMessageRecord, "id" | "userId" | "createdAt">): Promise<AiMessageRecord> {
    const id = uuid();
    const ts = nowIso();
    this.db.prepare(
      "INSERT INTO ai_messages (id, conversation_id, user_id, role, content, context_summary, evidence_refs, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, input.conversationId, userId, input.role, input.content, JSON.stringify(input.contextSummary), JSON.stringify(input.evidenceRefs), ts);
    this.db.prepare("UPDATE ai_conversations SET updated_at = ? WHERE id = ? AND user_id = ?").run(ts, input.conversationId, userId);
    const conv = await this.getAiConversation(userId, input.conversationId);
    return conv!.messages.find((m) => m.id === id)!;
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
      fileSizeBytes: r.file_size_bytes !== null && r.file_size_bytes !== undefined ? Number(r.file_size_bytes) : null,
      rawCharCount: Number(r.raw_char_count ?? 0),
      transientInputText: (r.transient_input_text as string | null) ?? null,
      structuredPayload: JSON.parse(String(r.structured_payload || "{}")) as Partial<StructuredProfileExtraction> | Record<string, never>,
      missingCategories: JSON.parse(String(r.missing_categories || "[]")) as string[],
      warnings: JSON.parse(String(r.warnings || "[]")) as string[],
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
      normalizedValue: JSON.parse(String(r.normalized_value || "{}")),
      source: r.source as ProfileImportSource,
      confidenceScore: Number(r.confidence_score ?? 0.75),
      reviewStatus: r.review_status as ProfileImportRecordStatus,
      isDuplicate: Boolean(r.is_duplicate),
      duplicateOf: (r.duplicate_of as string | null) ?? null,
      duplicateReason: (r.duplicate_reason as string | null) ?? null,
      warnings: JSON.parse(String(r.warnings || "[]")) as string[],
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
    const id = uuid();
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO profile_import_jobs
         (id, user_id, source, status, consent_accepted, consent_accepted_at, file_name, file_mime_type, file_size_bytes, raw_char_count, transient_input_text, structured_payload, missing_categories, warnings, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', '[]', '[]', ?, ?)`,
      )
      .run(
        id,
        userId,
        input.source,
        input.status,
        input.consentAccepted ? 1 : 0,
        input.consentAcceptedAt,
        input.fileName ?? null,
        input.fileMimeType ?? null,
        input.fileSizeBytes ?? null,
        input.rawCharCount,
        input.transientInputText ?? null,
        ts,
        ts,
      );
    return (await this.getProfileImportJob(userId, id))!;
  }

  async getProfileImportJob(userId: string, jobId: string): Promise<ProfileImportJobRecord | null> {
    const row = this.db
      .prepare("SELECT * FROM profile_import_jobs WHERE id = ? AND user_id = ?")
      .get(jobId, userId) as Record<string, unknown> | undefined;
    return row ? this.mapImportJob(row) : null;
  }

  async listProfileImportJobs(userId: string, limit = 20): Promise<ProfileImportJobRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM profile_import_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?")
      .all(userId, limit) as Record<string, unknown>[];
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
    const cur = await this.getProfileImportJob(userId, jobId);
    if (!cur) return null;
    this.db
      .prepare(
        `UPDATE profile_import_jobs SET
         status = ?, transient_input_text = ?, structured_payload = ?, missing_categories = ?, warnings = ?, error_message = ?, completed_at = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        patch.status ?? cur.status,
        patch.transientInputText !== undefined ? patch.transientInputText : cur.transientInputText,
        patch.structuredPayload !== undefined
          ? JSON.stringify(patch.structuredPayload)
          : JSON.stringify(cur.structuredPayload),
        patch.missingCategories !== undefined
          ? JSON.stringify(patch.missingCategories)
          : JSON.stringify(cur.missingCategories),
        patch.warnings !== undefined ? JSON.stringify(patch.warnings) : JSON.stringify(cur.warnings),
        patch.errorMessage !== undefined ? patch.errorMessage : cur.errorMessage,
        patch.completedAt !== undefined ? patch.completedAt : cur.completedAt,
        nowIso(),
        jobId,
        userId,
      );
    return this.getProfileImportJob(userId, jobId);
  }

  async deleteProfileImportJob(userId: string, jobId: string): Promise<boolean> {
    const res = this.db
      .prepare("DELETE FROM profile_import_jobs WHERE id = ? AND user_id = ?")
      .run(jobId, userId);
    return res.changes > 0;
  }

  async replaceProfileImportRecords(
    userId: string,
    jobId: string,
    records: Array<Omit<ProfileImportRecordRow, "id" | "jobId" | "userId" | "createdAt" | "updatedAt">>,
  ): Promise<ProfileImportRecordRow[]> {
    this.db.prepare("DELETE FROM profile_import_records WHERE job_id = ? AND user_id = ?").run(jobId, userId);
    const ts = nowIso();
    const stmt = this.db.prepare(
      `INSERT INTO profile_import_records
       (id, job_id, user_id, category, original_value, normalized_value, source, confidence_score, review_status, is_duplicate, duplicate_of, duplicate_reason, warnings, applied_entity_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const rec of records) {
      stmt.run(
        uuid(),
        jobId,
        userId,
        rec.category,
        rec.originalValue,
        JSON.stringify(rec.normalizedValue),
        rec.source,
        rec.confidenceScore,
        rec.reviewStatus,
        rec.isDuplicate ? 1 : 0,
        rec.duplicateOf ?? null,
        rec.duplicateReason ?? null,
        JSON.stringify(rec.warnings ?? []),
        rec.appliedEntityId ?? null,
        ts,
        ts,
      );
    }
    return this.listProfileImportRecords(userId, jobId);
  }

  async listProfileImportRecords(userId: string, jobId: string): Promise<ProfileImportRecordRow[]> {
    const rows = this.db
      .prepare("SELECT * FROM profile_import_records WHERE job_id = ? AND user_id = ? ORDER BY created_at ASC, rowid ASC")
      .all(jobId, userId) as Record<string, unknown>[];
    return rows.map((r) => this.mapImportRecord(r));
  }

  async getProfileImportRecord(
    userId: string,
    jobId: string,
    recordId: string,
  ): Promise<ProfileImportRecordRow | null> {
    const row = this.db
      .prepare("SELECT * FROM profile_import_records WHERE id = ? AND job_id = ? AND user_id = ?")
      .get(recordId, jobId, userId) as Record<string, unknown> | undefined;
    return row ? this.mapImportRecord(row) : null;
  }

  async updateProfileImportRecord(
    userId: string,
    jobId: string,
    recordId: string,
    patch: Partial<Pick<ProfileImportRecordRow, "reviewStatus" | "normalizedValue" | "appliedEntityId" | "warnings">>,
  ): Promise<ProfileImportRecordRow | null> {
    const cur = await this.getProfileImportRecord(userId, jobId, recordId);
    if (!cur) return null;
    this.db
      .prepare(
        `UPDATE profile_import_records SET
         review_status = ?, normalized_value = ?, applied_entity_id = ?, warnings = ?, updated_at = ?
         WHERE id = ? AND job_id = ? AND user_id = ?`,
      )
      .run(
        patch.reviewStatus ?? cur.reviewStatus,
        patch.normalizedValue !== undefined
          ? JSON.stringify(patch.normalizedValue)
          : JSON.stringify(cur.normalizedValue),
        patch.appliedEntityId !== undefined ? patch.appliedEntityId : cur.appliedEntityId,
        patch.warnings !== undefined ? JSON.stringify(patch.warnings) : JSON.stringify(cur.warnings),
        nowIso(),
        recordId,
        jobId,
        userId,
      );
    return this.getProfileImportRecord(userId, jobId, recordId);
  }

  async deleteUserAndAllData(userId: string): Promise<void> {
    this.db.prepare("DELETE FROM profiles WHERE id = ?").run(userId);
  }

  async setUserRole(userId: string, role: "user" | "admin"): Promise<void> {
    this.db.prepare("UPDATE profiles SET role = ?, updated_at = ? WHERE id = ?").run(role, nowIso(), userId);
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
      topics: JSON.parse(String(r.topics || "[]")) as string[],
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
      analysisReport: r.analysis_report
        ? (JSON.parse(String(r.analysis_report)) as GitHubProjectIntelligenceReport)
        : null,
      fileTreeSummary: JSON.parse(String(r.file_tree_summary || "[]")) as string[],
      evidenceUrls: JSON.parse(String(r.evidence_urls || "[]")) as string[],
      userApproved: Boolean(r.user_approved),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async upsertGitHubRepository(
    userId: string,
    input: Omit<GitHubRepositoryRecord, "id" | "userId" | "createdAt" | "updatedAt">,
  ): Promise<GitHubRepositoryRecord> {
    const existing = this.db
      .prepare("SELECT * FROM github_repositories WHERE user_id = ? AND external_id = ?")
      .get(userId, input.externalId) as Record<string, unknown> | undefined;
    const ts = nowIso();
    if (existing) {
      this.db
        .prepare(
          `UPDATE github_repositories SET
           full_name = ?, name = ?, description = ?, html_url = ?, homepage = ?, visibility = ?,
           primary_language = ?, topics = ?, stars = ?, forks = ?, user_role = ?, commit_count = ?, pr_count = ?,
           repo_created_at = ?, repo_updated_at = ?, last_analyzed_at = ?, analysis_report = ?,
           file_tree_summary = ?, evidence_urls = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`,
        )
        .run(
          input.fullName,
          input.name,
          input.description,
          input.htmlUrl,
          input.homepage,
          input.visibility,
          input.primaryLanguage,
          JSON.stringify(input.topics),
          input.stars,
          input.forks,
          input.userRole,
          input.commitCount,
          input.prCount,
          input.repoCreatedAt,
          input.repoUpdatedAt,
          input.lastAnalyzedAt ?? (existing.last_analyzed_at as string | null) ?? null,
          input.analysisReport !== undefined
            ? input.analysisReport
              ? JSON.stringify(input.analysisReport)
              : null
            : (existing.analysis_report as string | null) ?? null,
          JSON.stringify(input.fileTreeSummary),
          JSON.stringify(input.evidenceUrls),
          ts,
          String(existing.id),
          userId,
        );
      return (await this.getGitHubRepository(userId, String(existing.id)))!;
    }
    const id = uuid();
    this.db
      .prepare(
        `INSERT INTO github_repositories
         (id, user_id, external_id, full_name, name, description, html_url, homepage, visibility, primary_language, topics, stars, forks, user_role, commit_count, pr_count, repo_created_at, repo_updated_at, last_analyzed_at, included_in_profile, included_in_resume, analysis_report, file_tree_summary, evidence_urls, user_approved, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        input.externalId,
        input.fullName,
        input.name,
        input.description,
        input.htmlUrl,
        input.homepage,
        input.visibility,
        input.primaryLanguage,
        JSON.stringify(input.topics),
        input.stars,
        input.forks,
        input.userRole,
        input.commitCount,
        input.prCount,
        input.repoCreatedAt,
        input.repoUpdatedAt,
        input.lastAnalyzedAt,
        input.includedInProfile ? 1 : 0,
        input.includedInResume ? 1 : 0,
        input.analysisReport ? JSON.stringify(input.analysisReport) : null,
        JSON.stringify(input.fileTreeSummary),
        JSON.stringify(input.evidenceUrls),
        input.userApproved ? 1 : 0,
        ts,
        ts,
      );
    return (await this.getGitHubRepository(userId, id))!;
  }

  async listGitHubRepositories(userId: string): Promise<GitHubRepositoryRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM github_repositories WHERE user_id = ? ORDER BY stars DESC, repo_updated_at DESC")
      .all(userId) as Record<string, unknown>[];
    return rows.map((r) => this.mapGitHubRepo(r));
  }

  async getGitHubRepository(userId: string, repoId: string): Promise<GitHubRepositoryRecord | null> {
    const row = this.db
      .prepare("SELECT * FROM github_repositories WHERE id = ? AND user_id = ?")
      .get(repoId, userId) as Record<string, unknown> | undefined;
    return row ? this.mapGitHubRepo(row) : null;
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
    const cur = await this.getGitHubRepository(userId, repoId);
    if (!cur) return null;
    this.db
      .prepare(
        `UPDATE github_repositories SET
         included_in_profile = ?, included_in_resume = ?, user_approved = ?, analysis_report = ?, last_analyzed_at = ?,
         file_tree_summary = ?, evidence_urls = ?, user_role = ?, commit_count = ?, pr_count = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        patch.includedInProfile !== undefined ? (patch.includedInProfile ? 1 : 0) : cur.includedInProfile ? 1 : 0,
        patch.includedInResume !== undefined ? (patch.includedInResume ? 1 : 0) : cur.includedInResume ? 1 : 0,
        patch.userApproved !== undefined ? (patch.userApproved ? 1 : 0) : cur.userApproved ? 1 : 0,
        patch.analysisReport !== undefined
          ? patch.analysisReport
            ? JSON.stringify(patch.analysisReport)
            : null
          : cur.analysisReport
            ? JSON.stringify(cur.analysisReport)
            : null,
        patch.lastAnalyzedAt !== undefined ? patch.lastAnalyzedAt : cur.lastAnalyzedAt,
        JSON.stringify(patch.fileTreeSummary ?? cur.fileTreeSummary),
        JSON.stringify(patch.evidenceUrls ?? cur.evidenceUrls),
        patch.userRole ?? cur.userRole,
        patch.commitCount ?? cur.commitCount,
        patch.prCount ?? cur.prCount,
        nowIso(),
        repoId,
        userId,
      );
    return this.getGitHubRepository(userId, repoId);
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
      evidence: JSON.parse(String(r.evidence || "[]")) as string[],
      confidence: Number(r.confidence ?? 0.8),
      verificationStatus: r.verification_status as VerificationStatus,
      firstObservedAt: String(r.first_observed_at),
      lastUpdatedAt: String(r.last_updated_at),
      userApproved: Boolean(r.user_approved),
      userEdited: Boolean(r.user_edited),
      conflictFlagged: Boolean(r.conflict_flagged),
      changeHistory: JSON.parse(String(r.change_history || "[]")) as CareerRecordRow["changeHistory"],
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
    const ts = nowIso();
    const existingRow = input.externalRecordId
      ? (this.db
          .prepare(
            "SELECT * FROM career_records WHERE user_id = ? AND source_platform = ? AND external_record_id = ?",
          )
          .get(userId, input.sourcePlatform, input.externalRecordId) as Record<string, unknown> | undefined)
      : (this.db
          .prepare(
            "SELECT * FROM career_records WHERE user_id = ? AND category = ? AND LOWER(title) = LOWER(?)",
          )
          .get(userId, input.category, input.title) as Record<string, unknown> | undefined);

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
        this.db
          .prepare(
            "UPDATE career_records SET conflict_flagged = 1, change_history = ?, last_updated_at = ?, updated_at = ? WHERE id = ? AND user_id = ?",
          )
          .run(JSON.stringify(nextHistory), ts, ts, cur.id, userId);
        return {
          record: this.mapCareerRecord(
            this.db.prepare("SELECT * FROM career_records WHERE id = ?").get(cur.id) as Record<string, unknown>,
          ),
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

      this.db
        .prepare(
          `UPDATE career_records SET
           title = ?, description = ?, source_url = ?, evidence = ?, confidence = ?, verification_status = ?,
           last_updated_at = ?, change_history = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`,
        )
        .run(
          input.title,
          input.description,
          input.sourceUrl ?? cur.sourceUrl,
          JSON.stringify(Array.from(new Set([...cur.evidence, ...input.evidence]))),
          input.confidence,
          input.verificationStatus,
          ts,
          JSON.stringify(nextHistory),
          ts,
          cur.id,
          userId,
        );
      return {
        record: this.mapCareerRecord(
          this.db.prepare("SELECT * FROM career_records WHERE id = ?").get(cur.id) as Record<string, unknown>,
        ),
        conflictDetected: false,
        preservedUserEdit: false,
      };
    }

    const id = uuid();
    this.db
      .prepare(
        `INSERT INTO career_records
         (id, user_id, category, title, description, source_platform, source_url, external_record_id, evidence, confidence, verification_status, first_observed_at, last_updated_at, user_approved, user_edited, conflict_flagged, change_history, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        input.category,
        input.title,
        input.description,
        input.sourcePlatform,
        input.sourceUrl ?? null,
        input.externalRecordId ?? null,
        JSON.stringify(input.evidence),
        input.confidence,
        input.verificationStatus,
        ts,
        ts,
        input.userApproved ? 1 : 0,
        JSON.stringify([{ changedAt: ts, source: input.sourcePlatform, summary: "Initial import" }]),
        ts,
        ts,
      );
    return {
      record: this.mapCareerRecord(
        this.db.prepare("SELECT * FROM career_records WHERE id = ?").get(id) as Record<string, unknown>,
      ),
      conflictDetected: false,
      preservedUserEdit: false,
    };
  }

  async listCareerRecords(userId: string, category?: CentralizedRecordCategory): Promise<CareerRecordRow[]> {
    const rows = category
      ? (this.db
          .prepare("SELECT * FROM career_records WHERE user_id = ? AND category = ? ORDER BY last_updated_at DESC")
          .all(userId, category) as Record<string, unknown>[])
      : (this.db
          .prepare("SELECT * FROM career_records WHERE user_id = ? ORDER BY last_updated_at DESC")
          .all(userId) as Record<string, unknown>[]);
    return rows.map((r) => this.mapCareerRecord(r));
  }

  async updateCareerRecord(
    userId: string,
    id: string,
    patch: Partial<Pick<CareerRecordRow, "title" | "description" | "userApproved" | "userEdited" | "verificationStatus">>,
  ): Promise<CareerRecordRow | null> {
    const row = this.db
      .prepare("SELECT * FROM career_records WHERE id = ? AND user_id = ?")
      .get(id, userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const cur = this.mapCareerRecord(row);
    const ts = nowIso();
    const nextHistory = [
      ...cur.changeHistory,
      { changedAt: ts, source: "user", summary: "User edited record" },
    ].slice(-20);
    this.db
      .prepare(
        `UPDATE career_records SET
         title = ?, description = ?, user_approved = ?, user_edited = ?, verification_status = ?,
         conflict_flagged = 0, change_history = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        patch.title ?? cur.title,
        patch.description ?? cur.description,
        patch.userApproved !== undefined ? (patch.userApproved ? 1 : 0) : cur.userApproved ? 1 : 0,
        patch.userEdited !== undefined ? (patch.userEdited ? 1 : 0) : 1,
        patch.verificationStatus ?? cur.verificationStatus,
        JSON.stringify(nextHistory),
        ts,
        id,
        userId,
      );
    return this.mapCareerRecord(
      this.db.prepare("SELECT * FROM career_records WHERE id = ?").get(id) as Record<string, unknown>,
    );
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
      metadata: JSON.parse(String(r.metadata || "{}")) as Record<string, unknown>,
      embedding: r.embedding ? (JSON.parse(String(r.embedding)) as number[]) : null,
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
    const ts = nowIso();
    const existing = input.sourceRecordId
      ? (this.db
          .prepare("SELECT * FROM career_knowledge_nodes WHERE user_id = ? AND source_record_id = ?")
          .get(userId, input.sourceRecordId) as Record<string, unknown> | undefined)
      : undefined;

    if (existing) {
      this.db
        .prepare(
          `UPDATE career_knowledge_nodes SET
           source_platform = ?, source_type = ?, title = ?, content = ?, metadata = ?,
           embedding = ?, relevance_weight = ?, user_approved = ?, source_updated_at = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`,
        )
        .run(
          input.sourcePlatform,
          input.sourceType,
          input.title,
          input.content,
          JSON.stringify(input.metadata),
          input.embedding ? JSON.stringify(input.embedding) : null,
          input.relevanceWeight,
          input.userApproved ? 1 : 0,
          input.sourceUpdatedAt,
          ts,
          String(existing.id),
          userId,
        );
      return this.mapKnowledgeNode(
        this.db.prepare("SELECT * FROM career_knowledge_nodes WHERE id = ?").get(String(existing.id)) as Record<
          string,
          unknown
        >,
      );
    }

    const id = uuid();
    this.db
      .prepare(
        `INSERT INTO career_knowledge_nodes
         (id, user_id, source_record_id, source_platform, source_type, title, content, metadata, embedding, relevance_weight, user_approved, source_updated_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        input.sourceRecordId,
        input.sourcePlatform,
        input.sourceType,
        input.title,
        input.content,
        JSON.stringify(input.metadata),
        input.embedding ? JSON.stringify(input.embedding) : null,
        input.relevanceWeight,
        input.userApproved ? 1 : 0,
        input.sourceUpdatedAt,
        ts,
        ts,
      );
    return this.mapKnowledgeNode(
      this.db.prepare("SELECT * FROM career_knowledge_nodes WHERE id = ?").get(id) as Record<string, unknown>,
    );
  }

  async listKnowledgeNodes(userId: string): Promise<KnowledgeNodeRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM career_knowledge_nodes WHERE user_id = ? ORDER BY source_updated_at DESC")
      .all(userId) as Record<string, unknown>[];
    return rows.map((r) => this.mapKnowledgeNode(r));
  }

  async searchKnowledgeNodes(
    userId: string,
    queryEmbedding: number[] | null,
    limit = 8,
  ): Promise<Array<KnowledgeNodeRecord & { similarity?: number }>> {
    const nodes = (await this.listKnowledgeNodes(userId)).filter((n) => n.userApproved);
    if (!queryEmbedding || queryEmbedding.length === 0) {
      return nodes.slice(0, limit);
    }
    const qNorm = Math.sqrt(queryEmbedding.reduce((s, v) => s + v * v, 0)) || 1;
    return nodes
      .map((n) => {
        if (!n.embedding || n.embedding.length !== queryEmbedding.length) {
          return { ...n, similarity: 0.1 };
        }
        let dot = 0;
        let dNormSq = 0;
        for (let i = 0; i < queryEmbedding.length; i += 1) {
          const a = queryEmbedding[i]!;
          const b = n.embedding[i]!;
          dot += a * b;
          dNormSq += b * b;
        }
        const sim = dot / (qNorm * (Math.sqrt(dNormSq) || 1));
        return { ...n, similarity: sim * n.relevanceWeight };
      })
      .sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0))
      .slice(0, limit);
  }

  async deleteKnowledgeNodesByPlatform(userId: string, platform: string): Promise<void> {
    this.db
      .prepare("DELETE FROM career_knowledge_nodes WHERE user_id = ? AND source_platform = ?")
      .run(userId, platform);
  }

  async getCareerContextSnapshot(userId: string): Promise<CareerContextSnapshotRecord | null> {
    const row = this.db
      .prepare("SELECT * FROM career_context_snapshots WHERE user_id = ?")
      .get(userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      contextJson: JSON.parse(String(row.context_json || "{}")) as CareerContextDocument,
      userNotes: (row.user_notes as string | null) ?? null,
      refreshedAt: String(row.refreshed_at),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async upsertCareerContextSnapshot(
    userId: string,
    input: { contextJson: CareerContextDocument; userNotes?: string | null; refreshedAt: string },
  ): Promise<CareerContextSnapshotRecord> {
    await this.ensureUserScaffold(userId);
    const ts = nowIso();
    const existing = await this.getCareerContextSnapshot(userId);
    if (existing) {
      this.db
        .prepare(
          "UPDATE career_context_snapshots SET context_json = ?, user_notes = ?, refreshed_at = ?, updated_at = ? WHERE user_id = ?",
        )
        .run(
          JSON.stringify(input.contextJson),
          input.userNotes !== undefined ? input.userNotes : existing.userNotes,
          input.refreshedAt,
          ts,
          userId,
        );
    } else {
      this.db
        .prepare(
          "INSERT INTO career_context_snapshots (id, user_id, context_json, user_notes, refreshed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(uuid(), userId, JSON.stringify(input.contextJson), input.userNotes ?? null, input.refreshedAt, ts, ts);
    }
    return (await this.getCareerContextSnapshot(userId))!;
  }

  async getAdminSettings(): Promise<AdminSettingsRecord> {
    const row = this.db
      .prepare("SELECT * FROM admin_settings WHERE id = 'default'")
      .get() as Record<string, unknown> | undefined;
    if (!row) {
      const defaults: AdminSettingsRecord = {
        id: "default",
        enabledProviders: {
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
        geminiModel: "gemini-2.5-flash",
        dailyAiRequestLimit: 60,
        dailyRepoAnalysisLimit: 20,
        dailySyncLimit: 30,
        syncIntervalMinutes: 360,
        featureFlags: { githubPrivateRepos: true, ragKnowledgeBase: true, backgroundAutoSync: true },
        updatedBy: null,
        updatedAt: nowIso(),
      };
      this.db
        .prepare(
          `INSERT INTO admin_settings (id, enabled_providers, gemini_model, daily_ai_request_limit, daily_repo_analysis_limit, daily_sync_limit, sync_interval_minutes, feature_flags, updated_at)
           VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          JSON.stringify(defaults.enabledProviders),
          defaults.geminiModel,
          defaults.dailyAiRequestLimit,
          defaults.dailyRepoAnalysisLimit,
          defaults.dailySyncLimit,
          defaults.syncIntervalMinutes,
          JSON.stringify(defaults.featureFlags),
          defaults.updatedAt,
        );
      return defaults;
    }
    return {
      id: String(row.id),
      enabledProviders: JSON.parse(String(row.enabled_providers || "{}")) as Record<string, boolean>,
      geminiModel: String(row.gemini_model),
      dailyAiRequestLimit: Number(row.daily_ai_request_limit),
      dailyRepoAnalysisLimit: Number(row.daily_repo_analysis_limit),
      dailySyncLimit: Number(row.daily_sync_limit),
      syncIntervalMinutes: Number(row.sync_interval_minutes),
      featureFlags: JSON.parse(String(row.feature_flags || "{}")) as Record<string, boolean>,
      updatedBy: (row.updated_by as string | null) ?? null,
      updatedAt: String(row.updated_at),
    };
  }

  async updateAdminSettings(
    patch: Partial<Omit<AdminSettingsRecord, "id" | "updatedAt" | "updatedBy">>,
    adminUserId: string,
  ): Promise<AdminSettingsRecord> {
    const cur = await this.getAdminSettings();
    const ts = nowIso();
    this.db
      .prepare(
        `UPDATE admin_settings SET
         enabled_providers = ?, gemini_model = ?, daily_ai_request_limit = ?, daily_repo_analysis_limit = ?,
         daily_sync_limit = ?, sync_interval_minutes = ?, feature_flags = ?, updated_by = ?, updated_at = ?
         WHERE id = 'default'`,
      )
      .run(
        JSON.stringify(patch.enabledProviders ? { ...cur.enabledProviders, ...patch.enabledProviders } : cur.enabledProviders),
        patch.geminiModel ?? cur.geminiModel,
        patch.dailyAiRequestLimit ?? cur.dailyAiRequestLimit,
        patch.dailyRepoAnalysisLimit ?? cur.dailyRepoAnalysisLimit,
        patch.dailySyncLimit ?? cur.dailySyncLimit,
        patch.syncIntervalMinutes ?? cur.syncIntervalMinutes,
        JSON.stringify(patch.featureFlags ? { ...cur.featureFlags, ...patch.featureFlags } : cur.featureFlags),
        adminUserId,
        ts,
      );
    return this.getAdminSettings();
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
    this.db
      .prepare(
        "INSERT INTO usage_logs (id, user_id, action_type, provider, units, tokens_used, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        uuid(),
        userId,
        input.actionType,
        input.provider ?? null,
        input.units ?? 1,
        input.tokensUsed ?? 0,
        JSON.stringify(input.metadata ?? {}),
        nowIso(),
      );
  }

  async getUsageSummary(
    userId: string,
    sinceIso: string,
  ): Promise<{ byAction: Record<string, { units: number; tokensUsed: number }> }> {
    const rows = this.db
      .prepare(
        "SELECT action_type, SUM(units) as units, SUM(tokens_used) as tokens_used FROM usage_logs WHERE user_id = ? AND created_at >= ? GROUP BY action_type",
      )
      .all(userId, sinceIso) as Array<Record<string, unknown>>;
    const byAction: Record<string, { units: number; tokensUsed: number }> = {};
    for (const r of rows) {
      byAction[String(r.action_type)] = {
        units: Number(r.units ?? 0),
        tokensUsed: Number(r.tokens_used ?? 0),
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
    const rows = this.db
      .prepare("SELECT user_id, action_type, units, tokens_used FROM usage_logs WHERE created_at >= ?")
      .all(sinceIso) as Array<Record<string, unknown>>;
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
