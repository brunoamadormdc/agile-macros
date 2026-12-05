const express = require("express");
const { z } = require("zod");
const env = require("../config/env");
const Event = require("../models/Event");
const { validateOrThrow } = require("../utils/validation");
const { ensureISODate } = require("../utils/dates");
const { runTurn } = require("../assistant/agent");
const { confirmDraft, discardDraft } = require("../assistant/drafts");

const router = express.Router();

const chatSchema = z.object({
  message: z.string().trim().min(1).max(1500),
  conversationId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  // Data local do usuário: o servidor pode estar em outro fuso.
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const idSchema = z.string().regex(/^[a-f\d]{24}$/i);

router.post("/chat", async (req, res, next) => {
  try {
    const payload = validateOrThrow(chatSchema, req.body, "Mensagem inválida");
    const today = payload.today || new Date().toISOString().slice(0, 10);
    ensureISODate(today);

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const used = await Event.countDocuments({
      name: "assistant_turn",
      userId: req.user.id,
      createdAt: { $gte: since },
    });
    if (used >= env.assistantMessagesPerDay) {
      const err = new Error(
        `Você usou as ${env.assistantMessagesPerDay} mensagens do assistente de hoje. Volte amanhã ou registre manualmente.`,
      );
      err.status = 429;
      throw err;
    }
    // Conta a cota antes de chamar o modelo; o uso real é anexado ao evento depois.
    const event = await Event.create({ name: "assistant_turn", userId: req.user.id, props: {} });

    let result;
    try {
      result = await runTurn({
        userId: req.user.id,
        conversationId: payload.conversationId,
        text: payload.message,
        today,
      });
    } catch (error) {
      // Falha sem resposta ao usuário não gasta a cota dele.
      await Event.deleteOne({ _id: event._id });
      throw error;
    }

    await Event.updateOne(
      { _id: event._id },
      {
        $set: {
          props: {
            model: result.usage.model,
            promptTokens: result.usage.promptTokens,
            completionTokens: result.usage.completionTokens,
            costUsd: Math.round(result.usage.costUsd * 1e6) / 1e6,
            toolCalls: result.usage.toolCalls,
            latencyMs: result.usage.latencyMs,
            draft: Boolean(result.draft),
            asked: result.reply.needsInput,
          },
        },
      },
    );

    return res.json({
      conversationId: result.conversationId,
      reply: result.reply,
      draft: result.draft,
      remaining: env.assistantMessagesPerDay - used - 1,
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/drafts/:id/confirm", async (req, res, next) => {
  try {
    const id = validateOrThrow(idSchema, req.params.id, "Rascunho inválido");
    return res.json(await confirmDraft(req.user.id, id));
  } catch (error) {
    return next(error);
  }
});

router.delete("/drafts/:id", async (req, res, next) => {
  try {
    const id = validateOrThrow(idSchema, req.params.id, "Rascunho inválido");
    return res.json(await discardDraft(req.user.id, id));
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
