// Análise da semana para o MCP: média, projeção "se eu continuar assim" e cenários
// de déficit / normocalórica / superávit para fechar a semana.
//
// Referência dos cenários: a manutenção calculada do perfil (utils/maintenance.js);
// sem perfil, a meta semanal da pessoa. As contas são puras (testáveis sem banco);
// `loadWeek` reúne os dados.

const DiaryEntry = require("../models/DiaryEntry");
const UserSettings = require("../models/UserSettings");
const WeightEntry = require("../models/WeightEntry");
const { getWeekStart, listWeekDates, shiftISODate } = require("../utils/dates");
const { buildWeekSummary } = require("../utils/weekSummary");
const { maintenanceFromProfile } = require("../utils/maintenance");

const KCAL_PER_KG = 7700; // regra prática de ~7.700 kcal por kg de massa corporal
const NORMO_BAND = 0.03; // normocalórica: até ±3% da referência
const DAY_CLOSES_AT = 20; // a partir desta hora (São Paulo) o dia de hoje conta como fechado
const SAFETY_FLOOR = { female: 1200, male: 1500 };
const TIMEZONE = "America/Sao_Paulo";

// Ajuste padrão de cada cenário sobre a referência; o ritmo escolhido no perfil tem prioridade.
const DEFAULT_PCT = { deficit: -0.15, maintenance: 0, surplus: 0.1 };
const PACE_PCT = { lose: { gentle: -0.1, moderate: -0.15, fast: -0.2 }, gain: { gentle: 0.05, moderate: 0.1 } };

const MEALS = ["breakfast", "lunch", "snack", "dinner", "supper", "other"];

