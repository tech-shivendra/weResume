import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import aiRouter from "./routes/v1/ai.js";
import atsRouter from "./routes/v1/ats.js";
import authRouter from "./routes/v1/auth.js";
import careerProfileRouter from "./routes/v1/careerProfile.js";
import dashboardInsightsRouter from "./routes/v1/dashboardInsights.js";
import integrationsRouter from "./routes/v1/integrations.js";
import jobsRouter from "./routes/v1/jobs.js";
import meRouter from "./routes/v1/me.js";
import privacyRouter from "./routes/v1/privacy.js";
import resumesRouter from "./routes/v1/resumes.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  app.use(helmet());
  app.use(cors());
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

  app.get("/api/v1/health", (_req, res) => {
    res.json({
      ok: true,
      service: "nova-api",
      databaseMode: env.databaseMode,
      features: {
        geminiConfigured: Boolean(env.geminiApiKey),
        githubOAuthConfigured: Boolean(env.githubClientId && env.githubClientSecret),
        linkedinOidcConfigured: Boolean(env.linkedinClientId && env.linkedinClientSecret),
        redisQueueConfigured: Boolean(env.redisUrl),
      },
    });
  });

  app.use("/api/v1/auth", authLimiter, authRouter);
  app.use("/api/v1/me", meRouter);
  app.use("/api/v1/integrations", integrationsRouter);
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
