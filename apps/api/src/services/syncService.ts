import crypto from "node:crypto";
import type { PlatformProvider } from "@nova/shared";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { env } from "../config/env.js";
import { dataNormalizer, syncManager } from "../connectors/core.js";
import { getConnector } from "../connectors/registry.js";
import { getStore } from "../db/index.js";
import type { SyncJobRecord } from "../db/types.js";
import { GitHubRateLimitError } from "../lib/githubApi.js";
import { logger } from "../lib/logger.js";
import { AppError } from "../middleware/validate.js";
import { ingestUserCareerKnowledge } from "./knowledgeBaseService.js";
import { recomputeReadiness } from "./profileService.js";

let bullQueue: Queue | null = null;
let bullWorker: Worker | null = null;
let dbPollerTimer: NodeJS.Timeout | null = null;

export type SyncFailureClassification = "rate_limited" | "auth_required" | "transient";

const EXPLICIT_AUTH_OR_PREREQ_ERROR_CODES = new Set<string>([
  "PROVIDER_AUTH_EXPIRED",
  "PROVIDER_PERMISSION_DENIED",
  "GITHUB_HANDLE_MISSING",
  "GITHUB_NOT_CONNECTED",
]);

const LIVE_SYNC_PROVIDERS = new Set<PlatformProvider>(["github", "codeforces"]);

/**
 * Classifies synchronization failures strictly from explicit error types and error codes
 * rather than arbitrary error message text.
 */
export function classifySyncFailure(err: unknown): {
  kind: SyncFailureClassification;
  code: string | null;
  retryAfterSeconds: number | null;
} {
  if (
    err instanceof GitHubRateLimitError ||
    (err instanceof AppError && err.code === "GITHUB_RATE_LIMITED")
  ) {
    return {
      kind: "rate_limited",
      code: err instanceof AppError && err.code ? err.code : "GITHUB_RATE_LIMITED",
      retryAfterSeconds: err instanceof GitHubRateLimitError ? err.retryAfterSeconds : 60,
    };
  }

  if (err instanceof AppError && err.code && EXPLICIT_AUTH_OR_PREREQ_ERROR_CODES.has(err.code)) {
    return {
      kind: "auth_required",
      code: err.code,
      retryAfterSeconds: null,
    };
  }

  return {
    kind: "transient",
    code: err instanceof AppError && err.code ? err.code : null,
    retryAfterSeconds: null,
  };
}

