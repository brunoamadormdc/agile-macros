const express = require("express");
const User = require("../models/User");
const DiaryEntry = require("../models/DiaryEntry");
const Event = require("../models/Event");
const FoodItem = require("../models/FoodItem");
const { checkMacros } = require("../utils/macroChecks");
const { buildSearchFields, USER_SOURCES } = require("../utils/foodSearch");
const env = require("../config/env");

// Montado em /api/admin atrás de requireAuth + requireAdmin.
const router = express.Router();

const TZ = "America/Sao_Paulo";
const DAY_MS = 24 * 60 * 60 * 1000;

function dayKey(date) {
  return date.toLocaleDateString("sv-SE", { timeZone: TZ });
}

function lastDayKeys(days, now) {
  const keys = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    keys.push(dayKey(new Date(now.getTime() - i * DAY_MS)));
  }
  return keys;
}

async function uniqueCount(match, field) {
  const [row] = await Event.aggregate([
    { $match: match },
    { $group: { _id: `$${field}` } },
    { $count: "n" },
  ]);
  return row?.n || 0;
}

// Série diária: conta eventos, ou valores distintos de `uniqueField` por dia.
async function dailySeries(match, keys, uniqueField) {
  const day = {
    $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: TZ },
  };
  const pipeline = [{ $match: match }];
  if (uniqueField) {
    pipeline.push(
      { $group: { _id: { d: day, v: `$${uniqueField}` } } },
      { $group: { _id: "$_id.d", n: { $sum: 1 } } },
    );
  } else {
    pipeline.push({ $group: { _id: day, n: { $sum: 1 } } });
  }
  const rows = await Event.aggregate(pipeline);
  const byDay = new Map(rows.map((row) => [row._id, row.n]));
  return keys.map((key) => byDay.get(key) || 0);
}

