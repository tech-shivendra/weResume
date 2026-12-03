import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { getStore } from "../../db/index.js";
import { SupabaseNovaStore } from "../../db/supabaseStore.js";
import { generateOAuthState, generatePkcePair } from "../../lib/crypto.js";
import { requireAuth, signLocalJwt } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";

const router = Router();

const emailOtpRequestSchema = z.object({
  email: z.string().trim().email(),
  fullName: z.string().trim().min(1).max(120).optional(),
});

const emailOtpVerifySchema = z.object({
  email: z.string().trim().email(),
  code: z.string().trim().min(4).max(12),
  fullName: z.string().trim().min(1).max(120).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().trim().min(10),
});

export function isAllowedRedirectUri(uri: string): boolean {
  return (
    uri.startsWith(env.mobileDeepLinkScheme) ||
    uri.startsWith("weresume://") ||
    uri.startsWith("nova://") ||
    uri.startsWith("exp://") ||
    uri.startsWith("http://localhost:") ||
    uri.startsWith("http://127.0.0.1:") ||
    uri.startsWith("https://")
  );
}

function createAnonSupabaseClient() {
  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function issueSupabaseSessionForVerifiedEmail(
  store: SupabaseNovaStore,
  email: string,
  fullName?: string | null,
  avatarUrl?: string | null,
) {
  const admin = store.getAdminClient();
  const normalized = email.trim().toLowerCase();

  // Check if user exists via generateLink (or create if missing)
  let linkResult = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: normalized,
  });

  if (linkResult.error || !linkResult.data?.user) {
    const created = await admin.auth.admin.createUser({
      email: normalized,
      email_confirm: true,
      user_metadata: {
        ...(fullName ? { full_name: fullName } : {}),
        ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
      },
    });
    if (created.error || !created.data.user) {
      throw new AppError(500, created.error?.message || "Could not provision Supabase user.");
    }
    linkResult = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: normalized,
    });
  }

  const otp = linkResult.data?.properties?.email_otp;
  if (!otp) {
    throw new AppError(500, "Could not issue Supabase authentication session.");
  }

  const anon = createAnonSupabaseClient();
  const verified = await anon.auth.verifyOtp({
    email: normalized,
    token: otp,
    type: "email",
  });

  if (verified.error || !verified.data.session || !verified.data.user) {
    throw new AppError(500, verified.error?.message || "Could not verify Supabase session.");
  }

  const profile = await store.ensureUserScaffold(
    verified.data.user.id,
    verified.data.user.email ?? normalized,
    fullName ?? null,
    avatarUrl ?? null,
  );

  // Persist LinkedIn-provided name/avatar if missing on existing profile
  if ((fullName && !profile.fullName) || (avatarUrl && !profile.avatarUrl)) {
    const updated = await store.updateProfile(verified.data.user.id, {
      fullName: profile.fullName ?? fullName ?? null,
      avatarUrl: profile.avatarUrl ?? avatarUrl ?? null,
    });
    return {
      accessToken: verified.data.session.access_token,
      refreshToken: verified.data.session.refresh_token,
      user: updated,
    };
  }

  return {
    accessToken: verified.data.session.access_token,
    refreshToken: verified.data.session.refresh_token,
    user: profile,
  };
}