async function applyNormalizedSync(userId: string, provider: PlatformProvider, job: SyncJobRecord): Promise<number> {
  const store = getStore();
  const account = await store.getConnectedAccount(userId, job.connectedAccountId);
  if (!account) {
    throw new Error("Connected account no longer exists.");
  }

  if (provider === "github" && account.authMode === "public_handle" && !account.usernameOrUrl?.trim()) {
    throw new AppError(
      400,
      "GitHub handle is missing. Enter your GitHub username or connect with GitHub OAuth.",
      "GITHUB_HANDLE_MISSING",
    );
  }

  const settings = await store.getAdminSettings();
  const dayStart = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const usage = await store.getUsageSummary(userId, dayStart);
  if ((usage.byAction.platform_sync?.units ?? 0) >= settings.dailySyncLimit) {
    throw new AppError(429, `Daily sync quota (${settings.dailySyncLimit}) reached. Try again later.`, "SYNC_QUOTA_EXCEEDED");
  }

  await syncManager.updateLifecycleState(account, "syncing");

  const connector = getConnector(provider);
  const { bundle, recordsCount } = await connector.sync(account);
  const now = new Date().toISOString();

  if (bundle.headline) {
    const profile = await store.getProfile(userId);
    if (profile && !profile.headline) {
      await store.updateProfile(userId, { headline: bundle.headline });
    }
  }

  const newlyCreatedProjects = [];
  for (const proj of bundle.projects) {
    const { record, created } = await store.upsertProjectByExternalId(userId, {
      title: proj.title,
      description: proj.description,
      techStack: proj.techStack,
      repoUrl: proj.repoUrl,
      liveUrl: proj.liveUrl,
      stars: proj.stars,
      externalId: proj.externalId,
      provenance: proj.provenance,
      userApproved: true,
    });
    const evidence = await store.upsertEvidenceSource(userId, {
      entityType: "project",
      entityId: record.id,
      provider,
      externalRecordId: proj.externalId,
      sourceUrl: proj.sourceUrl,
      collectedAt: now,
      lastVerifiedAt: now,
      confidenceStatus: "verified",
      userApproved: true,
    });
    if (created) {
      newlyCreatedProjects.push({ record, evidence });
    }
  }

  for (const sk of bundle.skills) {
    const userSkill = await store.upsertUserSkill(userId, {
      name: sk.name,
      level: sk.level,
      evidenceCount: sk.evidenceCount,
      provenance: sk.provenance,
      userApproved: true,
    });
    await store.upsertEvidenceSource(userId, {
      entityType: "skill",
      entityId: userSkill.id,
      provider,
      externalRecordId: `${provider}:${sk.name.toLowerCase()}`,
      sourceUrl: sk.sourceUrl,
      collectedAt: now,
      lastVerifiedAt: now,
      confidenceStatus: "verified",
      userApproved: true,
    });
  }

  if (bundle.codingStats) {
    const stat = await store.upsertCodingStat(userId, {
      provider,
      handle: bundle.codingStats.handle,
      metrics: bundle.codingStats.metrics,
    });
    await store.upsertEvidenceSource(userId, {
      entityType: "coding_stat",
      entityId: stat.id,
      provider,
      externalRecordId: `${provider}:${bundle.codingStats.handle}`,
      sourceUrl: bundle.codingStats.sourceUrl,
      collectedAt: now,
      lastVerifiedAt: now,
      confidenceStatus: provider === "codeforces" || provider === "github" ? "verified" : "self_reported",
      userApproved: true,
    });
  }

  for (const ach of bundle.achievements) {
    const existing = (await store.listAchievements(userId)).find(
      (a) => a.title === ach.title && a.issuerOrEvent === ach.issuerOrEvent,
    );
    if (!existing) {
      const savedAch = await store.createAchievement(userId, {
        title: ach.title,
        issuerOrEvent: ach.issuerOrEvent,
        type: ach.type,
        awardedAt: ach.awardedAt,
        credentialUrl: ach.credentialUrl,
        provenance: ach.provenance,
        userApproved: true,
      });
      await store.upsertEvidenceSource(userId, {
        entityType: "achievement",
        entityId: savedAch.id,
        provider,
        externalRecordId: ach.credentialUrl ?? ach.title,
        sourceUrl: ach.sourceUrl,
        collectedAt: now,
        lastVerifiedAt: now,
        confidenceStatus: ach.provenance === "provider" ? "verified" : "self_reported",
        userApproved: true,
      });
    }
  }

  // Detect new evidence for existing resumes and suggest non-destructively
  if (newlyCreatedProjects.length > 0) {
    const resumes = await store.listResumes(userId);
    const topNew = newlyCreatedProjects[0]!;
    for (const resume of resumes) {
      await store.createResumeSuggestion(userId, {
        resumeId: resume.id,
        evidenceSourceId: topNew.evidence.id,
        section: "projects",
        title: `Add ${topNew.record.title} from ${provider === "github" ? "GitHub" : provider}?`,
        sourceLabel: `${provider.toUpperCase()} · ${topNew.record.repoUrl ?? "verified repository"}`,
        proposedContent: {
          project: {
            id: topNew.record.id,
            title: topNew.record.title,
            techStack: topNew.record.techStack,
            bullets: [topNew.record.description],
            repoUrl: topNew.record.repoUrl,
            liveUrl: topNew.record.liveUrl,
            provenance: "provider",
          },
        },
        status: "pending",
      });
    }
  }

  await dataNormalizer.normalizeBundleToCareerRecords(userId, provider, bundle).catch(() => {});
  if (provider === "github") {
    const existingRepos = await store.listGitHubRepositories(userId).catch(() => []);
    const existingByExternalId = new Map(existingRepos.map((repo) => [repo.externalId, repo]));
    for (const proj of bundle.projects) {
      const existingRepo = existingByExternalId.get(proj.externalId);
      await store
        .upsertGitHubRepository(userId, {
          externalId: proj.externalId,
          fullName: proj.fullName ?? existingRepo?.fullName ?? `${account.usernameOrUrl ?? "user"}/${proj.title}`,
          name: proj.title,
          description: proj.description,
          htmlUrl: proj.repoUrl ?? proj.sourceUrl,
          homepage: proj.liveUrl,
          visibility: proj.visibility ?? existingRepo?.visibility ?? "public",
          primaryLanguage: proj.techStack[0] ?? existingRepo?.primaryLanguage ?? null,
          topics: proj.techStack.slice(1),
          stars: proj.stars,
          forks: existingRepo?.forks ?? 0,
          userRole: existingRepo?.userRole ?? "owner",
          commitCount: existingRepo?.commitCount ?? 0,
          prCount: existingRepo?.prCount ?? 0,
          repoCreatedAt: existingRepo?.repoCreatedAt ?? null,
          repoUpdatedAt: now,
          lastAnalyzedAt: existingRepo?.lastAnalyzedAt ?? null,
          includedInProfile: existingRepo?.includedInProfile ?? true,
          includedInResume: existingRepo?.includedInResume ?? true,
          analysisReport: existingRepo?.analysisReport ?? null,
          fileTreeSummary: existingRepo?.fileTreeSummary ?? [],
          evidenceUrls: [proj.repoUrl ?? proj.sourceUrl],
          userApproved: existingRepo?.userApproved ?? true,
        })
        .catch(() => {});
    }
  }
  await syncManager.updateLifecycleState(account, "up_to_date", { markSynced: true, lastError: null }).catch(() => {});
  await store.recordUsageLog(userId, { actionType: "platform_sync", provider, units: 1 });
  await recomputeReadiness(userId);
  await ingestUserCareerKnowledge(userId).catch(() => {});
  return recordsCount;
}

