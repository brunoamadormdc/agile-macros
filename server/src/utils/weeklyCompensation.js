const EPSILON = 0.005;

// A meta do dia fica entre 75% e 125% da base: compensar a semana nunca pode
// virar restrição extrema nem liberar o dobro da base num único dia.
const MIN_FACTOR = 0.75;
const MAX_FACTOR = 1.25;

function round2(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

// Dia anterior sem nenhum item registrado conta como "na meta" (base), e não
// como 0 kcal: esquecer de registrar não pode inflar a meta dos dias seguintes.
function isUnlogged(day) {
  return day?.logged === false;
}

function calculateMetric({ weeklyTarget, days, dayIndex, field }) {
  if (weeklyTarget == null) {
    return null;
  }

  const baseDailyTarget = Number(weeklyTarget || 0) / 7;
  const consumedBeforeDate = days
    .slice(0, dayIndex)
    .reduce(
      (sum, day) =>
        sum + (isUnlogged(day) ? baseDailyTarget : Number(day?.[field] || 0)),
      0,
    );
  const consumedOnDate = Number(days[dayIndex]?.[field] || 0);
  const daysToDistribute = Math.max(0, days.length - dayIndex);
  const remainingWeekBudget = Number(weeklyTarget || 0) - consumedBeforeDate;
  const uncappedDailyTarget = daysToDistribute
    ? remainingWeekBudget / daysToDistribute
    : 0;

  let rawDailyTarget = uncappedDailyTarget;
  let limit = null;
  if (baseDailyTarget > EPSILON && daysToDistribute) {
    const min = baseDailyTarget * MIN_FACTOR;
    const max = baseDailyTarget * MAX_FACTOR;
    if (uncappedDailyTarget < min - EPSILON) {
      rawDailyTarget = min;
      limit = 'floor';
    } else if (uncappedDailyTarget > max + EPSILON) {
      rawDailyTarget = max;
      limit = 'ceiling';
    }
  }

  return {
    baseDailyTarget: round2(baseDailyTarget),
    rawDailyTarget: round2(rawDailyTarget),
    uncappedDailyTarget: round2(uncappedDailyTarget),
    limit,
    dailyAdjustment: round2(rawDailyTarget - baseDailyTarget),
    consumedBeforeDate: round2(consumedBeforeDate),
    consumedOnDate: round2(consumedOnDate),
    remainingWeekBudget: round2(remainingWeekBudget),
    availableToday: round2(rawDailyTarget - consumedOnDate),
  };
}

function getStatus(kcalMetric, daysToDistribute) {
  if (!daysToDistribute) return 'week_complete';
  if (kcalMetric.dailyAdjustment < -EPSILON) return 'reduced_target';
  if (kcalMetric.dailyAdjustment > EPSILON) return 'increased_target';
  return 'on_track';
}

/**
 * Calculates the target for a date without knowing anything about HTTP,
 * MongoDB or local time. `days` must contain the seven dates in week order and
 * `dayIndex` must point to the requested date. A day with `logged: false`
 * counts as the base target when it comes before `dayIndex`.
 */
function calculateWeeklyCompensation({ date, days, dayIndex, targetWeek }) {
  if (!Array.isArray(days) || days.length === 0) {
    throw new Error('Weekly compensation requires daily totals');
  }
  if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= days.length) {
    throw new Error('Weekly compensation requires a valid day index');
  }

  const kcal = calculateMetric({
    weeklyTarget: targetWeek?.kcal,
    days,
    dayIndex,
    field: 'kcal',
  });
  const daysToDistribute = days.length - dayIndex;
  const daysAfterDate = Math.max(0, daysToDistribute - 1);
  const unloggedDaysBefore = days.slice(0, dayIndex).filter(isUnlogged).length;

  const macros = {};
  for (const field of ['protein_g', 'carbs_g', 'fat_g']) {
    const metric = calculateMetric({
      weeklyTarget: targetWeek?.[field],
      days,
      dayIndex,
      field,
    });
    if (metric) {
      macros[field] = metric;
    }
  }

  return {
    forDate: date,
    dayIndex,
    daysToDistribute,
    daysAfterDate,
    unloggedDaysBefore,
    loggedDaysBefore: dayIndex - unloggedDaysBefore,
    status: getStatus(kcal, daysToDistribute),
    limit: kcal.limit,
    baseDailyKcal: kcal.baseDailyTarget,
    rawDailyTargetKcal: kcal.rawDailyTarget,
    uncappedDailyTargetKcal: kcal.uncappedDailyTarget,
    dailyAdjustmentKcal: kcal.dailyAdjustment,
    consumedBeforeDateKcal: kcal.consumedBeforeDate,
    consumedOnDateKcal: kcal.consumedOnDate,
    remainingWeekBudgetKcal: kcal.remainingWeekBudget,
    availableTodayKcal: kcal.availableToday,
    macros,
  };
}

module.exports = { calculateWeeklyCompensation };
