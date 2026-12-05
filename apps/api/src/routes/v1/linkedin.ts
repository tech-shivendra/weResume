import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { getConnector } from "../../connectors/registry.js";
import { getStore } from "../../db/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";
import { completeLinkedInAuthWithSavedState, isAllowedRedirectUri } from "./auth.js";

const router = Router();

const startConnectSchema = z.object({
  redirectTo: z.string().trim().min(3).max(500).optional(),
  consentAccepted: z.boolean().optional(),
});

// Dedicated LinkedIn OIDC callback (delegates to user connect or sign-in flow based on saved state)
router.get("/callback", async (req, res, next) => {
  try {
    const code = String(req.query.code ?? "");
    const state = String(req.query.state ?? "");
    const oauthError = typeof req.query.error === "string" ? req.query.error : undefined;
    const oauthErrorDescription =
      typeof req.query.error_description === "string" ? req.query.error_description : undefined;

    if (!state || (!code && !oauthError)) {
      throw new AppError(400, "Missing OAuth authorization code or state.", "MISSING_OAUTH_CODE");
    }

    const store = getStore();
    const connectState = await store.consumeOAuthState(state, "linkedin");
    if (connectState && connectState.userId) {
      if (oauthError) {
        const msg = oauthErrorDescription || oauthError || "LinkedIn connection cancelled.";
        if (connectState.redirectTo && isAllowedRedirectUri(connectState.redirectTo)) {
          const target = new URL(connectState.redirectTo);
          target.searchParams.set("provider", "linkedin");
          target.searchParams.set("error", msg);
          res.redirect(target.toString());
          return;
        }
        throw new AppError(400, msg, "OAUTH_CANCELLED");
      }

      const connector = getConnector("linkedin");
      const account = await connector.authorize({
        code,
        state,
        codeVerifier: connectState.codeVerifier,
        nonce: connectState.nonce ?? null,
        userId: connectState.userId,
      });

      if (connectState.redirectTo && isAllowedRedirectUri(connectState.redirectTo)) {
        const target = new URL(connectState.redirectTo);
        target.searchParams.set("provider", "linkedin");
        target.searchParams.set("status", "connected");
        res.redirect(target.toString());
        return;
      }

      res.status(200).json({
        connected: true,
        account,
      });
      return;
    }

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

    throw new AppError(400, "Invalid or expired LinkedIn OAuth state.", "INVALID_OAUTH_STATE");
  } catch (err) {
    next(err);
  }
});

router.use(requireAuth);

router.get("/status", async (req, res, next) => {
  try {
    const store = getStore();
    const account = await store.getConnectedAccountByProvider(req.auth!.userId, "linkedin");
    if (!account) {
      res.json({
        configured: Boolean(env.linkedinClientId && env.linkedinClientSecret),
        status: "not_connected",
        connected: false,
        identityOnly: true,
        account: null,
        identity: null,
      });
      return;
    }

    const metadata = account.metadata ?? {};
    const status =
      account.status === "needs_attention"
        ? "failed"
        : account.status === "disconnected"
          ? "not_connected"
          : account.status === "pending"
            ? "connecting"
            : "connected";

    res.json({
      configured: Boolean(env.linkedinClientId && env.linkedinClientSecret),
      status,
      connected: status === "connected",
      identityOnly: true,
      account,
      identity: {
        subjectId: (metadata.oidcSubject as string | null) ?? account.externalUserId ?? null,
        name: (metadata.name as string | null) ?? null,
        email: (metadata.email as string | null) ?? null,
        emailVerified: typeof metadata.emailVerified === "boolean" ? metadata.emailVerified : null,
        picture: (metadata.picture as string | null) ?? (metadata.avatarUrl as string | null) ?? null,
        profileUrl: (metadata.profileUrl as string | null) ?? null,
        scopes: account.scopes,
        lastSyncedAt: account.lastSyncedAt,
        lastError: account.lastError,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/start", validateBody(startConnectSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof startConnectSchema>;
    if (body.redirectTo && !isAllowedRedirectUri(body.redirectTo)) {
      throw new AppError(400, "Invalid redirectTo URI.");
    }

    const connector = getConnector("linkedin");
    const result = await connector.connect({
      userId: req.auth!.userId,
      authMode: "oauth",
      redirectTo: body.redirectTo ?? `${env.mobileDeepLinkScheme}integrations/callback`,
    });

    res.status(200).json({
      requiresRedirect: result.requiresRedirect,
      authorizationUrl: result.authorizationUrl ?? null,
      account: result.account,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/disconnect", async (req, res, next) => {
  try {
    const store = getStore();
    const account = await store.getConnectedAccountByProvider(req.auth!.userId, "linkedin");
    if (!account) {
      res.json({ disconnected: true, alreadyDisconnected: true });
      return;
    }
    const connector = getConnector("linkedin");
    await connector.disconnect(account);
    res.json({ disconnected: true, provider: "linkedin" });
  } catch (err) {
    next(err);
  }
});

export default router;
