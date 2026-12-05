const express = require("express");
const { z } = require("zod");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const DiaryEntry = require("../models/DiaryEntry");
const FoodItem = require("../models/FoodItem");
const FoodPreset = require("../models/FoodPreset");
const UserSettings = require("../models/UserSettings");
const User = require("../models/User");
const Lead = require("../models/Lead");
// const foodCatalog = require("../data/foodCatalog"); // Removed per user request
const {
  ensureISODate,
  getWeekStart,
  listWeekDates,
  listDateRange,
  shiftISODate,
} = require("../utils/dates");
const WeightEntry = require("../models/WeightEntry");
const { weeklyWeightStats } = require("../utils/weight");
const { calcTotals } = require("../utils/totals");
const { calculateWeeklyCompensation } = require("../utils/weeklyCompensation");
const { validateOrThrow } = require("../utils/validation");
const env = require("../config/env");
const {
  requireAuth,
  requireAdmin,
  isAdminEmail,
  JWT_SECRET,
} = require("../middlewares/auth");
const { track } = require("../utils/analytics");
const { buildSearchPipeline, buildSearchFields } = require("../utils/foodSearch");
const { checkMacros } = require("../utils/macroChecks");
const {
  mapProduct,
  cleanName,
  cleanBrand,
  fetchProductByBarcode,
} = require("../utils/openFoodFacts");
const { assertLabelRequest, readFoodLabel } = require("../utils/foodLabel");
const Event = require("../models/Event");
const { getOnboardingSummary, getOnboardingState } = require("../utils/onboarding");
const { seedPresetsIfEmpty } = require("../utils/seed");
const { sendEmail } = require("../utils/mailer");
const crypto = require("crypto");
const paymentRoutes = require("./payment");
const eventsRoutes = require("./events");
const adminRoutes = require("./admin");

const router = express.Router();

// Mount Payment Routes
router.use("/payment", paymentRoutes);
router.use("/events", eventsRoutes);

const dateParamSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function round2(value) {
  return Math.round(value * 100) / 100;
}

function normalizeNumber(value) {
  const numberValue = Number(value);
  if (Number.isNaN(numberValue)) {
    return null;
  }
  return numberValue;
}

// Alimentos criados pelo usuário viram sugestão para os demais. O catálogo
// guarda macros por 100 g/ml, então só entram itens medidos em g ou ml.
function saveManualFoodInCatalog(item) {
  const name = item.label.trim();
  const unit = String(item.unit || "").toLowerCase();
  if ((unit !== "g" && unit !== "ml") || !(item.qty > 0)) return;

  const per100 = (value) => round2((value * 100) / item.qty);

  // This is intentionally non-blocking: adding food to the diary must not
  // depend on maintaining the shared autocomplete catalog.
  void (async () => {
    const existing = await FoodItem.findOne({ name }).collation({
      locale: "pt",
      strength: 1,
    });

    if (existing) return;

    await FoodItem.create({
      name,
      calories: per100(item.kcal),
      protein: per100(item.protein_g),
      carbs: per100(item.carbs_g),
      fat: per100(item.fat_g),
      portion: 100,
      unit,
      source: "manual",
    });
  })().catch((error) => {
    console.error("Unable to save manual food in catalog", error);
  });
}

const authSchema = z.object({
  email: z.string().email(),
  password: z
    .string()
    .min(8, "Senha deve ter no mínimo 8 caracteres")
    .regex(/[A-Z]/, "Deve conter pelo menos uma letra maiúscula")
    .regex(/[0-9]/, "Deve conter pelo menos um número")
    .regex(
      /[^A-Za-z0-9]/,
      "Deve conter pelo menos um símbolo especial (@, #, etc)",
    ),
});

function signToken(user) {
  return jwt.sign({ sub: user._id.toString(), email: user.email }, JWT_SECRET, {
    expiresIn: "7d",
  });
}

const PLAN_CREDITS = {
  free: 0,
  basic: 60,
  pro: 200,
  plus: 9999, // Unlimited logic applies
};

async function checkAndRenewCredits(user) {
  if (env.freeLaunchMode) {
    if (user.plan !== "free" || user.credits !== 0) {
      user.plan = "free";
      user.credits = 0;
      await user.save();
    }

    return user;
  }

  if (user.plan === "free") return user;

  const now = new Date();
  const lastRenewal = user.lastRenewalDate
    ? new Date(user.lastRenewalDate)
    : new Date(0);

  // Calculate one month difference
  const oneMonthAfter = new Date(lastRenewal);
  oneMonthAfter.setMonth(oneMonthAfter.getMonth() + 1);

  if (now >= oneMonthAfter) {
    // Renewal time
    const monthlyCredits = PLAN_CREDITS[user.plan] || 0;

    // Logic: Reset to monthly cap or add? MVP usually resets or adds.
    // "Renovam" -> Renew. Typically means you get your monthly allowance again.
    // Let's implement: Add monthly allowance (Rollover) or Reset. Use Reset for simplicity/standard SaaS?
    // "Os créditos se renovem" can mean "Get fresh credits".
    // I will implement: Reset to Plan Credits if current is lower, OR just Add.
    // Safest for user: Add. Safest for business: Reset.
    // Let's go with Reset to Plan Amount (use it or lose it), ensuring at least plan amount.
    // user.credits = Math.max(user.credits, monthlyCredits); <--- Friendly reset
    // OR simply: user.credits = monthlyCredits; <--- Strict reset.
    // I'll do Strict Reset based on User Request "Renovem" -> "New set".

    user.credits = monthlyCredits;
    user.lastRenewalDate = now;
    await user.save();
  }

  return user;
}

