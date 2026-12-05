// Meta diária de calorias e macros a partir do perfil da pessoa.
//
// Taxa metabólica basal (TMB):
//  - com gordura corporal informada: Katch-McArdle, 370 + 21,6 × massa magra (kg).
//    Usa a composição corporal, então é mais fiel em quem tem pouca gordura ou muita
//    massa muscular, casos em que as fórmulas por peso erram bastante.
//  - sem ela: Mifflin-St Jeor.
// Gasto de manutenção = TMB × nível de atividade; a meta aplica o objetivo e o ritmo.
//
// São estimativas de ponto de partida: o ajuste fino vem de comparar a média semanal
// de calorias com a variação de peso.

export const GOALS = {
  lose: { label: 'Perder peso', hint: 'Déficit de calorias' },
  maintain: { label: 'Manter o peso', hint: 'Calorias de manutenção' },
  gain: { label: 'Ganhar massa', hint: 'Superávit de calorias' },
};

// Ajuste sobre a manutenção, por ritmo.
export const PACES = {
  lose: [
    { value: 'gentle', label: 'Leve', hint: '−10% · mais fácil de manter', factor: 0.9 },
    { value: 'moderate', label: 'Moderado', hint: '−15% · equilíbrio', factor: 0.85 },
    { value: 'fast', label: 'Rápido', hint: '−20% · exige disciplina', factor: 0.8 },
  ],
  gain: [
    { value: 'gentle', label: 'Leve', hint: '+5% · menos gordura junto', factor: 1.05 },
    { value: 'moderate', label: 'Moderado', hint: '+10% · ganho mais rápido', factor: 1.1 },
  ],
};

export const ACTIVITY_LEVELS = [
  { value: 1.2, label: 'Pouco ativo', hint: 'Quase sem exercício' },
  { value: 1.375, label: 'Leve', hint: 'Exercício 1 a 3 dias por semana' },
  { value: 1.55, label: 'Moderado', hint: 'Exercício 3 a 5 dias por semana' },
  { value: 1.725, label: 'Intenso', hint: 'Exercício 6 a 7 dias por semana' },
  { value: 1.9, label: 'Muito intenso', hint: 'Treino pesado diário ou trabalho físico' },
];

// Faixas de referência de gordura corporal, para quem não sabe o próprio valor.
export const BODY_FAT_REFERENCE = {
  male: [
    { range: '6–13%', label: 'Muito definido' },
    { range: '14–17%', label: 'Atlético' },
    { range: '18–24%', label: 'Médio' },
    { range: '25% ou mais', label: 'Acima da média' },
  ],
  female: [
    { range: '14–20%', label: 'Muito definida' },
    { range: '21–24%', label: 'Atlética' },
    { range: '25–31%', label: 'Média' },
    { range: '32% ou mais', label: 'Acima da média' },
  ],
};

export const BODY_FAT_MIN = 3;
export const BODY_FAT_MAX = 60;

// Mínimo diário de segurança; abaixo disso a meta é elevada a este valor.
const KCAL_FLOOR = { female: 1200, male: 1500 };

// Limite de gordura corporal até o qual aplicamos o protocolo para quem já está magro.
const LEAN_BELOW = { female: 22, male: 14 };

const round = (value, step) => Math.round(value / step) * step;

export function hasValidBodyFat(bodyFat) {
  return Number.isFinite(bodyFat) && bodyFat >= BODY_FAT_MIN && bodyFat <= BODY_FAT_MAX;
}

export function isLean({ gender, bodyFat }) {
  return hasValidBodyFat(bodyFat) && bodyFat < LEAN_BELOW[gender === 'female' ? 'female' : 'male'];
}

// Ritmos permitidos: quem está magro não deve usar déficit agressivo (perde massa magra).
export function paceOptions(profile) {
  const options = PACES[profile.goal] || [];
  return profile.goal === 'lose' && isLean(profile) ? options.filter((pace) => pace.value === 'gentle') : options;
}

export function calculatePlan(profile) {
  const { gender, age, weight, height, activity, goal, bodyFat } = profile;
  if (!age || !weight || !height) return null;

  const sex = gender === 'female' ? 'female' : 'male';
  const useBodyFat = hasValidBodyFat(bodyFat);
  const leanMass = useBodyFat ? weight * (1 - bodyFat / 100) : null;
  const bmr = useBodyFat
    ? 370 + 21.6 * leanMass
    : 10 * weight + 6.25 * height - 5 * age + (sex === 'female' ? -161 : 5);
  const maintenance = bmr * Number(activity);

  const options = paceOptions(profile);
  const pace = options.find((option) => option.value === profile.pace) || options.find((option) => option.value === 'moderate') || options[0];
  const factor = pace ? pace.factor : 1;
  let target = maintenance * factor;

  const notes = [];
  const lean = isLean(profile);
  if (lean && goal === 'lose') {
    notes.push('Com gordura corporal baixa, o déficit é mais suave para preservar massa magra, e a proteína sobe.');
  }
  const floor = KCAL_FLOOR[sex];
  if (target < floor) {
    target = floor;
    notes.push(`Elevamos a meta ao mínimo de segurança de ${floor} kcal por dia.`);
  }
  target = round(target, 10);

  // Macros: proteína por massa magra quando conhecida (por peso total, caso contrário),
  // gordura com piso por kg e carboidrato no que sobra.
  const proteinPerKg = useBodyFat
    ? { lose: lean ? 2.4 : 2.2, maintain: 2.0, gain: 2.0 }[goal] || 2.0
    : { lose: 2.0, maintain: 1.6, gain: 1.8 }[goal] || 1.6;
  const proteinBase = useBodyFat ? leanMass : weight;
  const protein = round(Math.min(proteinPerKg * proteinBase, (0.3 * target) / 4), 5);
  const fat = round(Math.max((0.25 * target) / 9, (lean ? 0.8 : 0.6) * weight), 5);
  const carbs = Math.max(0, round((target - protein * 4 - fat * 9) / 4, 5));

  return {
    method: useBodyFat ? 'katch' : 'mifflin',
    bmr: Math.round(bmr),
    maintenance: round(maintenance, 10),
    target,
    adjustmentPct: Math.round((target / maintenance - 1) * 100),
    lean,
    leanMass: leanMass ? Math.round(leanMass * 10) / 10 : null,
    macros: { protein_g: protein, carbs_g: carbs, fat_g: fat },
    notes,
  };
}
