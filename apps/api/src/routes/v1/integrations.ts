import { Router } from "express";
import { connectPlatformSchema } from "@nova/shared";
import { env } from "../../config/env.js";
import {
  getConnector,
  integrationManager,
  listComingSoonDescriptors,
  listPlatformDescriptors,
} from "../../connectors/registry.js";
import { getStore } from "../../db/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";
import { enqueueSyncJob, syncAllConnectedAccounts } from "../../services/syncService.js";

import { completeLinkedInAuthWithSavedState, isAllowedRedirectUri } from "./auth.js";

const router = Router();

// OAuth provider callback (unauthenticated browser redirect validated via stored OAuth state)
router.get("/:provider/callback", async (req, res, next) => {
  try {
    const provider = String(req.params.provider);
    const code = String(req.query.code ?? "");
    const state = String(req.query.state ?? "");
    const oauthError = typeof req.query.error === "string" ? req.query.error : undefined;
    const oauthErrorDescription =
      typeof req.query.error_description === "string" ? req.query.error_description : undefined;

    if (!state || (!code && !oauthError)) {
      throw new AppError(400, "Missing OAuth authorization code or state.");
    }

    const store = getStore();
    const stateRec = await store.consumeOAuthState(state, provider);

    // LinkedIn Sign-In shares LINKEDIN_REDIRECT_URI when LINKEDIN_AUTH_REDIRECT_URI is unset
    if (!stateRec && provider === "linkedin") {
      const signInState = await store.consumeOAuthState(state, "linkedin_auth");
      if (signInState) {
        await completeLinkedInAuthWithSavedState({
          code,
          oauthError,
          oauthErrorDescription,
          savedState: signInState,
          redirectUri: env.linkedinAuthRedirectUri,
          res,
        });
        return;
      }
    }

    if (!stateRec || !stateRec.userId) {
      throw new AppError(400, "Invalid or expired OAuth state.", "INVALID_OAUTH_STATE");
    }

    if (oauthError) {
      const msg = oauthErrorDescription || oauthError || "OAuth authorization cancelled or failed.";
      if (stateRec.redirectTo && isAllowedRedirectUri(stateRec.redirectTo)) {
        const target = new URL(stateRec.redirectTo);
        target.searchParams.set("provider", provider);
        target.searchParams.set("error", msg);
        res.redirect(target.toString());
        return;
      }
      throw new AppError(400, msg, "OAUTH_CANCELLED");
    }

    const connector = getConnector(provider);
    const account = await connector.authorize({
      code,
      state,
      codeVerifier: stateRec.codeVerifier,
      nonce: stateRec.nonce ?? null,
      userId: stateRec.userId,
    });

    const syncJob = await enqueueSyncJob(stateRec.userId, account.id, account.provider, {
      runImmediately: true,
    });

    if (stateRec.redirectTo && isAllowedRedirectUri(stateRec.redirectTo)) {
      const target = new URL(stateRec.redirectTo);
      target.searchParams.set("provider", provider);
      target.searchParams.set("status", syncJob.status);
      res.redirect(target.toString());
      return;
    }

    res.status(200).send(`<!DOCTYPE html>
<html><body style="font-family:sans-serif;background:#f7f2e9;color:#251923;padding:40px;text-align:center;">
  <h2>${provider.toUpperCase()} connected to weResume</h2>
  <p>Initial sync status: <strong>${syncJob.status}</strong> (${syncJob.recordsSynced} record(s)).</p>
  <p>You can close this window and return to the weResume app.</p>
</body></html>`);
  } catch (err) {
    next(err);
  }
});

router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    const store = getStore();
    const [accounts, settings] = await Promise.all([
      store.listConnectedAccounts(req.auth!.userId),
      store.getAdminSettings(),
    ]);
    const byProvider = new Map(accounts.map((a) => [a.provider, a]));
    const integrations = listPlatformDescriptors().map((desc) => ({
      ...desc,
      enabledByAdmin: settings.enabledProviders[desc.provider] !== false,
      account: byProvider.get(desc.provider) ?? null,
    }));
    res.json({
      integrations,
      comingSoon: listComingSoonDescriptors(),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/accounts", async (req, res, next) => {
  try {
    const accounts = await getStore().listConnectedAccounts(req.auth!.userId);
    res.json({ accounts });
  } catch (err) {
    next(err);
  }
});

router.get("/sync-jobs", async (req, res, next) => {
  try {
    const jobs = await getStore().listSyncJobs(req.auth!.userId, 25);
    res.json({ jobs });
  } catch (err) {
    next(err);
  }
});

router.post("/:provider/connect", validateBody(connectPlatformSchema), async (req, res, next) => {
  try {
    const provider = String(req.params.provider);
    const connector = getConnector(provider);
    await integrationManager.ensureProviderEnabled(provider);
    const body = req.body as {
      handleOrUrl?: string;
      authMode?: "oauth" | "public_handle" | "profile_url" | "manual_verified";
      includePrivateRepos?: boolean;
      redirectTo?: string;
      manualStats?: Record<string, unknown>;
    };

    if (body.redirectTo && !isAllowedRedirectUri(body.redirectTo)) {
      throw new AppError(400, "Invalid redirectTo URI.");
    }

    const result = await connector.connect({
      userId: req.auth!.userId,
      handleOrUrl: body.handleOrUrl,
      authMode: body.authMode,
      includePrivateRepos: body.includePrivateRepos,
      redirectTo: body.redirectTo,
      manualStats: body.manualStats,
    });

    let syncJob = null;
    if (result.triggerImmediateSync) {
      syncJob = await enqueueSyncJob(req.auth!.userId, result.account.id, result.account.provider, {
        runImmediately: true,
      });
    }

    const updatedAccount =
      (await getStore().getConnectedAccount(req.auth!.userId, result.account.id)) ?? result.account;

    res.status(result.requiresRedirect ? 200 : 201).json({
      requiresRedirect: result.requiresRedirect,
      authorizationUrl: result.authorizationUrl ?? null,
      account: updatedAccount,
      syncJob,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/sync-all", async (req, res, next) => {
  try {
    const staleMin =
      typeof req.body?.onlyIfStaleMinutes === "number" ? req.body.onlyIfStaleMinutes : undefined;
    const result = await syncAllConnectedAccounts(req.auth!.userId, { onlyIfStaleMinutes: staleMin });
    const accounts = await getStore().listConnectedAccounts(req.auth!.userId);
    res.json({ ...result, accounts });
  } catch (err) {
    next(err);
  }
});

router.post("/:accountId/sync", async (req, res, next) => {
  try {
    const store = getStore();
    const account = await store.getConnectedAccount(req.auth!.userId, String(req.params.accountId));
    if (!account) {
      throw new AppError(404, "Connected account not found.");
    }
    const syncJob = await enqueueSyncJob(req.auth!.userId, account.id, account.provider, {
      runImmediately: true,
    });
    const refreshed = await store.getConnectedAccount(req.auth!.userId, account.id);
    res.json({ syncJob, account: refreshed });
  } catch (err) {
    next(err);
  }
});

router.delete("/:accountId", async (req, res, next) => {
  try {
    const store = getStore();
    const account = await store.getConnectedAccount(req.auth!.userId, String(req.params.accountId));
    if (!account) {
      throw new AppError(404, "Connected account not found.");
    }
    await integrationManager.disconnectAndDelete(account);
    res.json({ disconnected: true, provider: account.provider });
  } catch (err) {
    next(err);
  }
});

export default router;
