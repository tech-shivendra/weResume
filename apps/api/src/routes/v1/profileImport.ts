import { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import {
  approveImportJobSchema,
  startImportUploadSchema,
  submitTextImportSchema,
  updateImportRecordSchema,
} from "@nova/shared";
import { env } from "../../config/env.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";
import {
  approveAndSaveImportJob,
  createPdfImportJob,
  createTextImportJob,
  deleteImportJobForUser,
  editOrReviewImportRecord,
  getImportJobDetails,
  listImportJobsForUser,
  MAX_PROFILE_PDF_BYTES,
  startProfileImportJob,
} from "../../services/profileImportService.js";

const router = Router();
router.use(requireAuth);

const uploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: env.nodeEnv === "test" ? 500 : 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Upload rate limit exceeded. Please wait a few minutes before uploading again." },
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PROFILE_PDF_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype ?? "").toLowerCase();
    const isPdf =
      mime === "application/pdf" ||
      (mime === "application/octet-stream" && (file.originalname ?? "").toLowerCase().endsWith(".pdf"));
    if (!isPdf) {
      cb(new AppError(400, "Only PDF uploads (max 5 MB) are supported.", "UNSUPPORTED_FILE_FORMAT"));
      return;
    }
    cb(null, true);
  },
});

function handleUploadMiddleware(req: Request, res: Response, next: NextFunction) {
  upload.single("profilePdf")(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof AppError) {
      next(err);
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        next(new AppError(400, "PDF file exceeds the 5 MB limit.", "FILE_TOO_LARGE"));
        return;
      }
      next(new AppError(400, err.message, "INVALID_UPLOAD"));
      return;
    }
    next(err);
  });
}

router.post("/upload", uploadLimiter, handleUploadMiddleware, async (req, res, next) => {
  try {
    if (!req.file) {
      throw new AppError(400, "Please attach a PDF file in the 'profilePdf' field.", "EMPTY_DOCUMENT");
    }

    const parsed = startImportUploadSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError(400, "Explicit consent is required before uploading and extracting a PDF.", "CONSENT_REQUIRED");
    }

    const autoStartRaw = parsed.data.autoStart;
    const autoStart = autoStartRaw === undefined ? true : autoStartRaw === true || autoStartRaw === "true";

    const result = await createPdfImportJob({
      userId: req.auth!.userId,
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      fileName: req.file.originalname,
      source: parsed.data.source,
      consentAccepted: true,
      autoStart,
    });

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/text", uploadLimiter, validateBody(submitTextImportSchema), async (req, res, next) => {
  try {
    const body = req.body as ReturnType<typeof submitTextImportSchema.parse>;
    const result = await createTextImportJob({
      userId: req.auth!.userId,
      rawText: body.rawText,
      source: body.source,
      consentAccepted: body.consentAccepted,
      autoStart: body.autoStart,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.get("/jobs", async (req, res, next) => {
  try {
    const jobs = await listImportJobsForUser(req.auth!.userId);
    res.json({ jobs });
  } catch (err) {
    next(err);
  }
});

router.get("/jobs/:jobId", async (req, res, next) => {
  try {
    const result = await getImportJobDetails(req.auth!.userId, String(req.params.jobId));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/jobs/:jobId/start", async (req, res, next) => {
  try {
    const result = await startProfileImportJob(req.auth!.userId, String(req.params.jobId));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/jobs/:jobId/records/:recordId",
  validateBody(updateImportRecordSchema),
  async (req, res, next) => {
    try {
      const body = req.body as ReturnType<typeof updateImportRecordSchema.parse>;
      const updated = await editOrReviewImportRecord({
        userId: req.auth!.userId,
        jobId: String(req.params.jobId),
        recordId: String(req.params.recordId),
        reviewStatus: body.reviewStatus,
        normalizedValue: body.normalizedValue,
      });
      res.json({ record: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.post("/jobs/:jobId/approve", validateBody(approveImportJobSchema), async (req, res, next) => {
  try {
    const body = req.body as ReturnType<typeof approveImportJobSchema.parse>;
    const result = await approveAndSaveImportJob({
      userId: req.auth!.userId,
      jobId: String(req.params.jobId),
      recordIds: body.recordIds,
      acceptAllVerified: body.acceptAllVerified,
      minConfidence: body.minConfidence,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.delete("/jobs/:jobId", async (req, res, next) => {
  try {
    await deleteImportJobForUser(req.auth!.userId, String(req.params.jobId));
    res.json({ deleted: true, jobId: String(req.params.jobId) });
  } catch (err) {
    next(err);
  }
});

export default router;
