// Estimativa de gasto calórico diário (TDEE) e meta por objetivo.
// Mifflin-St Jeor para a taxa metabólica basal, multiplicada pelo nível de atividade.

export const GOALS = {
  lose: { label: 'Perder peso', hint: '−15% das calorias de manutenção', factor: 0.85 },
  maintain: { label: 'Manter o peso', hint: 'Calorias de manutenção', factor: 1 },
  gain: { label: 'Ganhar massa', hint: '+10% das calorias de manutenção', factor: 1.1 },
};

export const ACTIVITY_LEVELS = [
  { value: 1.2, label: 'Pouco ativo', hint: 'Quase sem exercício' },
  { value: 1.375, label: 'Leve', hint: 'Exercício 1 a 3 dias por semana' },
  { value: 1.55, label: 'Moderado', hint: 'Exercício 3 a 5 dias por semana' },
  { value: 1.725, label: 'Intenso', hint: 'Exercício 6 a 7 dias por semana' },
];

export function calculateDailyTarget({ gender, age, weight, height, activity, goal }) {
  if (!age || !weight || !height) return 0;
  const sexOffset = gender === 'female' ? -161 : 5;
  const bmr = 10 * weight + 6.25 * height - 5 * age + sexOffset;
  const maintenance = bmr * Number(activity);
  const factor = GOALS[goal]?.factor ?? 1;
  // arredonda para múltiplos de 10 kcal: precisão acima disso seria falsa
  return Math.round((maintenance * factor) / 10) * 10;
}