router.post("/auth/register", async (req, res, next) => {
  try {
    const payload = validateOrThrow(authSchema, req.body, "Invalid payload");
    const email = payload.email.toLowerCase();
    const existing = await User.findOne({ email });
    if (existing) {
      return res
        .status(409)
        .json({ error: { message: "Email already in use" } });
    }

    const passwordHash = await bcrypt.hash(payload.password, 10);
    const user = await User.create({
      email,
      passwordHash,
      plan: "free",
      credits: 0,
    });
    await seedPresetsIfEmpty(user._id.toString());
    track(req, "signup", { userId: user._id });

    const token = signToken(user);
    return res.status(201).json({
      token,
      user: {
        id: user._id,
        email: user.email,
        plan: user.plan,
        credits: user.credits,
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/auth/login", async (req, res, next) => {
  try {
    const payload = validateOrThrow(authSchema, req.body, "Invalid payload");
    const email = payload.email.toLowerCase();
    const user = await User.findOne({ email });
    if (!user) {
      return res
        .status(401)
        .json({ error: { message: "Invalid credentials" } });
    }

    const match = await bcrypt.compare(payload.password, user.passwordHash);
    if (!match) {
      return res
        .status(401)
        .json({ error: { message: "Invalid credentials" } });
    }

    await checkAndRenewCredits(user);
    track(req, "login", { userId: user._id });

    const token = signToken(user);
    return res.json({
      token,
      user: {
        id: user._id,
        email: user.email,
        plan: user.plan,
        credits: user.credits,
        isAdmin: isAdminEmail(user.email),
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/auth/forgot-password", async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) throw new Error("Email required");

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      // Don't reveal user existence
      return res.json({ message: "If email exists, an email was sent." });
    }

    const token = crypto.randomBytes(32).toString("hex");
    user.resetPasswordToken = token;
    user.resetPasswordExpires = Date.now() + 3600000; // 1 hour
    await user.save();

    const resetLink = `${env.clientUrl}/reset-password?token=${token}`;

    await sendEmail(
      user.email,
      "Recuperação de Senha - App Counter",
      `<p>Você solicitou a recuperação de senha.</p>
         <p>Clique no link para redefinir: <a href="${resetLink}">${resetLink}</a></p>
         <p>O link expira em 1 hora.</p>`,
    );

    return res.json({ message: "If email exists, an email was sent." });
  } catch (error) {
    return next(error);
  }
});

router.post("/auth/reset-password", async (req, res, next) => {
  try {
    const { token, password } = req.body;
    if (!token || !password) throw new Error("Missing fields");

    const user = await User.findOne({
      resetPasswordToken: token,
      resetPasswordExpires: { $gt: Date.now() },
    });

    if (!user) {
      return res
        .status(400)
        .json({ error: { message: "Token invalid or expired" } });
    }

    if (password.length < 8) {
      return res.status(400).json({
        error: { message: "Password needs to be at least 8 characters" },
      });
    }

    user.passwordHash = await bcrypt.hash(password, 10);
    user.resetPasswordToken = null;
    user.resetPasswordExpires = null;
    await user.save();

    return res.json({ message: "Password updated successfully" });
  } catch (error) {
    return next(error);
  }
});

// Helper to calculate streak
async function calculateUserStreak(userId) {
  // Ensure userId is string for the query if schema uses String
  const uid = String(userId);

  const entries = await DiaryEntry.find({
    userId: uid,
    "items.0": { $exists: true }, // Must have at least one item
  })
    .sort({ date: -1 }) // Newest first
    .select("date")
    .limit(365);

  if (!entries.length) return 0;

  // Unique dates strings
  const dates = [...new Set(entries.map((e) => e.date))];

  if (!dates.length) return 0;

  const lastActiveString = dates[0];
  const lastActiveDate = new Date(lastActiveString); // Parsed as UTC midnight if YYYY-MM-DD

  // Current time
  const now = new Date();

  // Calculate difference in days (approximate)
  // We use UTC dates to compare "calendar days"
  // Create a UTC date object for "now" stripped of time
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const lastActiveUtc = new Date(
    Date.UTC(
      lastActiveDate.getUTCFullYear(),
      lastActiveDate.getUTCMonth(),
      lastActiveDate.getUTCDate(),
    ),
  );

  const diffTime = todayUtc - lastActiveUtc;
  const diffDays = diffTime / (1000 * 60 * 60 * 24);

  // If the last entry is older than "yesterday" (diffDays > 1), streak is broken.
  // We accept diffDays === 0 (Today) or diffDays === 1 (Yesterday).
  // Due to potential timezone offsets on the 'date' string saving:
  // We allow a slightly larger buffer or just stick to logic.
  // Actually, let's keep it simple: strict day difference.
  if (diffDays > 1) {
    return 0;
  }

  let streak = 1;
  let currentDate = lastActiveUtc;

  for (let i = 1; i < dates.length; i++) {
    const prevDateString = dates[i];
    const prevDateParsed = new Date(prevDateString);
    const prevDateUtc = new Date(
      Date.UTC(
        prevDateParsed.getUTCFullYear(),
        prevDateParsed.getUTCMonth(),
        prevDateParsed.getUTCDate(),
      ),
    );

    const dTime = currentDate - prevDateUtc;
    const dDays = dTime / (1000 * 60 * 60 * 24);

    if (dDays === 1) {
      streak++;
      currentDate = prevDateUtc;
    } else {
      break;
    }
  }

  return streak;
}

router.get("/auth/me", requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: { message: "User not found" } });
    }

    await checkAndRenewCredits(user);

    // Calculate Streak
    const streak = await calculateUserStreak(user._id);

    return res.json({
      user: {
        id: user._id,
        email: user.email,
        plan: user.plan,
        credits: user.credits,
        streak, // Return streak
        isAdmin: isAdminEmail(user.email),
        onboarding: await getOnboardingSummary(user),
      },
    });
  } catch (error) {
    return next(error);
  }
});

// Primeiros passos: progresso do checklist e ações do fluxo guiado.
router.get("/onboarding", requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: { message: "User not found" } });
    }
    return res.json(await getOnboardingState(user));
  } catch (error) {
    return next(error);
  }
});