export async function executeSyncJob(job: SyncJobRecord): Promise<SyncJobRecord> {
  const store = getStore();
  const attempt = job.attemptCount + 1;
  try {
    const recordsSynced = await applyNormalizedSync(job.userId, job.provider, job);
    await store.updateSyncJob(job.id, {
      status: "succeeded",
      attemptCount: attempt,
      finishedAt: new Date().toISOString(),
      recordsSynced,
      errorMessage: null,
    });
    return (await store.getSyncJob(job.userId, job.id))!;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sync failed";
    const maxAttempts = 3;
    const classification = classifySyncFailure(err);
    const isMissingPrereqOrAuth = classification.kind === "auth_required";

    if (!isMissingPrereqOrAuth && attempt < maxAttempts) {
      const retryAfterMs =
        classification.kind === "rate_limited" && classification.retryAfterSeconds
          ? Math.max(0, classification.retryAfterSeconds * 1000)
          : 0;
      const backoffMs = Math.max(Math.pow(2, attempt) * 1500, retryAfterMs);
      await store.updateSyncJob(job.id, {
        status: "queued",
        attemptCount: attempt,
        nextRetryAt: new Date(Date.now() + backoffMs).toISOString(),
        errorMessage: message,
      });
    } else {
      await store.updateSyncJob(job.id, {
        status: "failed",
        attemptCount: attempt,
        finishedAt: new Date().toISOString(),
        errorMessage: message,
      });
      const acc = await store.getConnectedAccount(job.userId, job.connectedAccountId);
      if (acc) {
        await store.upsertConnectedAccount(job.userId, {
          provider: acc.provider,
          externalUserId: acc.externalUserId,
          usernameOrUrl: acc.usernameOrUrl,
          authMode: acc.authMode,
          status: isMissingPrereqOrAuth ? "needs_attention" : acc.status,
          syncState: isMissingPrereqOrAuth ? "permission_required" : "failed",
          scopes: acc.scopes,
          metadata: acc.metadata,
          lastSyncedAt: acc.lastSyncedAt,
          lastError: message,
        });
      }
    }
    return (await store.getSyncJob(job.userId, job.id))!;
  }
}

