import crypto from "node:crypto";
import { env } from "../config/env.js";
import { AppError } from "../middleware/validate.js";

export const LINKEDIN_AUTH_URL = "https://www.linkedin.com/oauth/v2/authorization";
export const LINKEDIN_TOKEN_URL = "https://www.linkedin.com/oauth/v2/accessToken";
export const LINKEDIN_USERINFO_URL = "https://api.linkedin.com/v2/userinfo";
export const LINKEDIN_JWKS_URL = "https://www.linkedin.com/oauth/openid/jwks";
export const LINKEDIN_EXPECTED_ISSUER = "https://www.linkedin.com/oauth";

export interface LinkedInJwk extends crypto.JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
  kty: string;
}

export interface VerifiedLinkedInIdTokenClaims {
  iss: string;
  aud: string | string[];
  sub: string;
  exp: number;
  iat: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
}

let cachedJwks: { keys: LinkedInJwk[]; fetchedAt: number } | null = null;
const JWKS_TTL_MS = 5 * 60 * 1000;

export function clearLinkedInJwksCache(): void {
  cachedJwks = null;
}

export async function fetchLinkedInJwks(forceRefresh = false): Promise<LinkedInJwk[]> {
  if (!forceRefresh && cachedJwks && Date.now() - cachedJwks.fetchedAt < JWKS_TTL_MS) {
    return cachedJwks.keys;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(LINKEDIN_JWKS_URL, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new AppError(502, `LinkedIn JWKS endpoint returned status ${res.status}.`, "LINKEDIN_JWKS_ERROR");
    }
    const json = (await res.json()) as { keys?: LinkedInJwk[] };
    if (!Array.isArray(json.keys) || json.keys.length === 0) {
      throw new AppError(502, "LinkedIn JWKS response did not include signing keys.", "LINKEDIN_JWKS_ERROR");
    }
    cachedJwks = { keys: json.keys, fetchedAt: Date.now() };
    return json.keys;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new AppError(504, "Timed out fetching LinkedIn signing keys.", "LINKEDIN_TIMEOUT");
    }
    throw new AppError(502, "Could not fetch LinkedIn OIDC signing keys.", "LINKEDIN_JWKS_ERROR");
  } finally {
    clearTimeout(timeout);
  }
}

function decodeBase64UrlJson<T>(segment: string, label: string): T {
  try {
    const raw = Buffer.from(segment, "base64url").toString("utf8");
    return JSON.parse(raw) as T;
  } catch {
    throw new AppError(401, `Malformed LinkedIn ID token ${label}.`, "INVALID_ID_TOKEN");
  }
}

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const ALG_TO_NODE_HASH: Record<string, string> = {
  RS256: "RSA-SHA256",
  RS384: "RSA-SHA384",
  RS512: "RSA-SHA512",
};

