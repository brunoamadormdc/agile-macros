// Gasto de manutenção (kcal/dia) a partir do perfil guardado no onboarding.
// Mesma conta de web/src/utils/tdee.js (calculatePlan): TMB × nível de atividade,
// arredondado a 10 kcal. Katch-McArdle com gordura corporal informada; Mifflin-St Jeor
// sem ela. Mantenha as duas em sincronia.

const BODY_FAT_MIN = 3;
const BODY_FAT_MAX = 60;

const round10 = (value) => Math.round(value / 10) * 10;

// `currentWeightKg` (último peso registrado) substitui o peso do perfil na fórmula
// por peso; com gordura corporal informada vale o peso do perfil, medido junto dela.
function maintenanceFromProfile(profile, currentWeightKg) {
  if (!profile || !profile.age || !profile.height || !profile.weight || !profile.activity) return null;

  const bodyFat = profile.bodyFatPct;
  const useBodyFat = Number.isFinite(bodyFat) && bodyFat >= BODY_FAT_MIN && bodyFat <= BODY_FAT_MAX;
  const weight = useBodyFat ? profile.weight : currentWeightKg || profile.weight;
  const bmr = useBodyFat
    ? 370 + 21.6 * weight * (1 - bodyFat / 100)
    : 10 * weight + 6.25 * profile.height - 5 * profile.age + (profile.gender === "female" ? -161 : 5);

  return {
    kcal: round10(bmr * Number(profile.activity)),
    method: useBodyFat ? "katch-mcardle" : "mifflin-st-jeor",
    weightKg: weight,
  };
}

module.exports = { maintenanceFromProfile };
