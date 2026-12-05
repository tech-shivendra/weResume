import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { env } from "./config/env.js";
import { getStore } from "./db/index.js";
import { errorHandler } from "./middleware/errorHandler.js";
import adminRouter from "./routes/v1/admin.js";
import aiRouter from "./routes/v1/ai.js";
import atsRouter from "./routes/v1/ats.js";
import authRouter from "./routes/v1/auth.js";
import careerProfileRouter from "./routes/v1/careerProfile.js";
import dashboardInsightsRouter from "./routes/v1/dashboardInsights.js";
import githubRouter from "./routes/v1/github.js";
import integrationsRouter from "./routes/v1/integrations.js";
import jobsRouter from "./routes/v1/jobs.js";
import linkedinRouter from "./routes/v1/linkedin.js";
import meRouter from "./routes/v1/me.js";
import privacyRouter from "./routes/v1/privacy.js";
import profileImportRouter from "./routes/v1/profileImport.js";
import resumesRouter from "./routes/v1/resumes.js";

export function isCorsOriginAllowed(origin?: string): boolean {
  if (!origin) {
    // Allow native mobile clients (React Native / Expo), health probes, and curl without Origin header.
    return true;
  }

  const normalized = origin.replace(/\/+$/, "");
  if (env.corsAllowedOrigins.some((allowed) => allowed.replace(/\/+$/, "") === normalized)) {
    return true;
  }

  try {
    const appOrigin = new URL(env.appBaseUrl).origin;
    if (normalized === appOrigin) {
      return true;
    }
  } catch {
    // Ignore malformed APP_BASE_URL when checking CORS allowlist
  }

  if (
    env.nodeEnv !== "production" &&
    (normalized.startsWith("http://localhost:") ||
      normalized.startsWith("http://127.0.0.1:") ||
      normalized.startsWith("exp://"))
  ) {
    return true;
  }

  return false;
}

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        callback(null, isCorsOriginAllowed(origin));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  );
  app.use(express.json({ limit: "2mb" }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.nodeEnv === "test" ? 500 : 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many authentication attempts. Please wait and try again." },
  });

  const expensiveLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: env.nodeEnv === "test" ? 500 : 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Rate limit exceeded for AI/ATS analysis. Please wait a moment." },
  });

  const handleHealth = async (_req: express.Request, res: express.Response) => {
    let dbConnected = false;
    try {
      await getStore().getAdminSettings();
      dbConnected = true;
    } catch {
      dbConnected = false;
    }
    const status = dbConnected ? "healthy" : "degraded";
    res.status(dbConnected ? 200 : 503).json({
      ok: dbConnected,
      apiAvailable: true,
      status,
      service: "nova-api",
      version: "2.0.0",
      environment: env.nodeEnv,
      timestamp: new Date().toISOString(),
      databaseMode: env.databaseMode,
      database: {
        mode: env.databaseMode,
        connected: dbConnected,
      },
      features: {
        geminiConfigured: Boolean(env.geminiApiKey),
        githubOAuthConfigured: Boolean(env.githubClientId && env.githubClientSecret),
        linkedinOidcConfigured: Boolean(env.linkedinClientId && env.linkedinClientSecret),
        adzunaConfigured: Boolean(env.adzunaAppId && env.adzunaAppKey),
        redisQueueConfigured: Boolean(env.redisUrl),
      },
    });
  };

  app.get("/api/health", (req, res) => {
    void handleHealth(req, res);
  });
  app.get("/api/v1/health", (req, res) => {
    void handleHealth(req, res);
  });

  app.use("/api/v1/auth", authLimiter, authRouter);
  app.use("/api/v1/me", meRouter);
  app.use("/api/v1/integrations", integrationsRouter);
  app.use("/api/v1/github", expensiveLimiter, githubRouter);
  app.use("/api/v1/admin", adminRouter);
  app.use("/api/v1/linkedin", linkedinRouter);
  app.use("/api/v1/profile-imports", expensiveLimiter, profileImportRouter);
  app.use("/api/v1/career-profile", careerProfileRouter);
  app.use("/api/v1", dashboardInsightsRouter);
  app.use("/api/v1/resumes", resumesRouter);
  app.use("/api/v1/ats", expensiveLimiter, atsRouter);
  app.use("/api/v1/jobs", jobsRouter);
  app.use("/api/v1/ai", expensiveLimiter, aiRouter);
  app.use("/api/v1/privacy", privacyRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: "Route not found" });
  });

  app.use(errorHandler);
  return app;
}