router.get("/overview", async (req, res, next) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    const excludeAdmins = req.query.excludeAdmins !== "false";
    const now = new Date();
    const since = new Date(now.getTime() - days * DAY_MS);

    const allUsers = await User.find()
      .select("email plan createdAt")
      .lean();
    const isAdminUser = (user) => env.adminEmails.includes(user.email);
    const users = excludeAdmins ? allUsers.filter((u) => !isAdminUser(u)) : allUsers;
    const adminIds = excludeAdmins
      ? allUsers.filter(isAdminUser).map((u) => String(u._id))
      : [];
    const userIds = new Set(users.map((u) => String(u._id)));
    const notAdmin = adminIds.length ? { userId: { $nin: adminIds } } : {};

    const [diaryRows, lastEventRows, firstEvent] = await Promise.all([
      DiaryEntry.aggregate([
        { $match: { "items.0": { $exists: true } } },
        {
          $group: {
            _id: "$userId",
            days: { $sum: 1 },
            items: { $sum: { $size: "$items" } },
            last: { $max: "$updatedAt" },
          },
        },
      ]),
      Event.aggregate([
        { $match: { userId: { $ne: null }, ...notAdmin } },
        { $group: { _id: "$userId", last: { $max: "$createdAt" } } },
      ]),
      Event.findOne().sort({ createdAt: 1 }).select("createdAt").lean(),
    ]);

    // Atividade por usuário = diário e eventos autenticados (o que for mais recente).
    const activity = new Map();
    for (const row of diaryRows) {
      if (!userIds.has(row._id)) continue;
      activity.set(row._id, { days: row.days, items: row.items, last: row.last });
    }
    for (const row of lastEventRows) {
      if (!userIds.has(row._id)) continue;
      const current = activity.get(row._id) || { days: 0, items: 0, last: null };
      if (!current.last || row.last > current.last) current.last = row.last;
      activity.set(row._id, current);
    }

    const activeSince = (n) => {
      const threshold = now.getTime() - n * DAY_MS;
      let count = 0;
      for (const value of activity.values()) {
        if (value.last && value.last.getTime() >= threshold) count += 1;
      }
      return count;
    };

    const cohort = users.filter((u) => u.createdAt >= since);
    const retention = (n) => {
      const eligible = cohort.filter(
        (u) => u.createdAt.getTime() + n * DAY_MS <= now.getTime(),
      );
      const returned = eligible.filter((u) => {
        const last = activity.get(String(u._id))?.last;
        return last && last.getTime() >= u.createdAt.getTime() + n * DAY_MS;
      });
      return { eligible: eligible.length, returned: returned.length };
    };

    const keys = lastDayKeys(days, now);
    const windowMatch = { createdAt: { $gte: since } };
    const signupsByDay = new Map();
    for (const u of cohort) {
      const key = dayKey(u.createdAt);
      signupsByDay.set(key, (signupsByDay.get(key) || 0) + 1);
    }

    const sourceExpr = {
      $ifNull: ["$props.utm_source", { $ifNull: ["$props.referrer", "direto"] }],
    };

    const [
      landingVisitorsDaily,
      itemsAddedDaily,
      activeUsersDaily,
      visitors,
      ctaClicks,
      registerViews,
      sources,
      topPages,
      actions,
      [itemBreakdown],
      onboardingRows,
    ] = await Promise.all([
      dailySeries({ ...windowMatch, name: "landing_view" }, keys, "anonId"),
      dailySeries({ ...windowMatch, name: "item_added", ...notAdmin }, keys),
      dailySeries(
        { ...windowMatch, userId: { $ne: null, ...(adminIds.length ? { $nin: adminIds } : {}) } },
        keys,
        "userId",
      ),
      uniqueCount({ ...windowMatch, name: "landing_view" }, "anonId"),
      uniqueCount({ ...windowMatch, name: "landing_cta_click" }, "anonId"),
      uniqueCount(
        { ...windowMatch, name: "page_view", "props.path": "/register" },
        "anonId",
      ),
      Event.aggregate([
        { $match: { ...windowMatch, name: "landing_view" } },
        { $group: { _id: { s: sourceExpr, a: "$anonId" } } },
        { $group: { _id: "$_id.s", visitors: { $sum: 1 } } },
        { $sort: { visitors: -1 } },
        { $limit: 10 },
      ]),
      Event.aggregate([
        { $match: { ...windowMatch, name: "page_view", ...notAdmin } },
        {
          $group: {
            _id: "$props.path",
            views: { $sum: 1 },
            visitors: { $addToSet: "$anonId" },
          },
        },
        { $project: { views: 1, visitors: { $size: "$visitors" } } },
        { $sort: { views: -1 } },
        { $limit: 10 },
      ]),
      Event.aggregate([
        {
          $match: {
            ...windowMatch,
            name: { $in: ["login", "item_added", "target_set", "weight_logged"] },
            ...notAdmin,
          },
        },
        { $group: { _id: "$name", n: { $sum: 1 } } },
      ]),
      DiaryEntry.aggregate([
        { $match: adminIds.length ? { userId: { $nin: adminIds } } : {} },
        { $unwind: "$items" },
        {
          $facet: {
            bySource: [{ $group: { _id: "$items.source", n: { $sum: 1 } } }],
            byMeal: [{ $group: { _id: "$items.meal", n: { $sum: 1 } } }],
          },
        },
      ]),
      // Quantos usuários do período chegaram a cada etapa do fluxo guiado.
      Event.aggregate([
        {
          $match: {
            name: { $in: ["onboarding_step", "onboarding_completed", "onboarding_skipped"] },
            userId: { $in: cohort.map((u) => String(u._id)) },
          },
        },
        { $group: { _id: { name: "$name", step: "$props.step" }, users: { $addToSet: "$userId" } } },
        { $project: { users: { $size: "$users" } } },
      ]),
    ]);

    const onboardingUsers = (name, step) =>
      onboardingRows.find((row) => row._id.name === name && (step === undefined || row._id.step === step))?.users || 0;

    const toMap = (rows = []) =>
      Object.fromEntries(rows.map((row) => [row._id ?? "-", row.n]));

    const activated = users.filter(
      (u) => (activity.get(String(u._id))?.items || 0) > 0,
    );

    return res.json({
      generatedAt: now.toISOString(),
      days,
      excludeAdmins,
      trackingSince: firstEvent?.createdAt || null,
      kpis: {
        totalUsers: users.length,
        paidUsers: users.filter((u) => u.plan !== "free").length,
        activatedUsers: activated.length,
        signupsInWindow: cohort.length,
        active1d: activeSince(1),
        active7d: activeSince(7),
        active30d: activeSince(30),
      },
      funnel: {
        visitors,
        ctaClicks,
        registerViews,
        signups: cohort.length,
        onboarding: {
          goal: onboardingUsers("onboarding_step", "goal"),
          week: onboardingUsers("onboarding_step", "week"),
          record: onboardingUsers("onboarding_step", "record"),
          first: onboardingUsers("onboarding_step", "first"),
          completed: onboardingUsers("onboarding_completed"),
          skipped: onboardingUsers("onboarding_skipped"),
        },
        activated: cohort.filter(
          (u) => (activity.get(String(u._id))?.items || 0) > 0,
        ).length,
      },
      retention: { d1: retention(1), d7: retention(7) },
      daily: keys.map((date, i) => ({
        date,
        signups: signupsByDay.get(date) || 0,
        landingVisitors: landingVisitorsDaily[i],
        activeUsers: activeUsersDaily[i],
        itemsAdded: itemsAddedDaily[i],
      })),
      sources: sources.map((s) => ({ source: s._id, visitors: s.visitors })),
      topPages: topPages.map((p) => ({
        path: p._id || "-",
        views: p.views,
        visitors: p.visitors,
      })),
      actions: toMap(actions),
      itemSources: toMap(itemBreakdown?.bySource),
      meals: toMap(itemBreakdown?.byMeal),
      users: [...users]
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 100)
        .map((u) => {
          const a = activity.get(String(u._id));
          return {
            email: u.email,
            plan: u.plan,
            createdAt: u.createdAt,
            diaryDays: a?.days || 0,
            items: a?.items || 0,
            lastActivity: a?.last || null,
            isAdmin: isAdminUser(u),
          };
        }),
    });
  } catch (error) {
    return next(error);
  }
});

