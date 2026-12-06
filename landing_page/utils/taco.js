// Dados da TACO (gerados por scripts/build-taco-data.mjs) e helpers das páginas /tabela-taco.
import data from '~/datasets/taco.json'

export const categories = data.categories
export const foods = data.foods

const bySlug = new Map(foods.map((food) => [food.slug, food]))
export const foodBySlug = (slug) => bySlug.get(slug)

export const categoryOf = (food) => categories[food.cat]

// Texto sem acentos e em minúsculas, para a busca.
export const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1)

export const fmt = (value, max = 1) =>
    value == null ? '—' : Number(value).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: max })

// Valor para uma porção em gramas (os dados são por 100 g).
export const perPortion = (value, grams) => (value == null ? null : (value * grams) / 100)

// Distribuição das calorias entre macros (Atwater: 4/4/9). Retorna percentuais que somam ~100.
export function macroSplit(food) {
    const p = food.p * 4
    const c = food.c * 4
    const f = food.f * 9
    const total = p + c + f
    if (!total) return null
    return { p: Math.round((p / total) * 100), c: Math.round((c / total) * 100), f: Math.round((f / total) * 100) }
}
