// Estatísticas de peso por semana. Datas são YYYY-MM-DD (ver utils/dates.js).

const round1 = (value) => Math.round(value * 10) / 10;

function average(entries) {
  if (!entries.length) return null;
  return round1(entries.reduce((sum, entry) => sum + entry.weightKg, 0) / entries.length);
}

// Média de peso da semana e da anterior, e a diferença entre elas. A diferença
// só existe quando as duas semanas têm ao menos um registro.
function weeklyWeightStats(entries, weekDates, previousWeekDates) {
  const inWeek = new Set(weekDates);
  const inPrevious = new Set(previousWeekDates);
  const current = entries.filter((entry) => inWeek.has(entry.date));
  const previous = entries.filter((entry) => inPrevious.has(entry.date));
  const avgKg = average(current);
  const prevAvgKg = average(previous);
  return {
    avgKg,
    entries: current.length,
    prevAvgKg,
    prevEntries: previous.length,
    deltaKg: avgKg !== null && prevAvgKg !== null ? round1(avgKg - prevAvgKg) : null,
  };
}

module.exports = { average, weeklyWeightStats };
