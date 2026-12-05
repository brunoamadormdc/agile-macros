// Medidas caseiras dos alimentos genéricos (TACO) a partir da Tabela de Medidas
// Referidas do IBGE (src/datasets/ibge-measures.json). O casamento é por nome e
// preparo: "Arroz (polido, parboilizado, agulha, ...)" casa com "ARROZ (POLIDO,
// PARBOILIZADO)", e "Feijão Cozido(a)" só com a linha IBGE de feijão cozido, já
// que o peso de uma colher muda com o preparo.

const { normalizeText } = require("./foodSearch");

const MAX_MEASURES = 5;

// Faixa plausível de peso (g) por medida; fora dela a linha do IBGE é descartada.
const RANGES = {
  "colher de café": [0.5, 6],
  "colher de chá": [1, 12],
  "colher de sobremesa": [3, 22],
  "colher de sopa": [5, 35],
  "colher de servir": [15, 150],
  concha: [50, 350],
  "copo americano": [100, 200],
  copo: [150, 350],
  "copo grande": [200, 500],
  "xícara de chá": [100, 260],
  "xícara de café": [40, 100],
  fatia: [3, 200],
  rodela: [2, 100],
  tigela: [100, 600],
  caneca: [150, 500],
};
const SPOONS = ["colher de café", "colher de chá", "colher de sobremesa", "colher de sopa"];

// Ordem de exibição: a primeira vira o padrão na tela. Contáveis antes de
// colheres; medidas raras no fim (e cortadas pelo limite).
const PRIORITY = [
  "unidade", "unidade média", "unidade pequena", "unidade grande", "fatia", "bife", "filé",
  "pedaço", "colher de sopa", "colher de servir", "copo", "copo americano", "xícara de chá",
  "concha", "porção", "prato raso", "rodela", "metade", "colher de sobremesa", "colher de chá",
  "colher de café", "copo grande", "caneca", "tigela", "prato fundo", "prato de sobremesa",
  "xícara de café", "lata",
];

const PREP_SUFFIX = /^(.*?)\s*\b(cozido|frito|assado|refogado|cru|grelhado)\(a\)(?:\/[\w/-]+)?\s*$/i;

// "Arroz (polido, parboilizado)" -> { head: "arroz", paren: Set(polido, parboilizado) }
function nameParts(name) {
  const head = normalizeText(name.split("(")[0]);
  const inside = [...name.matchAll(/\((.*?)\)/g)].map((match) => match[1]).join(" ");
  return { head, paren: new Set(normalizeText(inside).split(" ").filter(Boolean)) };
}

function isSubset(small, big) {
  return [...small].every((word) => big.has(word));
}

function buildIndex(data) {
  const byKey = new Map();
  for (const group of data.groups) {
    const { head, paren } = nameParts(group.food);
    const key = `${head}|${group.prep}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ paren, measures: group.measures });
  }
  return byKey;
}

// Filtra, ordena e limita as medidas de um grupo do IBGE.
function selectMeasures(measures) {
  let kept = measures.filter((m) => {
    const [min, max] = RANGES[m.label] || [1, 1500];
    return m.amount >= min && m.amount <= max;
  });

  // Colheres maiores precisam pesar mais que as menores; senão são dado ruim.
  const spoons = kept.filter((m) => SPOONS.includes(m.label)).sort((a, b) => SPOONS.indexOf(a.label) - SPOONS.indexOf(b.label));
  const bad = new Set();
  for (let i = 1; i < spoons.length; i += 1) {
    if (spoons[i].amount <= spoons[i - 1].amount) {
      bad.add(spoons[i].label);
      bad.add(spoons[i - 1].label);
    }
  }
  kept = kept.filter((m) => !bad.has(m.label));

  const rank = (label) => {
    const index = PRIORITY.indexOf(label);
    return index === -1 ? PRIORITY.length : index;
  };
  return kept
    .sort((a, b) => rank(a.label) - rank(b.label))
    .slice(0, MAX_MEASURES)
    .map(({ label, amount }) => ({ label, amount }));
}

// Medidas para um nome do catálogo, ou null se o IBGE não tem o alimento.
function measuresFor(name, index) {
  const match = name.trim().match(PREP_SUFFIX);
  const base = match ? match[1] : name;
  const prep = match ? match[2].toLowerCase() : "";
  const { head, paren } = nameParts(base);

  for (const candidate of index.get(`${head}|${prep}`) || []) {
    const compatible =
      (!candidate.paren.size && !paren.size) ||
      (candidate.paren.size && paren.size && (isSubset(candidate.paren, paren) || isSubset(paren, candidate.paren)));
    if (!compatible) continue;
    const measures = selectMeasures(candidate.measures);
    if (measures.length) return measures;
  }
  return null;
}

module.exports = { buildIndex, measuresFor, selectMeasures };