const onboardingActionSchema = z.object({
  action: z.enum(["complete", "skip", "dismiss_checklist"]),
  step: z.string().max(20).optional(),
});

router.post("/onboarding", requireAuth, async (req, res, next) => {
  try {
    const { action, step } = validateOrThrow(
      onboardingActionSchema,
      req.body,
      "Invalid payload",
    );
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: { message: "User not found" } });
    }

    const field = {
      complete: "completedAt",
      skip: "skippedAt",
      dismiss_checklist: "checklistDismissedAt",
    }[action];
    // Só a primeira ocorrência conta (a data e o evento não se repetem).
    if (!user.onboarding?.[field]) {
      user.set(`onboarding.${field}`, new Date());
      await user.save();
      if (action !== "dismiss_checklist") {
        track(req, action === "complete" ? "onboarding_completed" : "onboarding_skipped", {
          userId: user._id,
          props: { step: step || null },
        });
      }
    }
    return res.json(await getOnboardingState(user));
  } catch (error) {
    return next(error);
  }
});

router.post("/leads", requireAuth, async (req, res, next) => {
  try {
    const { name, email, phone, observation, planOfInterest } = req.body;

    // Basic validation
    if (!name || !email || !phone || !planOfInterest) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const lead = await Lead.create({
      userId: req.user.id,
      name,
      email,
      phone,
      observation,
      planOfInterest,
    });

    return res.json({ success: true, lead });
  } catch (error) {
    return next(error);
  }
});

router.get("/food-items/search", requireAuth, async (req, res, next) => {
  try {
    const pipeline = buildSearchPipeline(String(req.query.q || ""));
    if (!pipeline) {
      return res.json({ items: [] });
    }

    const items = await FoodItem.aggregate(pipeline);
    return res.json({ items });
  } catch (error) {
    return next(error);
  }
});

router.use(requireAuth);

router.use("/admin", requireAdmin, adminRoutes);

// Route /foods/search deprecated and removed.
router.get("/foods/search", (req, res) => {
  return res.json([]);
});

// Peso corporal: um registro por dia; a meta de peso é opcional.
const weightSchema = z.object({ weightKg: z.number().min(30).max(300) });

router.get("/weight", requireAuth, async (req, res, next) => {
  try {
    const days = Math.min(Math.max(Number(req.query.days) || 90, 1), 730);
    const since = shiftISODate(new Date().toISOString().slice(0, 10), -days);
    const [entries, user, settings] = await Promise.all([
      WeightEntry.find({ userId: req.user.id, date: { $gte: since } })
        .sort({ date: 1 })
        .select("date weightKg -_id")
        .lean(),
      User.findById(req.user.id).select("goalWeightKg"),
      UserSettings.findOne({ userId: req.user.id }).select("profile.weight"),
    ]);
    return res.json({
      entries,
      goalWeightKg: user?.goalWeightKg ?? null,
      // Peso informado no cálculo da meta: ponto de partida quando ainda não há registros.
      profileWeightKg: settings?.profile?.weight ?? null,
    });
  } catch (error) {
    return next(error);
  }
});

