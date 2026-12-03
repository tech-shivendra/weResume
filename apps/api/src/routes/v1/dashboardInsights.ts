import { Router } from "express";
import { z } from "zod";
import { roadmapGenerateSchema } from "@nova/shared";
import { getStore } from "../../db/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";
import { generateRoadmap, getCareerInsights } from "../../services/insightsService.js";
import { getDashboardData } from "../../services/profileService.js";

const router = Router();
router.use(requireAuth);

router.get("/dashboard", async (req, res, next) => {
  try {
    res.json(await getDashboardData(req.auth!.userId));
  } catch (err) {
    next(err);
  }
});

router.get("/insights", async (req, res, next) => {
  try {
    res.json(await getCareerInsights(req.auth!.userId));
  } catch (err) {
    next(err);
  }
});

router.get("/insights/skill-gaps", async (req, res, next) => {
  try {
    const insights = await getCareerInsights(req.auth!.userId);
    res.json({ targetRole: insights.targetRole, skillGaps: insights.skillGaps, summary: insights.summary });
  } catch (err) {
    next(err);
  }
});

router.post("/insights/roadmap", validateBody(roadmapGenerateSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof roadmapGenerateSchema>;
    const roadmap = await generateRoadmap(req.auth!.userId, body.planType, body.targetRole);
    res.status(201).json({ roadmap });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/insights/roadmap/tasks/:taskId",
  validateBody(z.object({ completed: z.boolean() })),
  async (req, res, next) => {
    try {
      const ok = await getStore().toggleRoadmapTask(
        req.auth!.userId,
        String(req.params.taskId),
        (req.body as { completed: boolean }).completed,
      );
      if (!ok) throw new AppError(404, "Roadmap task not found.");
      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
