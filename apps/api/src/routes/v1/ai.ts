import { Router } from "express";
import { z } from "zod";
import { sendAgentMessageSchema } from "@nova/shared";
import { getStore } from "../../db/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";
import { sendAgentMessage } from "../../services/aiService.js";

const router = Router();
router.use(requireAuth);

router.get("/conversations", async (req, res, next) => {
  try {
    const conversations = await getStore().listAiConversations(req.auth!.userId);
    res.json({ conversations });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/conversations",
  validateBody(z.object({ title: z.string().trim().min(1).max(120).optional() }).optional()),
  async (req, res, next) => {
    try {
      const conversation = await getStore().createAiConversation(
        req.auth!.userId,
        req.body?.title || "Career Copilot",
      );
      res.status(201).json({ conversation });
    } catch (err) {
      next(err);
    }
  },
);

router.get("/conversations/:id", async (req, res, next) => {
  try {
    const data = await getStore().getAiConversation(req.auth!.userId, String(req.params.id));
    if (!data) throw new AppError(404, "Conversation not found.");
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.delete("/conversations/:id", async (req, res, next) => {
  try {
    const ok = await getStore().deleteAiConversation(req.auth!.userId, String(req.params.id));
    if (!ok) throw new AppError(404, "Conversation not found.");
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/conversations/:id/messages",
  validateBody(sendAgentMessageSchema),
  async (req, res, next) => {
    try {
      const result = await sendAgentMessage(
        req.auth!.userId,
        String(req.params.id),
        (req.body as { content: string }).content,
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
