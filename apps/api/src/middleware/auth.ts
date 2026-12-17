import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { getStore } from "../db/index.js";
import { SupabaseWeResumeStore } from "../db/supabaseStore.js";

export interface AuthContext {
  userId: string;
  sessionId?: string;
  email?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface LocalJwtPayload {
  sub: string;
  sid: string;
  email?: string;
  exp: number;
}

export function signLocalJwt(payload: Omit<LocalJwtPayload, "exp">, ttlSeconds = 60 * 60 * 24 * 7): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body: LocalJwtPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encodedBody = Buffer.from(JSON.stringify(body)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", env.localAuthSecret)
    .update(`${header}.${encodedBody}`)
    .digest("base64url");
  return `${header}.${encodedBody}.${sig}`;
}

export function verifyLocalJwt(token: string): LocalJwtPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts as [string, string, string];
  const expectedSig = crypto
    .createHmac("sha256", env.localAuthSecret)
    .update(`${header}.${body}`)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as LocalJwtPayload;
    if (!parsed.sub || !parsed.sid || parsed.exp * 1000 <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or invalid authorization header." });
    return;
  }
  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "Missing access token." });
    return;
  }

  const store = getStore();

  try {
    if (env.databaseMode === "supabase" && store instanceof SupabaseWeResumeStore) {
      const { data, error } = await store.getAdminClient().auth.getUser(token);
      if (error || !data.user) {
        res.status(401).json({ error: "Invalid or expired session token." });
        return;
      }
      const meta = data.user.user_metadata as Record<string, unknown> | undefined;
      await store.ensureUserScaffold(
        data.user.id,
        data.user.email ?? null,
        (meta?.full_name as string | undefined) ?? (meta?.name as string | undefined) ?? null,
        (meta?.avatar_url as string | undefined) ?? null,
      );
      req.auth = { userId: data.user.id, email: data.user.email ?? null };
      next();
      return;
    }

    const payload = verifyLocalJwt(token);
    if (!payload) {
      res.status(401).json({ error: "Invalid or expired session token." });
      return;
    }
    const valid = await store.isLocalSessionValid(payload.sid, payload.sub);
    if (!valid) {
      res.status(401).json({ error: "Session has been signed out or revoked." });
      return;
    }
    const profile = await store.getProfile(payload.sub);
    if (!profile) {
      res.status(401).json({ error: "Account not found." });
      return;
    }
    req.auth = { userId: payload.sub, sessionId: payload.sid, email: payload.email ?? profile.email };
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.auth?.userId) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  const store = getStore();
  const profile = await store.getProfile(req.auth.userId);
  const emailLower = (req.auth.email ?? profile?.email ?? "").toLowerCase();
  const isAdmin = profile?.role === "admin" || (emailLower ? env.adminEmails.includes(emailLower) : false);
  if (!isAdmin) {
    res.status(403).json({ error: "Administrator access required.", code: "ADMIN_REQUIRED" });
    return;
  }
  next();
}