router.put("/weight/:date", requireAuth, async (req, res, next) => {
  try {
    const date = validateOrThrow(dateParamSchema, req.params.date, "Invalid date");
    ensureISODate(date);
    // Datas futuras não fazem sentido; um dia de folga cobre fusos à frente do servidor.
    if (date > shiftISODate(new Date().toISOString().slice(0, 10), 1)) {
      const err = new Error("Não dá para registrar o peso de um dia futuro.");
      err.status = 400;
      throw err;
    }
    const { weightKg } = validateOrThrow(weightSchema, req.body, "Peso inválido (entre 30 e 300 kg)");

    const entry = await WeightEntry.findOneAndUpdate(
      { userId: req.user.id, date },
      { $set: { weightKg: Math.round(weightKg * 10) / 10 } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    // Só o evento: o valor do peso nunca vai para o analytics.
    track(req, "weight_logged", { userId: req.user.id });
    return res.json({ date: entry.date, weightKg: entry.weightKg });
  } catch (error) {
    return next(error);
  }
});

router.delete("/weight/:date", requireAuth, async (req, res, next) => {
  try {
    const date = validateOrThrow(dateParamSchema, req.params.date, "Invalid date");
    ensureISODate(date);
    await WeightEntry.deleteOne({ userId: req.user.id, date });
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

router.put("/weight-goal", requireAuth, async (req, res, next) => {
  try {
    const { goalWeightKg } = validateOrThrow(
      z.object({ goalWeightKg: z.number().min(30).max(300).nullable() }),
      req.body,
      "Meta de peso inválida (entre 30 e 300 kg)",
    );
    await User.updateOne(
      { _id: req.user.id },
      { $set: { goalWeightKg: goalWeightKg === null ? null : Math.round(goalWeightKg * 10) / 10 } },
    );
    return res.json({ goalWeightKg });
  } catch (error) {
    return next(error);
  }
});

const FOOD_PUBLIC_FIELDS =
  "name brand barcode unit calories protein carbs fat portion source measures";

const foodWriteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

// Produto por código de barras: primeiro o catálogo; se não houver, o Open Food
// Facts mundial. O que for achado (e passar nas checagens de macros) entra no
// catálogo, então a próxima consulta já é local.
router.get("/foods/barcode/:code", foodWriteLimiter, async (req, res, next) => {
  try {
    const barcode = validateOrThrow(
      z.string().regex(/^\d{8,14}$/),
      req.params.code,
      "Código de barras inválido",
    );

    let food = await FoodItem.findOne({ barcode })
      .select(FOOD_PUBLIC_FIELDS)
      .lean();
    let origin = "catalog";
    let reason = null;

    if (!food) {
      const product = await fetchProductByBarcode(barcode).catch((error) => {
        console.error("Barcode lookup failed", error.message);
        const err = new Error("Não foi possível consultar o produto agora.");
        err.status = 502;
        throw err;
      });
      const mapped = product ? mapProduct({ ...product, code: barcode }) : null;
      if (mapped && mapped.doc) {
        food = await FoodItem.findOneAndUpdate(
          { barcode },
          { $set: mapped.doc },
          { upsert: true, new: true, lean: true, projection: FOOD_PUBLIC_FIELDS },
        );
        origin = "off";
      } else {
        reason = product ? "sem_dados_nutricionais" : "nao_encontrado";
      }
    }

    track(req, "barcode_scan", {
      userId: req.user.id,
      props: { found: Boolean(food), origin, reason },
    });

    if (!food) {
      const err = new Error(
        reason === "sem_dados_nutricionais"
          ? "Encontramos o produto, mas sem informações nutricionais confiáveis."
          : "Produto não encontrado.",
      );
      err.status = 404;
      throw err;
    }
    return res.json({ item: food });
  } catch (error) {
    return next(error);
  }
});

// Leitura da tabela nutricional por foto (IA de visão). Só devolve uma
// proposta; o alimento é criado depois, por POST /food-items, após o usuário
// conferir. Cada tentativa conta na cota diária do usuário.
router.post("/foods/label", foodWriteLimiter, async (req, res, next) => {
  try {
    const { image } = validateOrThrow(
      z.object({ image: z.string() }),
      req.body,
      "Invalid payload",
    );
    assertLabelRequest(image);

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const used = await Event.countDocuments({
      name: "label_scan",
      userId: req.user.id,
      createdAt: { $gte: since },
    });
    if (used >= env.labelScansPerDay) {
      const err = new Error(
        `Limite de ${env.labelScansPerDay} leituras de rótulo por dia atingido. Crie o alimento manualmente.`,
      );
      err.status = 429;
      throw err;
    }
    await Event.create({ name: "label_scan", userId: req.user.id });

    const label = await readFoodLabel(image);
    return res.json({ label, remaining: env.labelScansPerDay - used - 1 });
  } catch (error) {
    return next(error);
  }
});

const foodItemSchema = z.object({
  name: z.string().trim().min(2).max(150),
  brand: z.string().trim().max(80).optional(),
  barcode: z.string().regex(/^\d{8,14}$/).optional(),
  unit: z.enum(["g", "ml"]),
  calories: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
});

// Alimento confirmado pelo usuário (leitura de rótulo). Macros por 100 g/ml.
// Com código de barras já existente, devolve o que está no catálogo.
router.post("/food-items", foodWriteLimiter, async (req, res, next) => {
  try {
    const payload = validateOrThrow(foodItemSchema, req.body, "Invalid payload");
    const problem = checkMacros(payload);
    if (problem) {
      const err = new Error(
        "Os valores informados não fazem sentido para 100 g/ml. Confira calorias e macros.",
      );
      err.status = 400;
      throw err;
    }

    const doc = {
      name: cleanName(payload.name),
      brand: cleanBrand(payload.brand),
      barcode: payload.barcode,
      unit: payload.unit,
      calories: round2(payload.calories),
      protein: round2(payload.protein),
      carbs: round2(payload.carbs),
      fat: round2(payload.fat),
      portion: 100,
      source: "label",
    };
    Object.assign(doc, buildSearchFields(doc));

    let food;
    if (doc.barcode) {
      food = await FoodItem.findOneAndUpdate(
        { barcode: doc.barcode },
        { $setOnInsert: doc },
        { upsert: true, new: true, lean: true, projection: FOOD_PUBLIC_FIELDS },
      );
    } else {
      food = (await FoodItem.create(doc)).toObject();
    }
    return res.status(201).json({ item: food });
  } catch (error) {
    return next(error);
  }
});

// Alimentos que o usuário já registrou nos últimos 60 dias, agrupados pelo
// nome. Cada item traz a última quantidade usada e seus macros, o que permite
// repetir o alimento com um toque.
router.get("/foods/recent", async (req, res, next) => {
  try {
    const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const foods = await DiaryEntry.aggregate([
      { $match: { userId: req.user.id, date: { $gte: since } } },
      { $unwind: "$items" },
      { $sort: { date: -1 } },
      {
        $group: {
          _id: { $toLower: "$items.label" },
          label: { $first: "$items.label" },
          qty: { $first: "$items.qty" },
          unit: { $first: "$items.unit" },
          kcal: { $first: "$items.kcal" },
          protein_g: { $first: "$items.protein_g" },
          carbs_g: { $first: "$items.carbs_g" },
          fat_g: { $first: "$items.fat_g" },
          count: { $sum: 1 },
          lastDate: { $first: "$date" },
        },
      },
      { $project: { _id: 0 } },
      { $sort: { lastDate: -1, count: -1 } },
      { $limit: 200 },
    ]);

    const recent = foods.slice(0, 10);
    const frequent = foods
      .filter((food) => food.count >= 2)
      .sort(
        (a, b) =>
          b.count - a.count || (a.lastDate < b.lastDate ? 1 : -1),
      )
      .slice(0, 10);

    return res.json({ recent, frequent });
  } catch (error) {
    return next(error);
  }
});

router.get("/diary/:date", async (req, res, next) => {
  try {
    const date = validateOrThrow(
      dateParamSchema,
      req.params.date,
      "Invalid date",
    );
    ensureISODate(date);

    const entry = await DiaryEntry.findOne({ userId: req.user.id, date });
    if (!entry) {
      return res.json({
        userId: req.user.id,
        date,
        items: [],
        totals: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
      });
    }

    return res.json(entry);
  } catch (error) {
    return next(error);
  }
});

const addItemSchema = z.object({
  type: z.enum(["catalog", "preset", "manual"]),
  catalogKey: z.string().optional(),
  presetId: z.string().optional(),
  label: z.string().optional(),
  qty: z.number().positive().optional(),
  qty: z.number().positive().optional(),
  unit: z.string().optional(),
  meal: z.string().optional(), // breakfast, lunch, snack, dinner, supper, other
  macros: z
    .object({
      kcal: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
    })
    .optional(),
});

const editItemSchema = z.object({
  label: z.string().min(1),
  qty: z.number().positive(),
  unit: z.string().min(1),
  meal: z.string().optional(),
  macros: z.object({
    kcal: z.number().nonnegative(),
    protein_g: z.number().nonnegative(),
    carbs_g: z.number().nonnegative(),
    fat_g: z.number().nonnegative(),
  }),
});

const copyRangeSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  overwrite: z.boolean().optional(),
  selectedIndices: z.array(z.number()).optional(),
});

function cloneItem(item) {
  return {
    label: item.label,
    qty: item.qty,
    unit: item.unit,
    meal: item.meal || "other",
    kcal: item.kcal,
    protein_g: item.protein_g,
    carbs_g: item.carbs_g,
    fat_g: item.fat_g,
    source: item.source,
  };
}

router.post("/diary/:date/items", async (req, res, next) => {
  try {
    const date = validateOrThrow(
      dateParamSchema,
      req.params.date,
      "Invalid date",
    );
    ensureISODate(date);

    const payload = validateOrThrow(addItemSchema, req.body, "Invalid payload");

    let newItem;

    if (payload.type === "catalog") {
      throw new Error("Catalog feature is disabled");
    }

    if (payload.type === "preset") {
      if (!payload.presetId) {
        const err = new Error("presetId is required");
        err.status = 400;
        throw err;
      }
      const preset = await FoodPreset.findOne({
        _id: payload.presetId,
        userId: req.user.id,
      });
      if (!preset) {
        const err = new Error("Preset not found");
        err.status = 404;
        throw err;
      }
      newItem = {
        label: preset.serving.label,
        qty: preset.serving.qty,
        unit: preset.serving.unit,
        kcal: preset.macros.kcal,
        protein_g: preset.macros.protein_g,
        carbs_g: preset.macros.carbs_g,
        fat_g: preset.macros.fat_g,
        meal: payload.meal || "other",
        source: "preset",
      };
    }

    if (payload.type === "manual") {
      if (
        !payload.label ||
        !payload.unit ||
        !payload.macros ||
        payload.qty == null
      ) {
        const err = new Error(
          "label, unit, qty and macros are required for manual",
        );
        err.status = 400;
        throw err;
      }
      newItem = {
        label: payload.label,
        qty: payload.qty,
        unit: payload.unit,
        kcal: payload.macros.kcal,
        protein_g: payload.macros.protein_g,
        carbs_g: payload.macros.carbs_g,
        fat_g: payload.macros.fat_g,
        meal: payload.meal || "other",
        source: "manual",
      };
    }

    if (!newItem) {
      const err = new Error("Invalid item");
      err.status = 400;
      throw err;
    }

    const entry = await DiaryEntry.findOneAndUpdate(
      { userId: req.user.id, date },
      { $setOnInsert: { userId: req.user.id, date } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );

    entry.items.push(newItem);
    entry.totals = calcTotals(entry.items);
    await entry.save();

    if (newItem.source === "manual") {
      saveManualFoodInCatalog(newItem);
    }

    // Primeiro item da conta: marco de ativação para o funil do /admin.
    if (entry.items.length === 1) {
      void DiaryEntry.countDocuments({ userId: req.user.id, "items.0": { $exists: true } })
        .then((days) => {
          if (days === 1) track(req, "first_item_added", { userId: req.user.id });
        })
        .catch(() => {});
    }

    track(req, "item_added", {
      userId: req.user.id,
      props: { source: newItem.source, meal: newItem.meal },
    });

    return res.json(entry);
  } catch (error) {
    return next(error);
  }
});

router.delete("/diary/:date/items/:itemIndex", async (req, res, next) => {
  try {
    const date = validateOrThrow(
      dateParamSchema,
      req.params.date,
      "Invalid date",
    );
    ensureISODate(date);

    const itemIndex = normalizeNumber(req.params.itemIndex);
    if (itemIndex === null || itemIndex < 0) {
      const err = new Error("Invalid item index");
      err.status = 400;
      throw err;
    }

    const entry = await DiaryEntry.findOne({ userId: req.user.id, date });
    if (!entry) {
      return res.status(404).json({ error: { message: "Entry not found" } });
    }

    if (!entry.items[itemIndex]) {
      return res.status(404).json({ error: { message: "Item not found" } });
    }

    entry.items.splice(itemIndex, 1);
    entry.totals = calcTotals(entry.items);
    await entry.save();

    return res.json(entry);
  } catch (error) {
    return next(error);
  }
});

router.put("/diary/:date/items/:itemIndex", async (req, res, next) => {
  try {
    const date = validateOrThrow(
      dateParamSchema,
      req.params.date,
      "Invalid date",
    );
    ensureISODate(date);

    const itemIndex = normalizeNumber(req.params.itemIndex);
    if (itemIndex === null || itemIndex < 0) {
      const err = new Error("Invalid item index");
      err.status = 400;
      throw err;
    }

    const payload = validateOrThrow(
      editItemSchema,
      req.body,
      "Invalid payload",
    );

    const entry = await DiaryEntry.findOne({ userId: req.user.id, date });
    if (!entry) {
      return res.status(404).json({ error: { message: "Entry not found" } });
    }

    if (!entry.items[itemIndex]) {
      return res.status(404).json({ error: { message: "Item not found" } });
    }

    entry.items[itemIndex] = {
      ...entry.items[itemIndex].toObject(),
      label: payload.label,
      qty: payload.qty,
      unit: payload.unit,
      meal: payload.meal || entry.items[itemIndex].meal || "other",
      kcal: payload.macros.kcal,
      protein_g: payload.macros.protein_g,
      carbs_g: payload.macros.carbs_g,
      fat_g: payload.macros.fat_g,
    };

    entry.totals = calcTotals(entry.items);
    await entry.save();

    return res.json(entry);
  } catch (error) {
    return next(error);
  }
});

router.post("/diary/:date/copy-range", async (req, res, next) => {
  try {
    const sourceDate = validateOrThrow(
      dateParamSchema,
      req.params.date,
      "Invalid date",
    );
    ensureISODate(sourceDate);

    const payload = validateOrThrow(
      copyRangeSchema,
      req.body,
      "Invalid payload",
    );
    ensureISODate(payload.startDate);
    ensureISODate(payload.endDate);
    const overwrite = payload.overwrite !== false;

    const sourceEntry = await DiaryEntry.findOne({
      userId: req.user.id,
      date: sourceDate,
    });
    if (!sourceEntry || sourceEntry.items.length === 0) {
      const err = new Error("Source day has no items to copy");
      err.status = 400;
      throw err;
    }

    const dates = listDateRange(payload.startDate, payload.endDate).filter(
      (date) => date !== sourceDate,
    );

    let sourceItems = sourceEntry.items;

    if (payload.selectedIndices && payload.selectedIndices.length > 0) {
      sourceItems = sourceItems.filter((_, index) =>
        payload.selectedIndices.includes(index),
      );
    }

    const itemsToCopy = sourceItems.map((item) => cloneItem(item));
    const results = [];

    for (const date of dates) {
      const entry = await DiaryEntry.findOneAndUpdate(
        { userId: req.user.id, date },
        { $setOnInsert: { userId: req.user.id, date } },
        { new: true, upsert: true, setDefaultsOnInsert: true },
      );

      if (overwrite) {
        entry.items = itemsToCopy.map((item) => ({ ...item }));
      } else {
        entry.items.push(...itemsToCopy.map((item) => ({ ...item })));
      }

      entry.totals = calcTotals(entry.items);
      await entry.save();
      results.push({ date, items: entry.items.length });
    }

    return res.json({ copied: results.length, dates: results });
  } catch (error) {
    return next(error);
  }
});

const presetSchema = z.object({
  name: z.string().min(1),
  macros: z.object({
    kcal: z.number().nonnegative(),
    protein_g: z.number().nonnegative(),
    carbs_g: z.number().nonnegative(),
    fat_g: z.number().nonnegative(),
  }),
  serving: z.object({
    label: z.string().min(1),
    qty: z.number().positive(),
    unit: z.string().min(1),
  }),
});

router.get("/presets", requireAuth, async (req, res, next) => {
  try {
    const presets = await FoodPreset.find({ userId: req.user.id }).sort({
      createdAt: -1,
    });
    return res.json(presets);
  } catch (error) {
    return next(error);
  }
});

const settingsSchema = z.object({
  strategy: z.enum(["fixed_kcal", "daily_macros"]).optional(),
  kcal: z.number().nonnegative().optional(),
  macros: z
    .object({
      protein_g: z.number().nonnegative(),
      carbs_g: z.number().nonnegative(),
      fat_g: z.number().nonnegative(),
    })
    .optional(),
  profile: z
    .object({
      goal: z.enum(["lose", "maintain", "gain"]),
      pace: z.enum(["gentle", "moderate", "fast"]).optional(),
      gender: z.enum(["female", "male"]),
      age: z.number().min(14).max(100),
      weight: z.number().min(30).max(300),
      height: z.number().min(120).max(230),
      bodyFatPct: z.number().min(3).max(60).optional(),
      activity: z.number().min(1.2).max(1.9),
    })
    .optional(),
});

router.get("/targets/weekly", requireAuth, async (req, res, next) => {
  try {
    const settings = await UserSettings.findOne({ userId: req.user.id });
    return res.json({
      strategy: settings?.targetStrategy || "fixed_kcal",
      kcal: settings?.weeklyTargetKcal ?? env.weeklyTargetKcal,
      macros: {
        protein_g: settings?.weeklyTargetProtein_g || 0,
        carbs_g: settings?.weeklyTargetCarbs_g || 0,
        fat_g: settings?.weeklyTargetFat_g || 0,
      },
      profile: settings?.profile?.goal ? settings.toObject().profile : null,
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/targets/weekly", requireAuth, async (req, res, next) => {
  try {
    const payload = validateOrThrow(
      settingsSchema,
      req.body,
      "Invalid payload",
    );
    const strategy = payload.strategy || "fixed_kcal";

    let weeklyTargetKcal = 0;
    let weeklyTargetProtein_g = 0;
    let weeklyTargetCarbs_g = 0;
    let weeklyTargetFat_g = 0;

    if (strategy === "fixed_kcal") {
      weeklyTargetKcal = round2(payload.kcal || 0);
    } else {
      // Calculate from daily macros
      const p = payload.macros?.protein_g || 0;
      const c = payload.macros?.carbs_g || 0;
      const f = payload.macros?.fat_g || 0;

      const dailyKcal = p * 4 + c * 4 + f * 9;
      weeklyTargetKcal = round2(dailyKcal * 7);

      // Store WEEKLY macros for consistency
      weeklyTargetProtein_g = round2(p * 7);
      weeklyTargetCarbs_g = round2(c * 7);
      weeklyTargetFat_g = round2(f * 7);
    }

    const update = {
      userId: req.user.id,
      targetStrategy: strategy,
      weeklyTargetKcal,
      weeklyTargetProtein_g,
      weeklyTargetCarbs_g,
      weeklyTargetFat_g,
    };
    // Sem perfil (meta ajustada à mão) o perfil anterior é mantido.
    if (payload.profile) update.profile = payload.profile;

    const settings = await UserSettings.findOneAndUpdate(
      { userId: req.user.id },
      update,
      { new: true, upsert: true },
    );
    track(req, "target_set", {
      userId: req.user.id,
      props: {
        strategy,
        ...(payload.profile && {
          goal: payload.profile.goal,
          pace: payload.profile.pace || null,
          withBodyFat: payload.profile.bodyFatPct != null,
        }),
      },
    });

    return res.json({
      strategy: settings.targetStrategy,
      kcal: settings.weeklyTargetKcal,
      macros: {
        protein_g: settings.weeklyTargetProtein_g,
        carbs_g: settings.weeklyTargetCarbs_g,
        fat_g: settings.weeklyTargetFat_g,
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/presets", requireAuth, async (req, res, next) => {
  try {
    const payload = validateOrThrow(presetSchema, req.body, "Invalid payload");
    const normalized = {
      name: payload.name,
      userId: req.user.id,
      serving: {
        label: payload.serving.label,
        qty: round2(payload.serving.qty),
        unit: payload.serving.unit,
      },
      macros: {
        kcal: round2(payload.macros.kcal),
        protein_g: round2(payload.macros.protein_g),
        carbs_g: round2(payload.macros.carbs_g),
        fat_g: round2(payload.macros.fat_g),
      },
    };

    const preset = await FoodPreset.create(normalized);
    return res.status(201).json(preset);
  } catch (error) {
    return next(error);
  }
});

router.delete("/presets/:id", requireAuth, async (req, res, next) => {
  try {
    const preset = await FoodPreset.findOneAndDelete({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!preset) {
      return res.status(404).json({ error: { message: "Preset not found" } });
    }
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

router.get("/week/summary", requireAuth, async (req, res, next) => {
  try {
    const date = validateOrThrow(
      dateParamSchema,
      req.query.date,
      "Invalid date",
    );
    ensureISODate(date);

    const settings = await UserSettings.findOne({ userId: req.user.id });
    const weeklyTargetKcal = settings?.weeklyTargetKcal ?? env.weeklyTargetKcal;
    const targetStrategy = settings?.targetStrategy || "fixed_kcal";

    const weekStart = getWeekStart(date);
    const weekDates = listWeekDates(weekStart);
    const weekEnd = weekDates[weekDates.length - 1];
    const entries = await DiaryEntry.find({
      userId: req.user.id,
      date: { $gte: weekStart, $lte: weekEnd },
    });

    const entriesByDate = entries.reduce((acc, entry) => {
      acc[entry.date] = entry;
      return acc;
    }, {});

    const days = weekDates.map((weekDate) => {
      const entry = entriesByDate[weekDate];
      const totals = calcTotals(entry?.items || []);
      return { date: weekDate, logged: Boolean(entry?.items?.length), ...totals };
    });

    const weekTotal = days.reduce(
      (acc, day) => {
        acc.kcal += Number(day.kcal || 0);
        acc.protein_g += Number(day.protein_g || 0);
        acc.carbs_g += Number(day.carbs_g || 0);
        acc.fat_g += Number(day.fat_g || 0);
        return acc;
      },
      { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
    );

    const targetWeek = {
      kcal: weeklyTargetKcal,
      protein_g:
        targetStrategy === "daily_macros"
          ? settings?.weeklyTargetProtein_g || 0
          : null,
      carbs_g:
        targetStrategy === "daily_macros"
          ? settings?.weeklyTargetCarbs_g || 0
          : null,
      fat_g:
        targetStrategy === "daily_macros"
          ? settings?.weeklyTargetFat_g || 0
          : null,
      strategy: targetStrategy, // Passing strategy to frontend might be useful
    };

    const balance = { kcal: round2(targetWeek.kcal - weekTotal.kcal) };
    const status = weekTotal.kcal > targetWeek.kcal ? "over" : "within";

    const previousWeekStart = shiftISODate(weekStart, -7);
    const previousWeekDates = listWeekDates(previousWeekStart);
    const weightEntries = await WeightEntry.find({
      userId: req.user.id,
      date: { $gte: previousWeekStart, $lte: weekEnd },
    })
      .select("date weightKg -_id")
      .lean();
    const weight = weeklyWeightStats(weightEntries, weekDates, previousWeekDates);

    const dayIndex = weekDates.indexOf(date);
    const daysSoFar = dayIndex >= 0 ? dayIndex + 1 : 7;

    let kcalSoFar = 0;
    let loggedDaysSoFar = 0;
    for (let i = 0; i < daysSoFar; i++) {
      kcalSoFar += Number(days[i].kcal || 0);
      if (days[i].logged) loggedDaysSoFar += 1;
    }

    const compensation = calculateWeeklyCompensation({
      date,
      days,
      dayIndex,
      targetWeek,
    });
    const dailyTargetKcal = compensation.rawDailyTargetKcal;
    const dailyTargetMacros = {
      protein_g: compensation.macros.protein_g?.rawDailyTarget || 0,
      carbs_g: compensation.macros.carbs_g?.rawDailyTarget || 0,
      fat_g: compensation.macros.fat_g?.rawDailyTarget || 0,
    };

    // Dias sem registro não entram na média: contá-los como 0 kcal subestimaria
    // a semana e infla a projeção de "saldo".
    const avgPerLoggedDay = loggedDaysSoFar ? round2(kcalSoFar / loggedDaysSoFar) : 0;
    const projectedWeekKcal = loggedDaysSoFar ? round2(avgPerLoggedDay * 7) : 0;
    const projectedBalanceKcal = round2(targetWeek.kcal - projectedWeekKcal);

    return res.json({
      weekStart,
      days,
      weekTotal,
      targetWeek,
      balance,
      status,
      compensation,
      dailyTargetKcal, // New field for frontend (adjusted)
      baseDailyKcal: round2(targetWeek.kcal / 7), // Explicit base for UI reference
      dailyTargetMacros, // New field for frontend
      baseDailyMacros: {
        protein_g: targetWeek.protein_g ? round2(targetWeek.protein_g / 7) : 0,
        carbs_g: targetWeek.carbs_g ? round2(targetWeek.carbs_g / 7) : 0,
        fat_g: targetWeek.fat_g ? round2(targetWeek.fat_g / 7) : 0,
      },
      weight,
      projection: {
        remainingDays: 7 - daysSoFar,
        loggedDays: loggedDaysSoFar,
        avgPerLoggedDay,
        projectedWeekKcal,
        projectedBalanceKcal,
      },
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