router.post("/email/request-otp", validateBody(emailOtpRequestSchema), async (req, res, next) => {
  try {
    const { email, fullName } = req.body as z.infer<typeof emailOtpRequestSchema>;
    const store = getStore();

    if (env.databaseMode === "supabase" && store instanceof SupabaseNovaStore) {
      const client = createAnonSupabaseClient();
      const { error } = await client.auth.signInWithOtp({
        email: email.trim().toLowerCase(),
        options: {
          shouldCreateUser: true,
          ...(fullName ? { data: { full_name: fullName } } : {}),
        },
      });
      if (error) throw new AppError(400, error.message);
      res.json({
        sent: true,
        mode: "supabase",
        message: "Check your email for the 6-digit verification code or magic link.",
      });
      return;
    }

    const code = env.nodeEnv === "production" ? String(crypto.randomInt(100000, 999999)) : "123456";
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    await store.createOtpChallenge(email, code, expiresAt);

    res.json({
      sent: true,
      mode: "local",
      message: "Verification code generated for local development.",
      ...(env.nodeEnv !== "production" ? { devCode: code } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/email/verify-otp", validateBody(emailOtpVerifySchema), async (req, res, next) => {
  try {
    const { email, code, fullName } = req.body as z.infer<typeof emailOtpVerifySchema>;
    const store = getStore();

    if (env.databaseMode === "supabase" && store instanceof SupabaseNovaStore) {
      const client = createAnonSupabaseClient();
      const { data, error } = await client.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: code.trim(),
        type: "email",
      });
      if (error || !data.session || !data.user) {
        throw new AppError(401, error?.message || "Invalid or expired verification code.");
      }
      const profile = await store.ensureUserScaffold(
        data.user.id,
        data.user.email ?? email,
        fullName ?? null,
        null,
      );
      res.json({
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        user: profile,
      });
      return;
    }

    const verification = await store.verifyOtpChallenge(email, code);
    if (!verification.valid) {
      throw new AppError(401, verification.reason || "Invalid or expired verification code.");
    }

    const profile = await store.createOrGetLocalUser(email, fullName ?? null, null);
    const sessionId = crypto.randomUUID();
    await store.createLocalSession(sessionId, profile.id, new Date(Date.now() + 7 * 86400 * 1000).toISOString());
    const accessToken = signLocalJwt({ sub: profile.id, sid: sessionId, email: profile.email ?? undefined });

    res.json({
      accessToken,
      user: profile,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/refresh", validateBody(refreshSchema), async (req, res, next) => {
  try {
    const { refreshToken } = req.body as z.infer<typeof refreshSchema>;
    const store = getStore();

    if (env.databaseMode === "supabase" && store instanceof SupabaseNovaStore) {
      const client = createAnonSupabaseClient();
      const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data.session || !data.user) {
        throw new AppError(401, error?.message || "Session refresh failed. Please sign in again.");
      }
      const profile = await store.ensureUserScaffold(data.user.id, data.user.email ?? null);
      res.json({
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        user: profile,
      });
      return;
    }

    throw new AppError(400, "Refresh endpoint is only required in Supabase Auth mode.");
  } catch (err) {
    next(err);
  }
});

router.get("/linkedin/start", async (req, res, next) => {
  try {
    const store = getStore();
    if (!env.linkedinClientId || !env.linkedinClientSecret) {
      res.status(501).json({
        error:
          "LinkedIn OpenID Connect is not configured on this server. Set LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET or use Email OTP.",
        code: "LINKEDIN_OIDC_UNCONFIGURED",
      });
      return;
    }

    const requestedRedirect =
      typeof req.query.redirect_to === "string"
        ? req.query.redirect_to
        : `${env.mobileDeepLinkScheme}auth/callback`;

    if (!isAllowedRedirectUri(requestedRedirect)) {
      throw new AppError(400, "Invalid redirect_to URI.");
    }

    const state = generateOAuthState();
    const { codeVerifier } = generatePkcePair();

    await store.saveOAuthState({
      state,
      userId: null,
      provider: "linkedin_auth",
      codeVerifier,
      redirectTo: requestedRedirect,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });

    const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", env.linkedinClientId);
    url.searchParams.set("redirect_uri", `${env.appBaseUrl}/api/v1/auth/linkedin/callback`);
    url.searchParams.set("scope", "openid profile email");
    url.searchParams.set("state", state);

    res.json({ authorizationUrl: url.toString() });
  } catch (err) {
    next(err);
  }
});

router.get("/linkedin/callback", async (req, res, next) => {
  try {
    const code = String(req.query.code ?? "");
    const state = String(req.query.state ?? "");
    if (!code || !state) {
      throw new AppError(400, "Missing OAuth code or state.");
    }

    const store = getStore();
    const savedState = await store.consumeOAuthState(state, "linkedin_auth");
    if (!savedState) {
      throw new AppError(400, "Invalid or expired LinkedIn OAuth state.");
    }

    const tokenRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: `${env.appBaseUrl}/api/v1/auth/linkedin/callback`,
        client_id: env.linkedinClientId,
        client_secret: env.linkedinClientSecret,
      }).toString(),
    });
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new AppError(400, "LinkedIn OpenID exchange failed.");
    }

    const userRes = await fetch("https://api.linkedin.com/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    const claims = (await userRes.json()) as { email?: string; name?: string; picture?: string; sub?: string };
    if (!claims.email) {
      throw new AppError(400, "LinkedIn did not grant an email claim required for sign-in.");
    }

    let accessToken = "";
    let refreshToken: string | undefined;
    let userProfile;

    if (env.databaseMode === "supabase" && store instanceof SupabaseNovaStore) {
      const issued = await issueSupabaseSessionForVerifiedEmail(
        store,
        claims.email,
        claims.name ?? null,
        claims.picture ?? null,
      );
      accessToken = issued.accessToken;
      refreshToken = issued.refreshToken;
      userProfile = issued.user;
    } else {
      const profile = await store.createOrGetLocalUser(claims.email, claims.name ?? null, claims.picture ?? null);
      const sessionId = crypto.randomUUID();
      await store.createLocalSession(sessionId, profile.id, new Date(Date.now() + 7 * 86400 * 1000).toISOString());
      accessToken = signLocalJwt({ sub: profile.id, sid: sessionId, email: profile.email ?? undefined });
      userProfile = profile;
    }

    if (savedState.redirectTo && isAllowedRedirectUri(savedState.redirectTo)) {
      const target = new URL(savedState.redirectTo);
      target.searchParams.set("token", accessToken);
      if (refreshToken) {
        target.searchParams.set("refresh_token", refreshToken);
      }
      res.redirect(target.toString());
      return;
    }

    res.json({
      accessToken,
      ...(refreshToken ? { refreshToken } : {}),
      user: userProfile,
      notice: "Signed in with LinkedIn OpenID Connect.",
    });
  } catch (err) {
    next(err);
  }
});

router.post("/signout", requireAuth, async (req, res, next) => {
  try {
    const store = getStore();
    if (req.auth?.sessionId) {
      await store.revokeLocalSession(req.auth.sessionId, req.auth.userId);
    }
    res.json({ signedOut: true });
  } catch (err) {
    next(err);
  }
});

export default router;
