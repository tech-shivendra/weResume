import { Router } from "express";
import { adminUpdateConfigSchema } from "@nova/shared";
import { z } from "zod";
import { env } from "../../config/env.js";
import { getStore } from "../../db/index.js";
import { requireAdmin, requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";

const router = Router();
router.use(requireAuth, requireAdmin);

router.get("/config", async (_req, res, next) => {
  try {
    const store = getStore();
    const settings = await store.getAdminSettings();
    res.json({
      settings,
      configuredSecrets: {
        geminiConfigured: Boolean(env.geminiApiKey),
        githubOAuthConfigured: Boolean(env.githubClientId && env.githubClientSecret),
        linkedinOidcConfigured: Boolean(env.linkedinClientId && env.linkedinClientSecret),
        supabaseConfigured: env.databaseMode === "supabase",
        redisConfigured: Boolean(env.redisUrl),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/config", validateBody(adminUpdateConfigSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof adminUpdateConfigSchema>;
    const updated = await getStore().updateAdminSettings(body, req.auth!.userId);
    res.json({ settings: updated });
  } catch (err) {
    next(err);
  }
});

router.get("/usage", async (_req, res, next) => {
  try {
    const store = getStore();
    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const last30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const [daily, monthly, settings] = await Promise.all([
      store.getGlobalUsageMetrics(last24h),
      store.getGlobalUsageMetrics(last30d),
      store.getAdminSettings(),
    ]);
    res.json({
      daily,
      monthly,
      limits: {
        dailyAiRequestLimit: settings.dailyAiRequestLimit,
        dailyRepoAnalysisLimit: settings.dailyRepoAnalysisLimit,
        dailySyncLimit: settings.dailySyncLimit,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
