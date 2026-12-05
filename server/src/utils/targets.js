// Converte o payload de meta (mesmo da SPA) nos campos persistidos de UserSettings.
// Metas são semanais: fixed_kcal guarda kcal semanal; daily_macros recebe macros
// diários e persiste os equivalentes semanais.

const round2 = (value) => Math.round(value * 100) / 100;

function buildTargetFields(payload) {
  const strategy = payload.strategy || "fixed_kcal";
  if (strategy === "fixed_kcal") {
    return {
      targetStrategy: strategy,
      weeklyTargetKcal: round2(payload.kcal || 0),
      weeklyTargetProtein_g: 0,
      weeklyTargetCarbs_g: 0,
      weeklyTargetFat_g: 0,
    };
  }
  const p = payload.macros?.protein_g || 0;
  const c = payload.macros?.carbs_g || 0;
  const f = payload.macros?.fat_g || 0;
  return {
    targetStrategy: strategy,
    weeklyTargetKcal: round2((p * 4 + c * 4 + f * 9) * 7),
    weeklyTargetProtein_g: round2(p * 7),
    weeklyTargetCarbs_g: round2(c * 7),
    weeklyTargetFat_g: round2(f * 7),
  };
}

module.exports = { buildTargetFields };
