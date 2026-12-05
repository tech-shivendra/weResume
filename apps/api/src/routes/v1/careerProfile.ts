import { Router } from "express";
import { z } from "zod";
import {
  achievementInputSchema,
  CENTRALIZED_RECORD_CATEGORIES,
  educationInputSchema,
  experienceInputSchema,
  projectInputSchema,
  skillInputSchema,
  VERIFICATION_STATUSES,
} from "@nova/shared";
import { getStore } from "../../db/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";
import { ingestUserCareerKnowledge } from "../../services/knowledgeBaseService.js";
import { getUnifiedProfile, recomputeReadiness } from "../../services/profileService.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    res.json(await getUnifiedProfile(req.auth!.userId));
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/",
  validateBody(z.object({ summary: z.string().trim().max(2500).nullable().optional() })),
  async (req, res, next) => {
    try {
      const updated = await getStore().updateCareerProfile(req.auth!.userId, {
        summary: req.body.summary,
      });
      await recomputeReadiness(req.auth!.userId);
      res.json({ careerProfile: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.get("/evidence", async (req, res, next) => {
  try {
    const evidence = await getStore().listEvidenceSources(req.auth!.userId);
    res.json({ evidence });
  } catch (err) {
    next(err);
  }
});

// Projects CRUD
router.post("/projects", validateBody(projectInputSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof projectInputSchema>;
    const project = await getStore().createProject(req.auth!.userId, {
      title: body.title,
      description: body.description,
      techStack: body.techStack,
      repoUrl: body.repoUrl ?? null,
      liveUrl: body.liveUrl ?? null,
      stars: body.stars,
      externalId: null,
      provenance: "user",
      userApproved: true,
    });
    await recomputeReadiness(req.auth!.userId);
    res.status(201).json({ project });
  } catch (err) {
    next(err);
  }
});

router.patch("/projects/:id", validateBody(projectInputSchema.partial()), async (req, res, next) => {
  try {
    const updated = await getStore().updateProject(req.auth!.userId, String(req.params.id), req.body);
    if (!updated) throw new AppError(404, "Project not found.");
    await recomputeReadiness(req.auth!.userId);
    res.json({ project: updated });
  } catch (err) {
    next(err);
  }
});

router.delete("/projects/:id", async (req, res, next) => {
  try {
    const ok = await getStore().deleteProject(req.auth!.userId, String(req.params.id));
    if (!ok) throw new AppError(404, "Project not found.");
    await recomputeReadiness(req.auth!.userId);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// Experiences CRUD
router.post("/experiences", validateBody(experienceInputSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof experienceInputSchema>;
    const experience = await getStore().createExperience(req.auth!.userId, {
      title: body.title,
      company: body.company,
      location: body.location ?? null,
      startDate: body.startDate,
      endDate: body.endDate ?? null,
      isCurrent: body.isCurrent,
      description: body.description,
      provenance: "user",
      userApproved: true,
      conflictFlagged: false,
    });
    await recomputeReadiness(req.auth!.userId);
    res.status(201).json({ experience });
  } catch (err) {
    next(err);
  }
});

router.delete("/experiences/:id", async (req, res, next) => {
  try {
    const ok = await getStore().deleteExperience(req.auth!.userId, String(req.params.id));
    if (!ok) throw new AppError(404, "Experience not found.");
    await recomputeReadiness(req.auth!.userId);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// Education CRUD
router.post("/education", validateBody(educationInputSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof educationInputSchema>;
    const education = await getStore().createEducation(req.auth!.userId, {
      institution: body.institution,
      degree: body.degree,
      fieldOfStudy: body.fieldOfStudy ?? null,
      startYear: body.startYear ?? null,
      endYear: body.endYear ?? null,
      grade: body.grade ?? null,
      provenance: "user",
      userApproved: true,
    });
    await recomputeReadiness(req.auth!.userId);
    res.status(201).json({ education });
  } catch (err) {
    next(err);
  }
});

router.delete("/education/:id", async (req, res, next) => {
  try {
    const ok = await getStore().deleteEducation(req.auth!.userId, String(req.params.id));
    if (!ok) throw new AppError(404, "Education entry not found.");
    await recomputeReadiness(req.auth!.userId);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// Skills CRUD
router.post("/skills", validateBody(skillInputSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof skillInputSchema>;
    const skill = await getStore().upsertUserSkill(req.auth!.userId, {
      name: body.name,
      level: body.level,
      evidenceCount: 1,
      provenance: "user",
      userApproved: true,
    });
    await recomputeReadiness(req.auth!.userId);
    res.status(201).json({ skill });
  } catch (err) {
    next(err);
  }
});

router.delete("/skills/:id", async (req, res, next) => {
  try {
    const ok = await getStore().deleteUserSkill(req.auth!.userId, String(req.params.id));
    if (!ok) throw new AppError(404, "Skill not found.");
    await recomputeReadiness(req.auth!.userId);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// Achievements & Certifications CRUD
router.post("/achievements", validateBody(achievementInputSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof achievementInputSchema>;
    const achievement = await getStore().createAchievement(req.auth!.userId, {
      title: body.title,
      issuerOrEvent: body.issuerOrEvent ?? null,
      type: body.type,
      awardedAt: body.awardedAt ?? null,
      credentialUrl: body.credentialUrl ?? null,
      provenance: "user",
      userApproved: true,
    });
    res.status(201).json({ achievement });
  } catch (err) {
    next(err);
  }
});

router.delete("/achievements/:id", async (req, res, next) => {
  try {
    const ok = await getStore().deleteAchievement(req.auth!.userId, String(req.params.id));
    if (!ok) throw new AppError(404, "Achievement not found.");
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// Centralized Normalized Career Records & Conflict Control (Phase 5)
router.get("/records", async (req, res, next) => {
  try {
    const catParam = typeof req.query.category === "string" ? req.query.category : undefined;
    const category =
      catParam && (CENTRALIZED_RECORD_CATEGORIES as readonly string[]).includes(catParam)
        ? (catParam as (typeof CENTRALIZED_RECORD_CATEGORIES)[number])
        : undefined;
    const records = await getStore().listCareerRecords(req.auth!.userId, category);
    res.json({ records });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/records/:id",
  validateBody(
    z.object({
      title: z.string().trim().min(1).max(200).optional(),
      description: z.string().trim().max(3000).optional(),
      userApproved: z.boolean().optional(),
      verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const updated = await getStore().updateCareerRecord(req.auth!.userId, String(req.params.id), {
        ...req.body,
        userEdited: true,
      });
      if (!updated) throw new AppError(404, "Career record not found.");
      await ingestUserCareerKnowledge(req.auth!.userId).catch(() => {});
      res.json({ record: updated });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