// --- Alimentos propostos pela IA (MCP): revisão depois da entrada na base ---------

const foodView = (food) => ({
  id: String(food._id),
  name: food.name,
  brand: food.brand || null,
  unit: food.unit,
  kcal: food.calories,
  protein_g: food.protein,
  carbs_g: food.carbs,
  fat_g: food.fat,
  measures: food.measures || [],
  basis: food.basis || null,
  uses: food.uses || 0,
  review: food.review,
  createdAt: food.createdAt,
});

router.get("/food-candidates", async (req, res, next) => {
  try {
    const status = ["pending", "approved", "rejected"].includes(req.query.status) ? req.query.status : "pending";
    // Fila: alimentos de usuários (IA, rótulo, manual) ainda sem decisão contam como pendentes.
    const reviewMatch = status === "pending" ? { $in: ["pending", null] } : status;
    const foods = await FoodItem.find({ source: { $in: USER_SOURCES }, review: reviewMatch })
      .sort({ uses: -1, createdAt: -1 })
      .limit(100)
      .lean();
    const counts = await FoodItem.aggregate([
      { $match: { source: { $in: USER_SOURCES } } },
      { $group: { _id: { $ifNull: ["$review", "pending"] }, n: { $sum: 1 } } },
    ]);
    return res.json({
      status,
      counts: Object.fromEntries(counts.map((row) => [row._id, row.n])),
      foods: foods.map(foodView),
    });
  } catch (error) {
    return next(error);
  }
});

// Aprovar (selo some), rejeitar (sai da busca) ou corrigir macros/nome antes de aprovar.
router.post("/food-candidates/:id", async (req, res, next) => {
  try {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(404).json({ error: { message: "Alimento não encontrado." } });
    const food = await FoodItem.findOne({ _id: req.params.id, source: { $in: USER_SOURCES } });
    if (!food) return res.status(404).json({ error: { message: "Alimento não encontrado." } });

    const { action, edits } = req.body || {};
    if (!["approve", "reject"].includes(action)) {
      return res.status(400).json({ error: { message: "action deve ser approve ou reject." } });
    }

    if (edits && action === "approve") {
      const values = {
        calories: Number(edits.kcal ?? food.calories),
        protein: Number(edits.protein_g ?? food.protein),
        carbs: Number(edits.carbs_g ?? food.carbs),
        fat: Number(edits.fat_g ?? food.fat),
      };
      const problem = checkMacros(values);
      if (problem) return res.status(400).json({ error: { message: `Macros recusados: ${problem}` } });
      Object.assign(food, values);
      if (typeof edits.name === "string" && edits.name.trim().length >= 3) {
        food.name = edits.name.trim().slice(0, 80);
        Object.assign(food, buildSearchFields({ name: food.name, brand: food.brand }));
      }
    }

    food.review = action === "approve" ? "approved" : "rejected";
    await food.save();
    return res.json({ food: foodView(food.toObject()) });
  } catch (error) {
    return next(error);
  }
});

// Buscas do MCP sem resultado: o que as pessoas procuram e a base não tem.
router.get("/missing-foods", async (req, res, next) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    const since = new Date(Date.now() - days * DAY_MS);
    const rows = await Event.aggregate([
      { $match: { name: "food_search_miss", createdAt: { $gte: since }, "props.query": { $type: "string" } } },
      { $group: { _id: "$props.query", searches: { $sum: 1 }, users: { $addToSet: "$userId" }, last: { $max: "$createdAt" } } },
      { $project: { query: "$_id", _id: 0, searches: 1, users: { $size: "$users" }, last: 1 } },
      { $sort: { searches: -1, last: -1 } },
      { $limit: 50 },
    ]);
    return res.json({ days, queries: rows });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
