import { Router } from "express";
import { submitJobSchema } from "@nova/shared";
import { getStore } from "../../db/index.js";
import { runJobAggregation } from "../../jobs/services/jobAggregator.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";
import { getMatchedJobById, listMatchedJobs, validateJobAvailability } from "../../services/jobsService.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    const minSalaryRaw = typeof req.query.minSalary === "string" ? Number(req.query.minSalary) : undefined;
    const postedDaysRaw = typeof req.query.postedDays === "string" ? Number(req.query.postedDays) : undefined;

    const data = await listMatchedJobs(req.auth!.userId, {
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      workMode: typeof req.query.workMode === "string" ? req.query.workMode : undefined,
      remoteType: typeof req.query.remoteType === "string" ? req.query.remoteType : undefined,
      employmentType: typeof req.query.employmentType === "string" ? req.query.employmentType : undefined,
      location: typeof req.query.location === "string" ? req.query.location : undefined,
      minSalary: minSalaryRaw && Number.isFinite(minSalaryRaw) ? minSalaryRaw : undefined,
      postedDays: postedDaysRaw && Number.isFinite(postedDaysRaw) ? postedDaysRaw : undefined,
      entryLevelOnly: req.query.entryLevel === "true" || req.query.entryLevel === "1",
      savedOnly: req.query.savedOnly === "true" || req.query.savedOnly === "1",
      forceRefresh: req.query.refresh === "true" || req.query.refresh === "1",
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post("/refresh", async (req, res, next) => {
  try {
    const query = typeof req.body?.q === "string" ? req.body.q : undefined;
    const summary = await runJobAggregation({ query, forceRefresh: true });
    res.json({
      refreshed: true,
      persistedCount: summary.persistedCount,
      purgedExpiredCount: summary.purgedExpiredCount,
      totalUniqueJobs: summary.totalUniqueJobs,
      completedAt: summary.completedAt,
      providers: summary.providers.map((p) => ({
        provider: p.provider,
        configured: p.configured,
        ok: p.ok,
        fetchedCount: p.fetchedCount,
        error: p.error,
        fetchedAt: p.fetchedAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/submit", validateBody(submitJobSchema), async (req, res, next) => {
  try {
    const job = await getStore().createSubmittedJob(req.auth!.userId, req.body);
    res.status(201).json({ job });
  } catch (err) {
    next(err);
  }
});

router.get("/:id/validate", async (req, res, next) => {
  try {
    const job = await getStore().getJob(req.auth!.userId, String(req.params.id));
    if (!job) throw new AppError(404, "Job listing not found.");
    const validation = await validateJobAvailability(job);
    res.json({ jobId: job.id, ...validation });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const job = await getMatchedJobById(req.auth!.userId, String(req.params.id));
    if (!job) throw new AppError(404, "Job listing not found.");
    res.json({ job });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/save", async (req, res, next) => {
  try {
    const store = getStore();
    const jobId = String(req.params.id);
    const job = await store.getJob(req.auth!.userId, jobId);
    if (!job) throw new AppError(404, "Job listing not found.");
    await store.saveJob(req.auth!.userId, jobId);
    res.json({ saved: true });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id/save", async (req, res, next) => {
  try {
    await getStore().unsaveJob(req.auth!.userId, String(req.params.id));
    res.json({ saved: false });
  } catch (err) {
    next(err);
  }
});

export default router;
