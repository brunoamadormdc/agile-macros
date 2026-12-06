// Distribuição de macros por tipo de dieta, a partir da meta de calorias e da proteína já
// calculadas por calculatePlan (utils/tdee.js, espelho do app). A proteína não muda entre as
// dietas (vem do peso ou da massa magra); o que muda é como o resto das calorias se divide entre
// carboidrato e gordura. Específico da calculadora do site: o app usa a distribuição balanceada.

export const DIETS = {
    balanced: { label: 'Balanceada', hint: 'Carboidrato, gordura e proteína em equilíbrio (a mais flexível)' },
    lowcarb: { label: 'Low carb', hint: 'Cerca de 25% das calorias em carboidrato' },
    keto: { label: 'Cetogênica', hint: 'Até 30 g de carboidrato por dia, muita gordura' },
    highcarb: { label: 'High carb', hint: 'Carboidrato alto (60% ou mais), pouca gordura' },
}

const round5 = (value) => Math.round(value / 5) * 5
const pct = (kcal, total) => Math.round((kcal / total) * 100)

export function applyDiet(plan, weight, diet) {
    const target = plan.target
    const protein = plan.macros.protein_g
    const notes = []
    let carbs
    let fat

    if (diet === 'lowcarb') {
        carbs = round5((0.25 * target) / 4)
        fat = round5((target - protein * 4 - carbs * 4) / 9)
    } else if (diet === 'keto') {
        carbs = Math.min(30, round5((0.1 * target) / 4))
        fat = round5((target - protein * 4 - carbs * 4) / 9)
        notes.push('A dieta cetogênica é restritiva e deve ser feita com acompanhamento de nutricionista ou médico. Não é indicada para gestantes, lactantes, quem tem diabetes e usa insulina ou medicamentos, doenças renais, hepáticas ou do pâncreas, nem para quem tem histórico de transtorno alimentar.')
    } else if (diet === 'highcarb') {
        fat = round5(Math.max(0.6 * weight, (0.2 * target) / 9))
        carbs = Math.max(0, round5((target - protein * 4 - fat * 9) / 4))
    } else {
        ;({ carbs_g: carbs, fat_g: fat } = plan.macros)
    }

    fat = Math.max(0, fat)
    const kcal = { p: protein * 4, c: carbs * 4, f: fat * 9 }
    const total = kcal.p + kcal.c + kcal.f || 1
    return {
        macros: { protein_g: protein, carbs_g: carbs, fat_g: fat },
        split: { p: pct(kcal.p, total), c: pct(kcal.c, total), f: pct(kcal.f, total) },
        notes,
    }
}
