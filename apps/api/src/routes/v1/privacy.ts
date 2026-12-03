import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { deleteUserAccount, exportUserData } from "../../services/privacyService.js";

const router = Router();
router.use(requireAuth);

router.get("/export", async (req, res, next) => {
  try {
    const data = await exportUserData(req.auth!.userId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post(
  "/delete-account",
  validateBody(z.object({ confirm: z.literal(true) })),
  async (req, res, next) => {
    try {
      const result = await deleteUserAccount(req.auth!.userId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
