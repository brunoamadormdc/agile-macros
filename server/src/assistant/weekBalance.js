// Saldo semanal antes/depois de um rascunho e aviso de excesso.
// Saldo = meta da semana − consumido (negativo = acima da meta). Só kcal.

const { getWeekStart } = require("../utils/dates");
const { buildWeekSummary } = require("../utils/weekSummary");

const round1 = (value) => Math.round(value * 10) / 10;

function overMessage(weekStart, before, after) {
  const over = Math.round(-after);
  if (after >= 0) return null;
  return before < 0
    ? `A semana de ${weekStart} já estava ${Math.round(-before)} kcal acima da meta e este rascunho a deixa ${over} kcal acima.`
    : `Este rascunho deixa a semana de ${weekStart} ${over} kcal acima da meta.`;
}

// deltas: Map<data, variação de kcal no dia>. `applied`: true quando o diário JÁ contém a mudança
// (depois de confirmar); então "antes" é o saldo atual + a variação.
async function weekBalanceChange(userId, deltas, { applied = false } = {}) {
  const byWeek = new Map();
  for (const [date, delta] of deltas) {
    const weekStart = getWeekStart(date);
    byWeek.set(weekStart, { date, delta: (byWeek.get(weekStart)?.delta || 0) + delta });
  }
  const weeks = [];
  for (const [weekStart, { date, delta }] of [...byWeek].sort()) {
    const current = (await buildWeekSummary(userId, date)).balance.kcal;
    const before = round1(applied ? current + delta : current);
    const after = round1(applied ? current : current - delta);
    weeks.push({ week_start: weekStart, week_balance_before: before, week_balance_after: after, change_kcal: round1(delta), over_target: after < 0, message: overMessage(weekStart, before, after) });
  }
  if (!weeks.length) return {};
  const first = weeks[0];
  return {
    week_balance_before: first.week_balance_before,
    week_balance_after: first.week_balance_after,
    ...(weeks.length > 1 ? { weeks } : {}),
    week_over_target: weeks.some((w) => w.over_target),
    week_warnings: weeks.map((w) => w.message).filter(Boolean),
  };
}

// Variação de kcal por data de um rascunho (itens novos + remoções + alterações).
function draftDeltas(draft) {
  const deltas = new Map();
  const add = (date, kcal) => deltas.set(date, (deltas.get(date) || 0) + kcal);
  for (const item of draft.items) add(item.date || draft.date, item.kcal);
  for (const u of draft.updates) add(u.date, u.after.kcal - u.before.kcal);
  for (const r of draft.removals) add(r.date, -r.kcal);
  return deltas;
}

const ALCOHOL_KCAL_PER_G = 7;

// Totais de álcool: gramas e as kcal que ele responde (já incluídas nas kcal, não somadas a elas).
function alcoholSummary(totals) {
  const grams = round1(totals?.alcohol_g || 0);
  return { alcohol_g: grams, alcohol_kcal: round1(grams * ALCOHOL_KCAL_PER_G) };
}

// Como a meta do dia saiu da meta da semana (ver utils/weeklyCompensation.js).
// Identidade: consumido_antes + meta_aplicada × dias_restantes = meta_semanal + difference_if_followed_kcal.
function targetExplanation(week) {
  const c = week.compensation;
  const days = c.daysToDistribute;
  const base = c.baseDailyKcal;
  const diff = round1((c.rawDailyTargetKcal - c.uncappedDailyTargetKcal) * days);
  const limitText = { floor: "o piso de 75% da base", ceiling: "o teto de 125% da base" }[c.limit];
  return {
    rule: "Meta do dia = (meta da semana − consumido antes deste dia) ÷ dias restantes (este incluso), limitada a 75%–125% da meta base (meta da semana ÷ 7). Dia anterior sem registro conta como a meta base.",
    week_target_kcal: week.targetWeek.kcal,
    base_daily_kcal: base,
    consumed_before_kcal: c.consumedBeforeDateKcal,
    unlogged_days_before: c.unloggedDaysBefore,
    days_to_distribute: days,
    uncapped_target_kcal: c.uncappedDailyTargetKcal,
    allowed_range_kcal: { min: round1(base * 0.75), max: round1(base * 1.25) },
    applied_target_kcal: c.rawDailyTargetKcal,
    limit: c.limit,
    difference_if_followed_kcal: diff,
    summary: limitText
      ? `A conta daria ${Math.round(c.uncappedDailyTargetKcal)} kcal, mas ${limitText} (${Math.round(c.rawDailyTargetKcal)} kcal) vale. Seguindo essa meta em todos os dias restantes a semana ${diff > 0 ? `fecha ${Math.round(diff)} kcal acima da meta` : `sobra ${Math.round(-diff)} kcal`}.`
      : `Meta do dia sem limite aplicado: ${Math.round(c.rawDailyTargetKcal)} kcal.`,
  };
}

module.exports = { weekBalanceChange, draftDeltas, alcoholSummary, targetExplanation };
