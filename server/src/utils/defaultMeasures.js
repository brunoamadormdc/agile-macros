// Medidas caseiras padrão para bebidas que a base traz sem nenhuma (ex.: cerveja da TACO).
// Só para bebidas identificadas pelo nome; valores de embalagens e copos comuns no Brasil.
// São convenções, não dado medido: a resposta de search_food marca `default: true`.

const BEER = /\b(cerveja|chope|chopp)\b/i;
const WINE = /\b(vinho|espumante|champanhe|champagne|sidra)\b/i;
const SPIRIT = /\b(cacha[cç]a|vodka|whisk(?:y|ey)|u[ií]sque|gin|rum|tequila|licor|conhaque|aguardente)\b/i;
const SOFT = /\b(refrigerante|suco|[aá]gua|energ[eé]tico|isot[oô]nico|ch[aá] gelado|guaran[aá])\b/i;

const SETS = {
  beer: [{ label: "copo", amount: 200 }, { label: "lata", amount: 350 }, { label: "long neck", amount: 330 }, { label: "garrafa", amount: 600 }],
  wine: [{ label: "taça", amount: 150 }, { label: "copo", amount: 200 }, { label: "garrafa", amount: 750 }],
  spirit: [{ label: "dose", amount: 50 }],
  soft: [{ label: "copo", amount: 200 }, { label: "lata", amount: 350 }, { label: "garrafa", amount: 600 }],
};

function defaultMeasures(food) {
  if (food.measures?.length) return null;
  const name = `${food.name || ""}`;
  if (BEER.test(name)) return SETS.beer;
  if (WINE.test(name)) return SETS.wine;
  if (SPIRIT.test(name)) return SETS.spirit;
  if (SOFT.test(name)) return SETS.soft;
  return null;
}

// Medidas efetivas de um alimento: as do banco ou, na falta, as padrão da bebida.
const effectiveMeasures = (food) => food.measures?.length ? food.measures : defaultMeasures(food) || [];

module.exports = { defaultMeasures, effectiveMeasures };