export async function verifyLinkedInIdToken(params: {
  idToken: string;
  expectedNonce?: string | null;
  expectedClientId?: string;
  jwksLoader?: (forceRefresh: boolean) => Promise<LinkedInJwk[]>;
  nowSeconds?: number;
}): Promise<VerifiedLinkedInIdTokenClaims> {
  const parts = params.idToken.split(".");
  if (parts.length !== 3) {
    throw new AppError(401, "Invalid LinkedIn ID token format.", "INVALID_ID_TOKEN");
  }

  const [headerSeg, payloadSeg, sigSeg] = parts as [string, string, string];
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string; typ?: string }>(headerSeg, "header");
  const claims = decodeBase64UrlJson<VerifiedLinkedInIdTokenClaims>(payloadSeg, "payload");

  const nodeAlg = header.alg ? ALG_TO_NODE_HASH[header.alg] : undefined;
  if (!nodeAlg) {
    throw new AppError(401, "Unsupported LinkedIn ID token signing algorithm.", "INVALID_ID_TOKEN");
  }

  const loadKeys = params.jwksLoader ?? fetchLinkedInJwks;
  let keys = await loadKeys(false);
  let jwk = keys.find((k) => (!header.kid || k.kid === header.kid) && k.kty === "RSA");
  if (!jwk) {
    keys = await loadKeys(true);
    jwk = keys.find((k) => (!header.kid || k.kid === header.kid) && k.kty === "RSA");
  }
  if (!jwk) {
    throw new AppError(401, "Matching LinkedIn JWKS signing key not found.", "INVALID_ID_TOKEN");
  }

  let verified = false;
  try {
    const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
    const sigBuffer = Buffer.from(sigSeg, "base64url");
    verified = crypto.verify(nodeAlg, Buffer.from(`${headerSeg}.${payloadSeg}`), publicKey, sigBuffer);
  } catch {
    verified = false;
  }

  if (!verified) {
    throw new AppError(401, "LinkedIn ID token signature verification failed.", "INVALID_ID_TOKEN");
  }

  if (claims.iss !== LINKEDIN_EXPECTED_ISSUER) {
    throw new AppError(401, "Invalid LinkedIn ID token issuer.", "INVALID_ID_TOKEN");
  }

  const expectedAud = params.expectedClientId ?? env.linkedinClientId;
  const audValid = Array.isArray(claims.aud)
    ? claims.aud.includes(expectedAud)
    : claims.aud === expectedAud;
  if (!expectedAud || !audValid) {
    throw new AppError(401, "Invalid LinkedIn ID token audience.", "INVALID_ID_TOKEN");
  }

  const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== "number" || claims.exp + 30 < nowSec) {
    throw new AppError(401, "LinkedIn ID token has expired.", "INVALID_ID_TOKEN");
  }

  if (params.expectedNonce) {
    if (!claims.nonce || !constantTimeMatch(claims.nonce, params.expectedNonce)) {
      throw new AppError(401, "LinkedIn ID token nonce verification failed.", "INVALID_ID_TOKEN");
    }
  }

  if (!claims.sub || typeof claims.sub !== "string") {
    throw new AppError(401, "LinkedIn ID token missing subject identifier.", "INVALID_ID_TOKEN");
  }

  return claims;
}

export async function exchangeLinkedInAuthorizationCode(params: {
  code: string;
  redirectUri: string;
}): Promise<{ accessToken: string; idToken?: string; expiresIn?: number; scope?: string }> {
  if (!env.linkedinClientId || !env.linkedinClientSecret) {
    throw new AppError(500, "LinkedIn OIDC credentials are not configured on the backend.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const tokenRes = await fetch(LINKEDIN_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: params.code,
        redirect_uri: params.redirectUri,
        client_id: env.linkedinClientId,
        client_secret: env.linkedinClientSecret,
      }).toString(),
      signal: controller.signal,
    });

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      id_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      const desc = tokenJson.error_description || tokenJson.error || "LinkedIn token exchange failed.";
      const code =
        tokenJson.error === "invalid_grant" ? "LINKEDIN_CODE_EXPIRED" : "LINKEDIN_TOKEN_ERROR";
      throw new AppError(400, desc, code);
    }

    return {
      accessToken: tokenJson.access_token,
      idToken: tokenJson.id_token,
      expiresIn: tokenJson.expires_in,
      scope: tokenJson.scope,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new AppError(504, "Timed out communicating with LinkedIn OAuth.", "LINKEDIN_TIMEOUT");
    }
    throw new AppError(502, "Failed to reach LinkedIn token endpoint.", "LINKEDIN_NETWORK_ERROR");
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchLinkedInUserInfo(accessToken: string): Promise<{
  sub?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  email?: string;
  email_verified?: boolean;
  picture?: string;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(LINKEDIN_USERINFO_URL, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      throw new AppError(
        401,
        "LinkedIn authorization expired or lacks required OpenID permissions.",
        "PROVIDER_AUTH_EXPIRED",
      );
    }
    if (!res.ok) {
      throw new AppError(502, `LinkedIn userinfo returned status ${res.status}.`, "LINKEDIN_API_ERROR");
    }
    return (await res.json()) as {
      sub?: string;
      name?: string;
      given_name?: string;
      family_name?: string;
      email?: string;
      email_verified?: boolean;
      picture?: string;
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new AppError(504, "Timed out reading LinkedIn user profile.", "LINKEDIN_TIMEOUT");
    }
    throw new AppError(502, "Could not reach LinkedIn userinfo endpoint.", "LINKEDIN_API_ERROR");
  } finally {
    clearTimeout(timeout);
  }
}
