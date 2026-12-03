import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type {
  AtsAnalysisResult,
  PlatformProvider,
  ProvenanceType,
  ReadinessResult,
  ResumeContent,
  SkillLevel,
} from "@nova/shared";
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

function nowIso(): string {
  return new Date().toISOString();
}

function uuid(): string {
  return crypto.randomUUID();
}

export class SqliteNovaStore implements NovaStore {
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
        title TEXT NOT NULL,
        company TEXT NOT NULL,
        location TEXT NOT NULL,
        work_mode TEXT NOT NULL,
        employment_type TEXT NOT NULL,
        required_skills TEXT NOT NULL DEFAULT '[]',
        description TEXT NOT NULL,
        apply_url TEXT,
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
    `);
  }

  private mapProfile(row: Record<string, unknown>): ProfileRecord {
    return {
      id: String(row.id),
      fullName: (row.full_name as string | null) ?? null,
      email: (row.email as string | null) ?? null,
      avatarUrl: (row.avatar_url as string | null) ?? null,
      headline: (row.headline as string | null) ?? null,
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
      "INSERT INTO oauth_states (state, user_id, provider, code_verifier, redirect_to, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(record.state, record.userId, record.provider, record.codeVerifier, record.redirectTo, record.expiresAt);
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
      scopes?: string[];
      metadata?: Record<string, unknown>;
      lastSyncedAt?: string | null;
      lastError?: string | null;
    },
  ): Promise<ConnectedAccountRecord> {
    const existing = await this.getConnectedAccountByProvider(userId, input.provider);
    const ts = nowIso();
    if (existing) {
      this.db.prepare(
        `UPDATE connected_accounts SET
          external_user_id = ?, username_or_url = ?, auth_mode = ?, status = ?,
          scopes = ?, metadata = ?, last_synced_at = ?, last_error = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).run(
        input.externalUserId !== undefined ? input.externalUserId : existing.externalUserId,
        input.usernameOrUrl !== undefined ? input.usernameOrUrl : existing.usernameOrUrl,
        input.authMode,
        input.status,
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
      `INSERT INTO connected_accounts (id, user_id, provider, external_user_id, username_or_url, auth_mode, status, scopes, metadata, last_synced_at, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      userId,
      input.provider,
      input.externalUserId ?? null,
      input.usernameOrUrl ?? null,
      input.authMode,
      input.status,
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
      readinessScore: Number(row.readiness_score),
      readinessBreakdown: JSON.parse(String(row.readiness_breakdown || "{}")) as ReadinessResult | Record<string, never>,
      lastComputedAt: (row.last_computed_at as string | null) ?? null,
    };
  }

  async updateCareerProfile(
    userId: string,
    patch: { summary?: string | null; readinessScore?: number; readinessBreakdown?: ReadinessResult; lastComputedAt?: string },
  ): Promise<CareerProfileRecord> {
    const cur = await this.getCareerProfile(userId);
    this.db.prepare(
      "UPDATE career_profiles SET summary = ?, readiness_score = ?, readiness_breakdown = ?, last_computed_at = ? WHERE user_id = ?",
    ).run(
      patch.summary !== undefined ? patch.summary : cur.summary,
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

  async listJobs(
    userId: string,
    filters?: { q?: string; workMode?: string; employmentType?: string; includeDevSamples?: boolean },
  ): Promise<JobListingRecord[]> {
    const rows = this.db.prepare(
      "SELECT * FROM job_listings WHERE user_id IS NULL OR user_id = ? ORDER BY created_at DESC",
    ).all(userId) as Record<string, unknown>[];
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
        requiredSkills: JSON.parse(String(r.required_skills || "[]")) as string[],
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
    const jobs = await this.listJobs(userId, { includeDevSamples: true });
    return jobs.find((j) => j.id === jobId) ?? null;
  }

  async createSubmittedJob(
    userId: string,
    input: Omit<JobListingRecord, "id" | "userId" | "sourceType" | "createdAt">,
  ): Promise<JobListingRecord> {
    const id = uuid();
    this.db.prepare(
      `INSERT INTO job_listings (id, user_id, source_type, title, company, location, work_mode, employment_type, required_skills, description, apply_url, created_at)
       VALUES (?, ?, 'user_submitted', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id, userId, input.title, input.company, input.location, input.workMode, input.employmentType,
      JSON.stringify(input.requiredSkills), input.description, input.applyUrl, nowIso(),
    );
    return (await this.getJob(userId, id))!;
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

  async deleteUserAndAllData(userId: string): Promise<void> {
    this.db.prepare("DELETE FROM profiles WHERE id = ?").run(userId);
  }
}
