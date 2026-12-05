import { Router } from "express";
import { z } from "zod";
import { sendAgentMessageSchema, updateCareerContextSchema } from "@nova/shared";
import { getStore } from "../../db/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, validateBody } from "../../middleware/validate.js";
import { sendAgentMessage } from "../../services/aiService.js";
import { ingestUserCareerKnowledge } from "../../services/knowledgeBaseService.js";

const router = Router();
router.use(requireAuth);

router.get("/context", async (req, res, next) => {
  try {
    const store = getStore();
    let snapshot = await store.getCareerContextSnapshot(req.auth!.userId);
    if (!snapshot) {
      const ingested = await ingestUserCareerKnowledge(req.auth!.userId);
      snapshot = ingested.snapshot;
    }
    const nodes = await store.listKnowledgeNodes(req.auth!.userId);
    res.json({
      snapshot,
      indexedNodesCount: nodes.length,
      sources: Array.from(new Set(nodes.map((n) => n.sourcePlatform))),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/context/refresh", async (req, res, next) => {
  try {
    const result = await ingestUserCareerKnowledge(req.auth!.userId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.patch("/context", validateBody(updateCareerContextSchema), async (req, res, next) => {
  try {
    const store = getStore();
    const body = req.body as z.infer<typeof updateCareerContextSchema>;
    let snapshot = await store.getCareerContextSnapshot(req.auth!.userId);
    if (!snapshot) {
      snapshot = (await ingestUserCareerKnowledge(req.auth!.userId)).snapshot;
    }
    const nextDoc = {
      careerProfile: {
        ...snapshot.contextJson.careerProfile,
        ...(body.careerInterests ? { careerInterests: body.careerInterests } : {}),
        ...(body.learningGoals ? { learningGoals: body.learningGoals } : {}),
      },
      updatedAt: new Date().toISOString(),
    };
    const updated = await store.upsertCareerContextSnapshot(req.auth!.userId, {
      contextJson: nextDoc,
      userNotes: body.userNotes !== undefined ? body.userNotes : snapshot.userNotes,
      refreshedAt: nextDoc.updatedAt,
    });
    res.json({ snapshot: updated });
  } catch (err) {
    next(err);
  }
});

router.get("/knowledge", async (req, res, next) => {
  try {
    const nodes = await getStore().listKnowledgeNodes(req.auth!.userId);
    res.json({
      nodes: nodes.map(({ embedding: _emb, ...rest }) => rest),
    });
  } catch (err) {
    next(err);
  }
});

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
