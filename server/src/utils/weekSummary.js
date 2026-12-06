const DiaryEntry = require("../models/DiaryEntry");
const UserSettings = require("../models/UserSettings");
const WeightEntry = require("../models/WeightEntry");
const env = require("../config/env");
const { getWeekStart, listWeekDates, shiftISODate } = require("./dates");
const { calcTotals } = require("./totals");
const { weeklyWeightStats } = require("./weight");
const { calculateWeeklyCompensation } = require("./weeklyCompensation");

function round2(value) {
  return Math.round(value * 100) / 100;
}

// Resumo da semana de `date` (segunda a domingo): consumo por dia, meta, saldo,
// compensação diária, projeção e peso. Usado pela API e pelo assistente.
async function buildWeekSummary(userId, date) {
  const settings = await UserSettings.findOne({ userId });
  const weeklyTargetKcal = settings?.weeklyTargetKcal ?? env.weeklyTargetKcal;
  const targetStrategy = settings?.targetStrategy || "fixed_kcal";

  const weekStart = getWeekStart(date);
  const weekDates = listWeekDates(weekStart);
  const weekEnd = weekDates[weekDates.length - 1];
  const entries = await DiaryEntry.find({
    userId,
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
      acc.alcohol_g += Number(day.alcohol_g || 0);
      return acc;
    },
    { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, alcohol_g: 0 },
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
    userId,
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

  return {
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
  };
}

module.exports = { buildWeekSummary };
