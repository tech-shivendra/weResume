import { Router } from "express";
import { updatePreferencesSchema, updateProfileSchema } from "@nova/shared";
import { getStore } from "../../db/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { deleteUserAccount } from "../../services/privacyService.js";
import { getUnifiedProfile, recomputeReadiness } from "../../services/profileService.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    const store = getStore();
    const [profile, preferences] = await Promise.all([
      store.getProfile(req.auth!.userId),
      store.getPreferences(req.auth!.userId),
    ]);
    res.json({ profile, preferences });
  } catch (err) {
    next(err);
  }
});

router.patch("/", validateBody(updateProfileSchema), async (req, res, next) => {
  try {
    const body = req.body as {
      fullName?: string;
      headline?: string;
      avatarUrl?: string | null;
      onboardingStep?: number;
      onboardingCompleted?: boolean;
    };
    const updated = await getStore().updateProfile(req.auth!.userId, {
      fullName: body.fullName,
      headline: body.headline,
      avatarUrl: body.avatarUrl,
      onboardingStep: body.onboardingStep,
      onboardingCompletedAt: body.onboardingCompleted ? new Date().toISOString() : undefined,
    });
    await recomputeReadiness(req.auth!.userId);
    res.json({ profile: updated });
  } catch (err) {
    next(err);
  }
});

router.delete("/", async (req, res, next) => {
  try {
    const result = await deleteUserAccount(req.auth!.userId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get("/preferences", async (req, res, next) => {
  try {
    const preferences = await getStore().getPreferences(req.auth!.userId);
    res.json({ preferences });
  } catch (err) {
    next(err);
  }
});

router.patch("/preferences", validateBody(updatePreferencesSchema), async (req, res, next) => {
  try {
    const updated = await getStore().updatePreferences(req.auth!.userId, req.body);
    await recomputeReadiness(req.auth!.userId);
    res.json({ preferences: updated });
  } catch (err) {
    next(err);
  }
});

router.get("/profile", async (req, res, next) => {
  try {
    const unified = await getUnifiedProfile(req.auth!.userId);
    res.json(unified);
  } catch (err) {
    next(err);
  }
});

export default router;
