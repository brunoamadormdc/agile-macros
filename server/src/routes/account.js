// Autoatendimento da LGPD: exportar os dados e excluir a conta. Montado em /api/account com requireAuth.

const express = require("express");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const { z } = require("zod");
const User = require("../models/User");
const { validateOrThrow } = require("../utils/validation");
const { exportAccountData, deleteAccountData } = require("../utils/accountData");

const router = express.Router();

const base = { standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => `account:${req.user.id}` };
const tooMany = (message) => (req, res) => res.status(429).json({ error: { message, code: "rate_limited" } });

const exportLimiter = rateLimit({
  ...base,
  windowMs: 60 * 60 * 1000,
  limit: 5,
  handler: tooMany("Muitas exportações. Tente de novo mais tarde."),
});

// Só senhas erradas (401) contam; quem acerta ou erra outra coisa não é freado.
const deleteLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode !== 401,
  handler: tooMany("Muitas tentativas. Aguarde alguns minutos e tente de novo."),
});

const deleteSchema = z.object({
  password: z.string().min(1).max(200),
  confirm: z.literal("EXCLUIR"),
});

const PAID_STATUSES = ["active", "trialing", "past_due"];

router.get("/export", exportLimiter, async (req, res, next) => {
  try {
    const data = await exportAccountData(req.user.id);
    const day = new Date().toISOString().slice(0, 10);
    res.set("Content-Disposition", `attachment; filename="macroweek-dados-${day}.json"`);
    res.set("Cache-Control", "no-store");
    return res.json(data);
  } catch (error) {
    return next(error);
  }
});

router.delete("/", deleteLimiter, async (req, res, next) => {
  try {
    const payload = validateOrThrow(deleteSchema, req.body, 'Informe a senha e digite "EXCLUIR" para confirmar.');
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: { message: "Conta não encontrada." } });

    if (!(await bcrypt.compare(payload.password, user.passwordHash))) {
      return res.status(401).json({ error: { message: "Senha incorreta." } });
    }

    if (user.stripeSubscriptionId && PAID_STATUSES.includes(user.subscriptionStatus)) {
      return res.status(409).json({
        error: { message: "Cancele a assinatura Plus antes de excluir a conta.", code: "active_subscription" },
      });
    }

    const counts = await deleteAccountData(req.user.id);
    return res.json({ deleted: true, counts });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
