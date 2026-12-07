import { Router } from "express";
import { z } from "zod";
import { createResumeVersionSchema, resolveSuggestionSchema, resumeSectionOrderSchema } from "@nova/shared";
import { getStore } from "../../db/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";
import {
  createNewResumeVersion,
  generateInitialResume,
  renderResumePdfBuffer,
  resolveResumeSuggestion,
  syncAndBuildLatestResume,
} from "../../services/resumeService.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    const store = getStore();
    const resumes = await store.listResumes(req.auth!.userId);
    const enriched = await Promise.all(
      resumes.map(async (r) => {
        const [versions, suggestions] = await Promise.all([
          store.listResumeVersions(req.auth!.userId, r.id),
          store.listResumeSuggestions(req.auth!.userId, r.id),
        ]);
        const activeVersion = versions.find((v) => v.id === r.activeVersionId) ?? versions[0] ?? null;
        return {
          ...r,
          activeVersion,
          versionsCount: versions.length,
          pendingSuggestions: suggestions.filter((s) => s.status === "pending"),
        };
      }),
    );
    res.json({ resumes: enriched });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/generate",
  validateBody(
    z.object({
      title: z.string().trim().min(1).max(120).optional(),
      targetRole: z.string().trim().min(1).max(100).optional(),
    }).optional(),
  ),
  async (req, res, next) => {
    try {
      const result = await generateInitialResume(req.auth!.userId, req.body);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/sync-and-build",
  validateBody(
    z.object({
      title: z.string().trim().min(1).max(120).optional(),
      targetRole: z.string().trim().min(1).max(100).optional(),
    }).optional(),
  ),
  async (req, res, next) => {
    try {
      const result = await syncAndBuildLatestResume(req.auth!.userId, req.body);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.get("/:id", async (req, res, next) => {
  try {
    const store = getStore();
    const resume = await store.getResume(req.auth!.userId, String(req.params.id));
    if (!resume) throw new AppError(404, "Resume not found.");
    const [versions, suggestions] = await Promise.all([
      store.listResumeVersions(req.auth!.userId, resume.id),
      store.listResumeSuggestions(req.auth!.userId, resume.id),
    ]);
    res.json({ resume, versions, suggestions });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/:id",
  validateBody(
    z.object({
      title: z.string().trim().min(1).max(120).optional(),
      targetRole: z.string().trim().min(1).max(100).optional(),
      activeVersionId: z.string().uuid().optional(),
      sectionOrder: resumeSectionOrderSchema.optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const updated = await getStore().updateResume(req.auth!.userId, String(req.params.id), req.body);
      if (!updated) throw new AppError(404, "Resume not found.");
      res.json({ resume: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete("/:id", async (req, res, next) => {
  try {
    const resumeId = String(req.params.id);
    const deleted = await getStore().deleteResume(req.auth!.userId, resumeId);
    if (!deleted) throw new AppError(404, "Resume not found.");
    res.json({ deleted: true, resumeId });
  } catch (err) {
    next(err);
  }
});

router.get("/:id/versions", async (req, res, next) => {
  try {
    const resume = await getStore().getResume(req.auth!.userId, String(req.params.id));
    if (!resume) throw new AppError(404, "Resume not found.");
    const versions = await getStore().listResumeVersions(req.auth!.userId, resume.id);
    res.json({ versions });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/versions", validateBody(createResumeVersionSchema), async (req, res, next) => {
  try {
    const result = await createNewResumeVersion(req.auth!.userId, String(req.params.id), req.body);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.post(
  "/:id/suggestions/:suggestionId/resolve",
  validateBody(resolveSuggestionSchema),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof resolveSuggestionSchema>;
      const result = await resolveResumeSuggestion(
        req.auth!.userId,
        String(req.params.id),
        String(req.params.suggestionId),
        body.action,
        body.editedText,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.post("/:id/export", async (req, res, next) => {
  try {
    const store = getStore();
    const resume = await store.getResume(req.auth!.userId, String(req.params.id));
    if (!resume) throw new AppError(404, "Resume not found.");

    const versionId =
      typeof req.body?.versionId === "string" ? req.body.versionId : resume.activeVersionId;
    const versions = await store.listResumeVersions(req.auth!.userId, resume.id);
    const version = versions.find((v) => v.id === versionId) ?? versions[0];
    if (!version) throw new AppError(404, "No resume version available to export.");

    const pdfBuffer = await renderResumePdfBuffer(version.content, resume.sectionOrder);
    const filename = `${resume.title.replace(/[^A-Za-z0-9_-]+/g, "_")}_v${version.versionNumber}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Length", String(pdfBuffer.length));
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
});

export default router;
