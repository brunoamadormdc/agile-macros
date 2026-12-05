const express = require("express");
const { z } = require("zod");
const rateLimit = require("express-rate-limit");
const Event = require("../models/Event");
const { optionalAuth } = require("../middlewares/auth");
const { ANON_ID_PATTERN } = require("../utils/analytics");
const { validateOrThrow } = require("../utils/validation");

const router = express.Router();

// Rota pública (landing e SPA antes do login): limite próprio e allowlist de
// eventos. Eventos de negócio (signup, item_added...) só nascem no servidor.
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

const shortText = (max) => z.string().max(max).optional();

const eventSchema = z.object({
  name: z.enum(["landing_view", "landing_cta_click", "page_view", "onboarding_step"]),
  anonId: z.string().regex(ANON_ID_PATTERN),
  props: z
    .object({
      path: shortText(200),
      referrer: shortText(200),
      cta: shortText(60),
      step: shortText(20),
      utm_source: shortText(100),
      utm_medium: shortText(100),
      utm_campaign: shortText(100),
    })
    .optional(),
});

router.post("/", limiter, optionalAuth, async (req, res, next) => {
  try {
    const payload = validateOrThrow(eventSchema, req.body, "Invalid event");
    await Event.create({
      name: payload.name,
      anonId: payload.anonId,
      userId: req.user?.id || null,
      props: payload.props || {},
    });
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
