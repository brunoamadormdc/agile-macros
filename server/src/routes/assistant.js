const express = require("express");
const { z } = require("zod");
const env = require("../config/env");
const Event = require("../models/Event");
const User = require("../models/User");
const { validateOrThrow } = require("../utils/validation");
const { ensureISODate } = require("../utils/dates");
const { runTurn } = require("../assistant/agent");
const { confirmDraft, discardDraft, summarizeDraft } = require("../assistant/drafts");
const AssistantJob = require("../models/AssistantJob");
const AssistantConversation = require("../models/AssistantConversation");
const AssistantDraft = require("../models/AssistantDraft");
const DiaryEntry = require("../models/DiaryEntry");
const { calcTotals } = require("../utils/totals");

const router = express.Router();

// O assistente é um recurso do plano Plus (custo de IA por mensagem).
router.use(async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select("plan").lean();
    if (user?.plan !== "plus") {
      return res.status(403).json({
        error: { message: "O assistente é um recurso do plano Plus.", code: "plus_required" },
      });
    }
    return next();
  } catch (error) {
    return next(error);
  }
});

const chatSchema = z.object({
  message: z.string().trim().min(1).max(1500),
  conversationId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  // Data local do usuário: o servidor pode estar em outro fuso.
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const idSchema = z.string().regex(/^[a-f\d]{24}$/i);

// Sem sinal de vida por tanto tempo, o processo que rodava a tarefa caiu (reinício).
const STALE_MS = env.assistantTimeoutMs * 5 + 30_000;

function publicJob(job) {
  return {
    id: String(job._id),
    status: job.status,
    step: job.step,
    result: job.status === "done" ? job.result : undefined,
    error: job.status === "error" ? job.error : undefined,
    seen: job.seen,
    createdAt: job.createdAt,
  };
}

// Executa a rodada fora da requisição: o app não fica preso esperando o modelo.
async function runJob(job, event, payload, today, remaining) {
  const setStep = (step) => {
    void AssistantJob.updateOne({ _id: job._id }, { $set: { step, heartbeatAt: new Date() } }).catch(() => {});
  };
  try {
    const result = await runTurn({
      userId: job.userId,
      conversationId: payload.conversationId,
      text: payload.message,
      today,
      onStep: setStep,
    });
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
    await AssistantJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: "done",
          conversationId: result.conversationId,
          result: { conversationId: result.conversationId, reply: result.reply, draft: result.draft, remaining },
        },
      },
    );
  } catch (error) {
    // Falha sem resposta ao usuário não gasta a cota dele.
    await Event.deleteOne({ _id: event._id }).catch(() => {});
    const message =
      error.name === "TimeoutError" || error.name === "AbortError"
        ? "O assistente demorou demais para responder. Tente de novo."
        : error.status
          ? error.message
          : "O assistente não conseguiu responder agora. Tente novamente.";
    if (!error.status) console.error("Assistant job failed:", error);
    await AssistantJob.updateOne({ _id: job._id }, { $set: { status: "error", error: message } }).catch(() => {});
  }
}

router.post("/chat", async (req, res, next) => {
  try {
    const payload = validateOrThrow(chatSchema, req.body, "Mensagem inválida");
    const today = payload.today || new Date().toISOString().slice(0, 10);
    ensureISODate(today);

    // Uma rodada por vez por usuário: a conversa é sequencial.
    const running = await AssistantJob.findOne({
      userId: req.user.id,
      status: "running",
      heartbeatAt: { $gt: new Date(Date.now() - STALE_MS) },
    });
    if (running) {
      const err = new Error("O assistente ainda está trabalhando na sua mensagem anterior.");
      err.status = 409;
      throw err;
    }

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
    if (!env.assistantApiKey) {
      const err = new Error("Assistente indisponível no momento.");
      err.status = 503;
      throw err;
    }
    // Conta a cota antes de chamar o modelo; o uso real é anexado ao evento depois.
    const event = await Event.create({ name: "assistant_turn", userId: req.user.id, props: {} });
    const job = await AssistantJob.create({ userId: req.user.id, conversationId: payload.conversationId });

    void runJob(job, event, payload, today, env.assistantMessagesPerDay - used - 1);
    return res.status(202).json({ job: publicJob(job) });
  } catch (error) {
    return next(error);
  }
});

// Última tarefa do usuário: o app a usa ao abrir para retomar andamento ou avisar do resultado.
router.get("/jobs/current", async (req, res, next) => {
  try {
    const job = await AssistantJob.findOne({
      userId: req.user.id,
      createdAt: { $gt: new Date(Date.now() - 60 * 60 * 1000) },
    }).sort({ createdAt: -1 });
    return res.json({ job: job ? await withStale(job) : null });
  } catch (error) {
    return next(error);
  }
});

async function withStale(job) {
  if (job.status === "running" && Date.now() - job.heartbeatAt.getTime() > STALE_MS) {
    job.status = "error";
    job.error = "O assistente foi interrompido. Envie a mensagem de novo.";
    await AssistantJob.updateOne({ _id: job._id }, { $set: { status: "error", error: job.error } });
  }
  return publicJob(job);
}

router.get("/jobs/:id", async (req, res, next) => {
  try {
    const id = validateOrThrow(idSchema, req.params.id, "Tarefa inválida");
    const job = await AssistantJob.findOne({ _id: id, userId: req.user.id });
    if (!job) {
      const err = new Error("Tarefa não encontrada.");
      err.status = 404;
      throw err;
    }
    return res.json({ job: await withStale(job) });
  } catch (error) {
    return next(error);
  }
});

router.post("/jobs/:id/seen", async (req, res, next) => {
  try {
    const id = validateOrThrow(idSchema, req.params.id, "Tarefa inválida");
    await AssistantJob.updateOne({ _id: id, userId: req.user.id }, { $set: { seen: true } });
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

// Histórico da tela para retomar uma conversa.
router.get("/conversations/:id", async (req, res, next) => {
  try {
    const id = validateOrThrow(idSchema, req.params.id, "Conversa inválida");
    const conversation = await AssistantConversation.findOne({ _id: id, userId: req.user.id }).lean();
    if (!conversation) {
      const err = new Error("Conversa não encontrada.");
      err.status = 404;
      throw err;
    }
    const drafts = await AssistantDraft.find({
      userId: req.user.id,
      _id: { $in: conversation.view.map((m) => m.draftId).filter(Boolean) },
    })
      .select("status")
      .lean();
    const status = Object.fromEntries(drafts.map((d) => [String(d._id), d.status]));
    return res.json({
      id: String(conversation._id),
      messages: conversation.view.map((m) => ({
        ...m,
        draftStatus: m.draftId ? status[m.draftId] || "expired" : undefined,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

// Rascunho com o estado atual (expirado/confirmado/pendente).
router.get("/drafts/:id", async (req, res, next) => {
  try {
    const id = validateOrThrow(idSchema, req.params.id, "Rascunho inválido");
    const draft = await AssistantDraft.findOne({ _id: id, userId: req.user.id });
    if (!draft) {
      const err = new Error("Rascunho não encontrado.");
      err.status = 404;
      throw err;
    }
    const entry = await DiaryEntry.findOne({ userId: req.user.id, date: draft.date }).lean();
    return res.json(summarizeDraft(draft, calcTotals(entry?.items || []), entry?.items || []));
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
