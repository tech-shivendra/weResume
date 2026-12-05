import crypto from "node:crypto";
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default("0.0.0.0"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_BASE_URL: z.string().optional(),
  CORS_ALLOWED_ORIGINS: z.string().optional(),
  ENABLE_BACKGROUND_POLLERS: z.enum(["true", "false"]).optional(),
  MOBILE_DEEP_LINK_SCHEME: z.string().default("weresume://"),
  SUPABASE_URL: z.string().optional(),
  SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_JWT_SECRET: z.string().optional(),
  CREDENTIALS_ENCRYPTION_KEY: z.string().optional(),
  LOCAL_AUTH_SECRET: z.string().optional(),
  SQLITE_PATH: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  GITHUB_REDIRECT_URI: z.string().optional(),
  LINKEDIN_CLIENT_ID: z.string().optional(),
  LINKEDIN_CLIENT_SECRET: z.string().optional(),
  LINKEDIN_REDIRECT_URI: z.string().optional(),
  LINKEDIN_AUTH_REDIRECT_URI: z.string().optional(),
  REDIS_URL: z.string().optional(),
  JOB_FEED_API_URL: z.string().optional(),
  JOB_FEED_API_KEY: z.string().optional(),
  ADZUNA_APP_ID: z.string().optional(),
  ADZUNA_APP_KEY: z.string().optional(),
  ADZUNA_COUNTRY: z.string().default("in"),
  GREENHOUSE_BOARDS: z.string().default("gitlab,figma,vercel,cloudflare,stripe,groww"),
  LEVER_COMPANIES: z.string().default("includedhealth,palantir"),
  JOB_SYNC_INTERVAL_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
  ADMIN_EMAILS: z.string().optional(),
});

const parsed = envSchema.parse(process.env);

const isValidSupabaseUrl =
  Boolean(parsed.SUPABASE_URL) &&
  !parsed.SUPABASE_URL!.includes("your-project.supabase.co") &&
  Boolean(parsed.SUPABASE_SERVICE_ROLE_KEY) &&
  !parsed.SUPABASE_SERVICE_ROLE_KEY!.includes("your-supabase");

const defaultKey =
  parsed.NODE_ENV === "production"
    ? ""
    : crypto.createHash("sha256").update("nova-dev-ephemeral-key-do-not-use-in-prod").digest("hex");

const encryptionKeyHex =
  parsed.CREDENTIALS_ENCRYPTION_KEY && /^[0-9a-fA-F]{64}$/.test(parsed.CREDENTIALS_ENCRYPTION_KEY)
    ? parsed.CREDENTIALS_ENCRYPTION_KEY
    : defaultKey;

if (parsed.NODE_ENV === "production" && !encryptionKeyHex) {
  throw new Error("CREDENTIALS_ENCRYPTION_KEY (64 hex chars) is required in production.");
}

export function resolveRuntimeFlags(source: NodeJS.ProcessEnv, nodeEnv: "development" | "test" | "production") {
  const isCloudRun = Boolean(source.K_SERVICE);
  const isRender = Boolean(source.RENDER);
  const explicit = source.ENABLE_BACKGROUND_POLLERS;
  const enableBackgroundPollers =
    explicit !== undefined ? explicit === "true" : !isCloudRun && !isRender && nodeEnv !== "test";

  const appBaseUrl = (
    source.APP_BASE_URL?.trim() ||
    source.RENDER_EXTERNAL_URL?.trim() ||
    "http://localhost:4000"
  ).replace(/\/+$/, "");

  return {
    isCloudRun,
    isRender,
    enableBackgroundPollers,
    appBaseUrl,
  };
}

const runtimeFlags = resolveRuntimeFlags(process.env, parsed.NODE_ENV);

export const env = {
  port: parsed.PORT,
  host: parsed.HOST,
  nodeEnv: parsed.NODE_ENV,
  isCloudRun: runtimeFlags.isCloudRun,
  isRender: runtimeFlags.isRender,
  enableBackgroundPollers: runtimeFlags.enableBackgroundPollers,
  appBaseUrl: runtimeFlags.appBaseUrl,
  corsAllowedOrigins: (parsed.CORS_ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
  mobileDeepLinkScheme: parsed.MOBILE_DEEP_LINK_SCHEME,
  databaseMode: (isValidSupabaseUrl && parsed.NODE_ENV !== "test" ? "supabase" : "local") as
    | "supabase"
    | "local",
  supabaseUrl: parsed.SUPABASE_URL ?? "",
  supabaseAnonKey: parsed.SUPABASE_ANON_KEY ?? "",
  supabaseServiceRoleKey: parsed.SUPABASE_SERVICE_ROLE_KEY ?? "",
  supabaseJwtSecret: parsed.SUPABASE_JWT_SECRET ?? "",
  encryptionKeyHex,
  localAuthSecret:
    parsed.LOCAL_AUTH_SECRET ||
    crypto.createHash("sha256").update(`auth:${encryptionKeyHex}`).digest("hex"),
  sqlitePath:
    parsed.SQLITE_PATH ??
    (parsed.NODE_ENV === "test"
      ? ":memory:"
      : path.resolve(process.cwd(), "../../.nova-local.sqlite")),
  geminiApiKey: parsed.GEMINI_API_KEY || "",
  geminiModel: parsed.GEMINI_MODEL,
  githubClientId: parsed.GITHUB_CLIENT_ID || "",
  githubClientSecret: parsed.GITHUB_CLIENT_SECRET || "",
  githubRedirectUri:
    parsed.GITHUB_REDIRECT_URI || `${runtimeFlags.appBaseUrl}/api/v1/integrations/github/callback`,
  linkedinClientId: parsed.LINKEDIN_CLIENT_ID || "",
  linkedinClientSecret: parsed.LINKEDIN_CLIENT_SECRET || "",
  linkedinRedirectUri:
    parsed.LINKEDIN_REDIRECT_URI || `${runtimeFlags.appBaseUrl}/api/v1/integrations/linkedin/callback`,
  linkedinAuthRedirectUri:
    parsed.LINKEDIN_AUTH_REDIRECT_URI ||
    parsed.LINKEDIN_REDIRECT_URI ||
    `${runtimeFlags.appBaseUrl}/api/v1/auth/linkedin/callback`,
  redisUrl: parsed.REDIS_URL || "",
  jobFeedApiUrl: parsed.JOB_FEED_API_URL || "",
  jobFeedApiKey: parsed.JOB_FEED_API_KEY || "",
  adzunaAppId: parsed.ADZUNA_APP_ID || "",
  adzunaAppKey: parsed.ADZUNA_APP_KEY || "",
  adzunaCountry: parsed.ADZUNA_COUNTRY.toLowerCase(),
  greenhouseBoards: parsed.GREENHOUSE_BOARDS.split(",").map((s) => s.trim()).filter(Boolean),
  leverCompanies: parsed.LEVER_COMPANIES.split(",").map((s) => s.trim()).filter(Boolean),
  jobSyncIntervalMinutes: parsed.JOB_SYNC_INTERVAL_MINUTES,
  adminEmails: (parsed.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
};
