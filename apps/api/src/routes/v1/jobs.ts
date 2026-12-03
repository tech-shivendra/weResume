import { Router } from "express";
import { submitJobSchema } from "@nova/shared";
import { getStore } from "../../db/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";
import { listMatchedJobs } from "../../services/jobsService.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    const data = await listMatchedJobs(req.auth!.userId, {
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      workMode: typeof req.query.workMode === "string" ? req.query.workMode : undefined,
      employmentType: typeof req.query.employmentType === "string" ? req.query.employmentType : undefined,
    });
    res.json(data);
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

router.get("/:id", async (req, res, next) => {
  try {
    const data = await listMatchedJobs(req.auth!.userId);
    const job = data.jobs.find((j) => j.id === String(req.params.id));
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
    if (!jobId.startsWith("dev-sample-")) {
      const job = await store.getJob(req.auth!.userId, jobId);
      if (!job) throw new AppError(404, "Job listing not found.");
    }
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