const round1 = (value) => Math.round(value * 10) / 10;
const round0 = (value) => Math.round(value);
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const macroTotals = (items) =>
  items.reduce(
    (acc, item) => ({
      kcal: acc.kcal + (item.kcal || 0),
      protein_g: acc.protein_g + (item.protein_g || 0),
      carbs_g: acc.carbs_g + (item.carbs_g || 0),
      fat_g: acc.fat_g + (item.fat_g || 0),
    }),
    { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );

// Data e hora "agora" no fuso de São Paulo.
function nowInBrazil(now = new Date()) {
  const date = now.toLocaleDateString("en-CA", { timeZone: TIMEZONE });
  const hour = Number(now.toLocaleString("en-US", { timeZone: TIMEZONE, hour: "numeric", hour12: false })) % 24;
  return { date, hour };
}

// deficit | normo | surplus de um total semanal frente à referência.
function classify(totalKcal, referenceKcal) {
  const ratio = totalKcal / referenceKcal;
  if (ratio < 1 - NORMO_BAND) return "deficit";
  if (ratio > 1 + NORMO_BAND) return "surplus";
  return "normo";
}

// "Se eu continuar igual": dias já fechados e registrados dão a média; hoje, se ainda
// aberto, vale pelo menos a média; dias futuros (e passados sem registro) valem a média.
function projectWeek({ days, position, todayIndex, todayOpen }) {
  const logged = days.filter((day) => day.logged);
  const actualKcal = logged.reduce((sum, day) => sum + day.kcal, 0);

  if (position === "past") {
    return logged.length
      ? { avgKcal: mean(logged.map((day) => day.kcal)), projectedKcal: actualKcal, basisDays: logged.length, unloggedPastDays: days.length - logged.length, todayAssumption: null }
      : null;
  }
  if (position === "future") return null;

  const closed = days.filter((day, index) => day.logged && (index < todayIndex || (index === todayIndex && !todayOpen)));
  // Sem nenhum dia fechado não há média confiável: hoje, ainda aberto, é parcial.
  if (!closed.length) return null;
  const avg = mean(closed.map((day) => day.kcal));
  const basisDays = closed.length;

  let projectedKcal = 0;
  let unloggedPastDays = 0;
  days.forEach((day, index) => {
    if (index < todayIndex) {
      if (day.logged) projectedKcal += day.kcal;
      else {
        projectedKcal += avg;
        unloggedPastDays += 1;
      }
    } else if (index === todayIndex) {
      projectedKcal += day.logged ? (todayOpen ? Math.max(day.kcal, avg) : day.kcal) : avg;
    } else {
      projectedKcal += avg;
    }
  });

  return {
    avgKcal: avg,
    projectedKcal,
    basisDays,
    unloggedPastDays,
    todayAssumption: todayOpen
      ? `hoje ainda está aberto (antes das ${DAY_CLOSES_AT}h): conta o que já foi registrado ou a média, o que for maior`
      : "hoje já está fechado: conta o que foi registrado",
  };
}

function paceKey(profile, goal) {
  return profile?.goal === goal ? PACE_PCT[goal]?.[profile.pace] : undefined;
}

// Percentual padrão de cada cenário (ritmo do perfil quando coincide com o objetivo).
function scenarioPercent(key, profile) {
  if (key === "deficit") return paceKey(profile, "lose") ?? DEFAULT_PCT.deficit;
  if (key === "surplus") return paceKey(profile, "gain") ?? DEFAULT_PCT.surplus;
  return 0;
}

const SCENARIO_LABEL = { deficit: "Déficit", maintenance: "Normocalórica", surplus: "Superávit" };

// Quanto comer por dia, de agora até domingo, para fechar a semana no total do cenário.
function planScenario({ key, pct, referenceWeeklyKcal, maintenanceWeeklyKcal, baseDailyKcal, consumedKcal, daysLeft, safetyFloorKcal, proteinPerDayG }) {
  const weeklyTotal = referenceWeeklyKcal * (1 + pct);
  const remaining = weeklyTotal - consumedKcal;
  const perDay = daysLeft > 0 ? remaining / daysLeft : null;

  let feasibility = "ok";
  const notes = [];
  if (daysLeft === 0) feasibility = "week_complete";
  else if (remaining <= 0) {
    feasibility = "already_exceeded";
    notes.push(`A semana já passou ${round0(-remaining)} kcal desse total.`);
  } else if (perDay < safetyFloorKcal) {
    feasibility = "below_safety_floor";
    notes.push(`Ficaria abaixo do mínimo de segurança de ${safetyFloorKcal} kcal por dia; não recomendado.`);
  } else if (baseDailyKcal && perDay < 0.75 * baseDailyKcal) {
    feasibility = "hard_low";
    notes.push("Menos de 75% da sua base diária: difícil de sustentar.");
  } else if (baseDailyKcal && perDay > 1.25 * baseDailyKcal) {
    feasibility = "hard_high";
    notes.push("Mais de 125% da sua base diária: pouco usual.");
  }

  let macros = null;
  if (perDay !== null && perDay > 0) {
    const protein = Math.min(proteinPerDayG ?? (0.25 * perDay) / 4, (0.35 * perDay) / 4);
    const fat = (0.25 * perDay) / 9;
    macros = {
      protein_g: Math.round(protein / 5) * 5,
      fat_g: Math.round(fat / 5) * 5,
      carbs_g: Math.max(0, Math.round((perDay - protein * 4 - fat * 9) / 4 / 5) * 5),
      basis: "sugestão: proteína da meta (ou 1,8 g/kg), gordura 25% das kcal, carboidrato no restante",
    };
  }

  return {
    scenario: key,
    label: SCENARIO_LABEL[key],
    percent_vs_reference: round1(pct * 100),
    weekly_total_kcal: round0(weeklyTotal),
    remaining_week_kcal: round0(remaining),
    days_left_including_today: daysLeft,
    per_day_kcal: perDay === null ? null : round0(perDay),
    per_day_vs_base_pct: perDay !== null && baseDailyKcal ? round0((perDay / baseDailyKcal) * 100) : null,
    feasibility,
    notes,
    suggested_macros_per_day: macros,
    est_weight_change_kg:
      maintenanceWeeklyKcal ? round1((weeklyTotal - maintenanceWeeklyKcal) / KCAL_PER_KG) : null,
  };
}

// Reúne tudo o que as análises da semana precisam.
async function loadWeek(userId, date, now = new Date()) {
  const weekStart = getWeekStart(date);
  const weekDates = listWeekDates(weekStart);
  const previousStart = shiftISODate(weekStart, -7);
  const summary = await buildWeekSummary(userId, date);
  const [settings, latestWeight, entries] = await Promise.all([
    UserSettings.findOne({ userId }).lean(),
    WeightEntry.findOne({ userId }).sort({ date: -1 }).lean(),
    DiaryEntry.find({ userId, date: { $gte: previousStart, $lte: weekDates[6] } }).lean(),
  ]);

  const today = nowInBrazil(now);
  const currentWeekStart = getWeekStart(today.date);
  const position = weekStart === currentWeekStart ? "current" : weekStart < currentWeekStart ? "past" : "future";
  const todayIndex = position === "current" ? weekDates.indexOf(today.date) : position === "past" ? 7 : -1;

  const maintenance = maintenanceFromProfile(settings?.profile, latestWeight?.weightKg);
  return {
    weekStart,
    weekDates,
    previousWeekDates: listWeekDates(previousStart),
    summary,
    settings,
    profile: settings?.profile || null,
    latestWeightKg: latestWeight?.weightKg ?? null,
    maintenance,
    entries,
    entriesByDate: Object.fromEntries(entries.map((entry) => [entry.date, entry])),
    position,
    todayIndex,
    todayOpen: position === "current" && today.hour < DAY_CLOSES_AT,
    todayDate: today.date,
  };
}

// Média por dia registrado, por refeição e comparação com a semana anterior.
function weekStats(week) {
  const { summary } = week;
  // Hoje, ainda aberto, é parcial e puxaria a média para baixo: fica de fora das médias.
  const todayPartial = week.todayOpen ? summary.days[week.todayIndex] : null;
  const loggedDays = summary.days.filter((day) => day.logged && day !== todayPartial);
  const avgOf = (days) =>
    days.length
      ? {
          kcal: round0(mean(days.map((d) => d.kcal))),
          protein_g: round1(mean(days.map((d) => d.protein_g))),
          carbs_g: round1(mean(days.map((d) => d.carbs_g))),
          fat_g: round1(mean(days.map((d) => d.fat_g))),
        }
      : null;

  const mealBuckets = {};
  for (const date of week.weekDates) {
    if (todayPartial && date === todayPartial.date) continue;
    const items = week.entriesByDate[date]?.items || [];
    const perMeal = {};
    for (const item of items) (perMeal[item.meal || "other"] ||= []).push(item);
    for (const [meal, list] of Object.entries(perMeal)) (mealBuckets[meal] ||= []).push(macroTotals(list));
  }
  const byMealAvg = MEALS.filter((meal) => mealBuckets[meal]).map((meal) => ({
    meal,
    days_with_meal: mealBuckets[meal].length,
    avg_kcal: round0(mean(mealBuckets[meal].map((t) => t.kcal))),
    avg_protein_g: round1(mean(mealBuckets[meal].map((t) => t.protein_g))),
  }));

  const previousDays = week.previousWeekDates.map((date) => {
    const totals = macroTotals(week.entriesByDate[date]?.items || []);
    return { date, logged: Boolean(week.entriesByDate[date]?.items?.length), ...totals };
  });
  const previousLogged = previousDays.filter((day) => day.logged);
  const previousAvg = avgOf(previousLogged);
  const currentAvg = avgOf(loggedDays);

  return {
    week_start: week.weekStart,
    // Dias fechados e registrados, base das médias (hoje só entra depois das 20h).
    logged_days: loggedDays.length,
    unlogged_days_so_far: week.position === "current" ? week.todayIndex - summary.days.slice(0, week.todayIndex).filter((day) => day.logged).length : null,
    today_so_far_kcal: todayPartial?.logged ? round0(todayPartial.kcal) : null,
    total_kcal: round0(summary.weekTotal.kcal),
    ...(summary.weekTotal.alcohol_g > 0 && {
      total_alcohol_g: round1(summary.weekTotal.alcohol_g),
      total_alcohol_kcal: round1(summary.weekTotal.alcohol_g * 7), // já incluídas em total_kcal
    }),
    avg_per_logged_day: currentAvg,
    base_daily_kcal: round0(summary.baseDailyKcal),
    avg_vs_base_pct: currentAvg && summary.baseDailyKcal ? round1((currentAvg.kcal / summary.baseDailyKcal) * 100 - 100) : null,
    by_meal_avg: byMealAvg,
    previous_week: {
      week_start: week.previousWeekDates[0],
      logged_days: previousLogged.length,
      total_kcal: round0(previousLogged.reduce((sum, day) => sum + day.kcal, 0)),
      avg_per_logged_day: previousAvg,
      avg_kcal_delta: currentAvg && previousAvg ? currentAvg.kcal - previousAvg.kcal : null,
      avg_kcal_delta_pct: currentAvg && previousAvg && previousAvg.kcal ? round1((currentAvg.kcal / previousAvg.kcal - 1) * 100) : null,
    },
    weight: summary.weight,
  };
}

// Projeção do fim da semana e onde isso cai frente à manutenção e à meta.
function weekProjection(week) {
  const { summary, maintenance } = week;
  const projection = projectWeek({
    days: summary.days,
    position: week.position,
    todayIndex: week.todayIndex,
    todayOpen: week.todayOpen,
  });
  if (!projection) {
    return {
      week_start: week.weekStart,
      projection: null,
      message: week.position === "future" ? "Essa semana ainda não começou." : "Ainda não há um dia fechado e registrado nesta semana para tirar a média. Registre ao menos um dia completo para projetar.",
    };
  }

  const weeklyTarget = summary.targetWeek.kcal;
  const maintenanceWeekly = maintenance ? maintenance.kcal * 7 : null;
  const projected = projection.projectedKcal;
  return {
    week_start: week.weekStart,
    basis_days: projection.basisDays,
    avg_per_logged_day_kcal: round0(projection.avgKcal),
    projected_week_kcal: round0(projected),
    week_target_kcal: weeklyTarget,
    projected_balance_vs_target_kcal: round0(weeklyTarget - projected), // positivo = sobra meta
    vs_target: projected > weeklyTarget ? "acima da meta" : "dentro da meta",
    maintenance_kcal_per_day: maintenance ? maintenance.kcal : null,
    projected_vs_maintenance_pct: maintenanceWeekly ? round1((projected / maintenanceWeekly - 1) * 100) : null,
    projected_class: maintenanceWeekly ? classify(projected, maintenanceWeekly) : null,
    est_weight_change_kg: maintenanceWeekly ? round1((projected - maintenanceWeekly) / KCAL_PER_KG) : null,
    unlogged_past_days: projection.unloggedPastDays,
    notes: [
      projection.todayAssumption,
      projection.unloggedPastDays ? `${projection.unloggedPastDays} dia(s) passado(s) sem registro entram pela média; registre-os para uma projeção mais fiel.` : null,
      maintenance ? null : "Sem perfil de gasto calculado: faça o cálculo da meta no app para comparar com a manutenção.",
    ].filter(Boolean),
  };
}

// Cenários para fechar a semana: déficit, normocalórica e/ou superávit.
function weekPlans(week, { scenario = "all", percent } = {}) {
  const { summary, maintenance, profile } = week;
  if (week.position !== "current") {
    return { week_start: week.weekStart, message: "O planejamento só vale para a semana em andamento." };
  }

  const baseDailyKcal = summary.baseDailyKcal;
  const daysLeft = 7 - week.todayIndex;

  // Dia passado sem registro não é "dia sem comer": entra pela média dos dias registrados
  // (ou pela base, sem dias fechados), senão o plano mandaria compensar uma fome que não houve.
  const projection = projectWeek({ days: summary.days, position: week.position, todayIndex: week.todayIndex, todayOpen: week.todayOpen });
  const unloggedPast = summary.days.slice(0, week.todayIndex).filter((day) => !day.logged).length;
  const assumedEach = projection ? projection.avgKcal : baseDailyKcal;
  const assumedUnloggedKcal = unloggedPast * assumedEach;
  const consumed = summary.weekTotal.kcal + assumedUnloggedKcal;
  const useMaintenance = Boolean(maintenance);
  const referenceWeekly = useMaintenance ? maintenance.kcal * 7 : summary.targetWeek.kcal;
  const maintenanceWeekly = useMaintenance ? maintenance.kcal * 7 : null;
  const sex = profile?.gender === "male" ? "male" : "female";
  const weightKg = week.latestWeightKg || profile?.weight || null;

  // Proteína por dia: o que falta da meta semanal de proteína; senão 1,8 g/kg.
  const weeklyProtein = summary.targetWeek.protein_g;
  const proteinPerDay =
    weeklyProtein > 0
      ? Math.max(0, (weeklyProtein - summary.weekTotal.protein_g) / daysLeft)
      : weightKg
        ? 1.8 * weightKg
        : undefined;

  const keys = scenario === "all" ? ["deficit", "maintenance", "surplus"] : [scenario];
  const plans = keys.map((key) => {
    const pct = scenario !== "all" && typeof percent === "number" ? percent / 100 : scenarioPercent(key, profile);
    return planScenario({
      key,
      pct,
      referenceWeeklyKcal: referenceWeekly,
      maintenanceWeeklyKcal: maintenanceWeekly,
      baseDailyKcal,
      consumedKcal: consumed,
      daysLeft,
      safetyFloorKcal: SAFETY_FLOOR[sex],
      proteinPerDayG: proteinPerDay,
    });
  });

  return {
    week_start: week.weekStart,
    reference: useMaintenance
      ? { type: "maintenance", daily_kcal: maintenance.kcal, weekly_kcal: referenceWeekly, method: maintenance.method, weight_kg_used: maintenance.weightKg }
      : { type: "weekly_target", weekly_kcal: referenceWeekly, note: "Sem perfil de gasto: cenários medidos contra a meta semanal. Faça o cálculo da meta no app para usar a manutenção." },
    normo_band_pct: NORMO_BAND * 100,
    week_target_kcal: summary.targetWeek.kcal,
    consumed_so_far_kcal: round0(summary.weekTotal.kcal),
    assumed_unlogged_past_days: unloggedPast
      ? { days: unloggedPast, kcal_each: round0(assumedEach), kcal_total: round0(assumedUnloggedKcal) }
      : null,
    base_daily_kcal: round0(baseDailyKcal),
    scenarios: plans,
    notes: [
      "Estimativas: ~7.700 kcal ≈ 1 kg; o efeito real no peso varia.",
      unloggedPast ? `${unloggedPast} dia(s) passado(s) sem registro foram contados pela média (${round0(assumedEach)} kcal cada); registre-os para um plano mais fiel.` : null,
      "Cenário muito distante do que já foi comido na semana aparece como difícil (hard_high / hard_low): o que resta do dia e da semana não alcança o total sem exageros.",
    ].filter(Boolean),
  };
}

module.exports = { loadWeek, weekStats, weekProjection, weekPlans, projectWeek, planScenario, classify, nowInBrazil, macroTotals };