export async function enqueueSyncJob(
  userId: string,
  connectedAccountId: string,
  provider: PlatformProvider,
  options?: { runImmediately?: boolean; idempotencyKey?: string },
): Promise<SyncJobRecord> {
  const store = getStore();
  // Bucket idempotency key per minute unless explicitly supplied to avoid accidental duplicate triggers
  const minuteBucket = Math.floor(Date.now() / 15000);
  const idempotencyKey =
    options?.idempotencyKey ??
    crypto.createHash("sha256").update(`${userId}:${connectedAccountId}:${minuteBucket}`).digest("hex");

  const job = await store.createSyncJob(userId, { connectedAccountId, provider, idempotencyKey });

  if (options?.runImmediately || (!bullQueue && !env.enableBackgroundPollers)) {
    return executeSyncJob(job);
  }

  if (bullQueue) {
    await bullQueue.add("sync", { jobId: job.id, userId }, { jobId: idempotencyKey, attempts: 3, backoff: { type: "exponential", delay: 2000 } });
  } else {
    setImmediate(() => {
      void executeSyncJob(job);
    });
  }

  return job;
}

export async function syncAllConnectedAccounts(
  userId: string,
  options?: { onlyIfStaleMinutes?: number },
): Promise<{ syncedProviders: string[]; skippedProviders: string[] }> {
  const store = getStore();
  const accounts = await store.listConnectedAccounts(userId);
  const nowMs = Date.now();
  const staleMs = (options?.onlyIfStaleMinutes ?? 0) * 60 * 1000;

  const syncedProviders: string[] = [];
  const skippedProviders: string[] = [];

  for (const acc of accounts) {
    if (
      !LIVE_SYNC_PROVIDERS.has(acc.provider) ||
      acc.status === "disconnected" ||
      acc.status === "pending"
    ) {
      continue;
    }
    if (acc.status === "needs_attention" || acc.syncState === "permission_required") {
      skippedProviders.push(acc.provider);
      continue;
    }
    if (acc.provider === "github" && !acc.usernameOrUrl?.trim()) {
      skippedProviders.push(acc.provider);
      continue;
    }
    if (staleMs > 0 && acc.lastSyncedAt) {
      const ageMs = nowMs - new Date(acc.lastSyncedAt).getTime();
      if (Number.isFinite(ageMs) && ageMs < staleMs) {
        skippedProviders.push(acc.provider);
        continue;
      }
    }

    try {
      const completedJob = await enqueueSyncJob(userId, acc.id, acc.provider, {
        runImmediately: true,
        idempotencyKey: crypto.randomUUID(),
      });
      if (completedJob.status === "succeeded") {
        syncedProviders.push(acc.provider);
      } else {
        skippedProviders.push(acc.provider);
      }
    } catch {
      skippedProviders.push(acc.provider);
    }
  }

  return { syncedProviders, skippedProviders };
}

export function startSyncWorker(): void {
  if (!env.enableBackgroundPollers) {
    logger.info("Background sync worker disabled for request-driven runtime");
    return;
  }
  if (env.redisUrl && !bullQueue) {
    try {
      const connection = new Redis(env.redisUrl, { maxRetriesPerRequest: null });
      bullQueue = new Queue("nova-sync", { connection });
      bullWorker = new Worker(
        "nova-sync",
        async (bullJob) => {
          const { jobId, userId } = bullJob.data as { jobId: string; userId: string };
          const job = await getStore().getSyncJob(userId, jobId);
          if (job && job.status === "queued") {
            await executeSyncJob(job);
          }
        },
        { connection },
      );
      logger.info("BullMQ Redis sync worker started");
      return;
    } catch (err) {
      logger.warn("Redis unavailable, falling back to DB sync queue", {
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  if (!dbPollerTimer && env.nodeEnv !== "test") {
    dbPollerTimer = setInterval(() => {
      void (async () => {
        const job = await getStore().claimNextDueSyncJob();
        if (job) {
          await executeSyncJob(job);
        }
      })();
    }, 5000);
  }
}

export async function stopSyncWorker(): Promise<void> {
  if (dbPollerTimer) {
    clearInterval(dbPollerTimer);
    dbPollerTimer = null;
  }
  await bullWorker?.close();
  await bullQueue?.close();
}
