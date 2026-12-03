import { Router } from "express";
import multer from "multer";
import { atsAnalyzeSchema } from "@nova/shared";
import { getStore } from "../../db/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/validate.js";
import { extractPdfText, runAtsAnalysis } from "../../services/atsService.js";

const router = Router();
router.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== "application/pdf") {
      cb(new AppError(400, "Only PDF uploads (max 5 MB) are supported."));
      return;
    }
    cb(null, true);
  },
});

router.post("/analyze", upload.single("resumePdf"), async (req, res, next) => {
  try {
    let resumeText = typeof req.body?.resumeText === "string" ? req.body.resumeText : undefined;
    if (req.file) {
      resumeText = await extractPdfText(req.file.buffer);
    }

    const parsed = atsAnalyzeSchema.safeParse({
      resumeVersionId: req.body?.resumeVersionId || undefined,
      resumeText,
      jobTitle: req.body?.jobTitle || undefined,
      jobDescription: req.body?.jobDescription,
    });

    if (!parsed.success) {
      res.status(400).json({
        error: "Validation failed",
        details: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
      return;
    }

    const analysis = await runAtsAnalysis(req.auth!.userId, parsed.data);
    res.status(201).json({ analysis });
  } catch (err) {
    next(err);
  }
});

router.get("/analyses", async (req, res, next) => {
  try {
    const analyses = await getStore().listAtsAnalyses(req.auth!.userId);
    res.json({ analyses });
  } catch (err) {
    next(err);
  }
});

router.get("/analyses/:id", async (req, res, next) => {
  try {
    const analysis = await getStore().getAtsAnalysis(req.auth!.userId, String(req.params.id));
    if (!analysis) throw new AppError(404, "ATS analysis not found.");
    res.json({ analysis });
  } catch (err) {
    next(err);
  }
});

export default router;
