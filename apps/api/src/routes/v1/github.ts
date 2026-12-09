import { Router } from "express";
import { z } from "zod";
import { getStore } from "../../db/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";
import {
  analyzeGitHubRepository,
  computeGitHubDashboard,
  discoverAndPersistGitHubRepositories,
} from "../../services/githubIntelligenceService.js";
import { ingestUserCareerKnowledge } from "../../services/knowledgeBaseService.js";
import { syncManager } from "../../connectors/core.js";

const router = Router();
router.use(requireAuth);

const patchRepoSchema = z.object({
  includedInProfile: z.boolean().optional(),
  includedInResume: z.boolean().optional(),
  userApproved: z.boolean().optional(),
});

router.get("/repositories", async (req, res, next) => {
  try {
    const store = getStore();
    const [repositories, account] = await Promise.all([
      store.listGitHubRepositories(req.auth!.userId),
      store.getConnectedAccountByProvider(req.auth!.userId, "github"),
    ]);

    res.json({
      connected: Boolean(account && account.status === "connected"),
      account,
      dashboard: computeGitHubDashboard(repositories),
      repositories,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/sync", async (req, res, next) => {
  try {
    const store = getStore();
    const account = await store.getConnectedAccountByProvider(req.auth!.userId, "github");
    if (!account) {
      throw new AppError(400, "Connect GitHub before syncing repositories.", "GITHUB_NOT_CONNECTED");
    }

    await syncManager.updateLifecycleState(account, "syncing");
    try {
      const result = await discoverAndPersistGitHubRepositories(req.auth!.userId);
      const latestAccount = (await store.getConnectedAccount(req.auth!.userId, account.id)) ?? account;
      await syncManager.updateLifecycleState(latestAccount, "up_to_date", { markSynced: true, lastError: null });
      await ingestUserCareerKnowledge(req.auth!.userId).catch(() => {});
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "GitHub discovery failed.";
      const isPermIssue =
        err instanceof AppError &&
        (err.code === "PROVIDER_AUTH_EXPIRED" ||
          err.code === "PROVIDER_PERMISSION_DENIED" ||
          err.code === "GITHUB_HANDLE_MISSING");
      const latestAccount = (await store.getConnectedAccount(req.auth!.userId, account.id)) ?? account;
      await store
        .upsertConnectedAccount(req.auth!.userId, {
          provider: latestAccount.provider,
          externalUserId: latestAccount.externalUserId,
          usernameOrUrl: latestAccount.usernameOrUrl,
          authMode: latestAccount.authMode,
          status: isPermIssue ? "needs_attention" : latestAccount.status,
          syncState: isPermIssue ? "permission_required" : "failed",
          scopes: latestAccount.scopes,
          metadata: latestAccount.metadata,
          lastSyncedAt: latestAccount.lastSyncedAt,
          lastError: msg,
        })
        .catch(() => {});
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

router.post("/repositories/:repoId/analyze", async (req, res, next) => {
  try {
    const result = await analyzeGitHubRepository(req.auth!.userId, String(req.params.repoId));
    await ingestUserCareerKnowledge(req.auth!.userId).catch(() => {});
    const repositories = await getStore().listGitHubRepositories(req.auth!.userId);
    res.json({
      ...result,
      dashboard: computeGitHubDashboard(repositories),
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/repositories/:repoId", validateBody(patchRepoSchema), async (req, res, next) => {
  try {
    const store = getStore();
    const body = req.body as z.infer<typeof patchRepoSchema>;
    const updated = await store.updateGitHubRepository(req.auth!.userId, String(req.params.repoId), body);
    if (!updated) {
      throw new AppError(404, "GitHub repository not found.", "REPO_NOT_FOUND");
    }
    await ingestUserCareerKnowledge(req.auth!.userId).catch(() => {});
    const repositories = await store.listGitHubRepositories(req.auth!.userId);
    res.json({
      repository: updated,
      dashboard: computeGitHubDashboard(repositories),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
