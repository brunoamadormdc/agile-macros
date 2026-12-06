// Busca de alimentos: normalização de texto e montagem da consulta.
//
// Cada FoodItem guarda `searchKey` (nome normalizado) e `searchTokens` (palavras
// do nome e da marca, normalizadas). A consulta exige que todas as palavras
// digitadas sejam prefixo de alguma palavra do alimento, o que usa o índice
// multikey de `searchTokens` e ignora acentos e maiúsculas.

// Fontes de alimentos genéricos: aparecem antes de produtos de marca.
const GENERIC_SOURCES = ["TACO"];

// Alimentos criados por usuários ou propostos por IA: só aparecem para os demais depois de aprovados.
const USER_SOURCES = ["ai_mcp", "label", "manual"];

// Filtro Mongo do que um usuário pode ver: fontes confiáveis (qualquer fonte fora de USER_SOURCES),
// itens aprovados e os criados por ele mesmo; rejeitados nunca.
function visibleFoodFilter(userId) {
  const mine = userId ? [{ createdBy: String(userId) }, { proposedBy: String(userId) }] : [];
  return {
    review: { $ne: "rejected" },
    $or: [{ source: { $nin: USER_SOURCES } }, { review: "approved" }, ...mine],
  };
}

const SEARCH_LIMIT = 40;

// Quão perto o nome está do que foi buscado: exact, prefix (começa com a busca) ou partial.
function matchQuality(food, query) {
  const key = normalizeText(query);
  const name = normalizeText(food.name);
  const full = normalizeText(`${food.name} ${food.brand || ""}`);
  if (name === key || full === key) return "exact";
  return name.startsWith(key) ? "prefix" : "partial";
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Palavras de uma letra ("e", "c") não ajudam a achar nada e travariam a busca.
function tokenize(value) {
  return normalizeText(value)
    .split(" ")
    .filter((token) => token.length > 1);
}

function buildSearchFields({ name, brand }) {
  return {
    searchKey: normalizeText(name),
    searchTokens: [...new Set(tokenize(`${name} ${brand || ""}`))],
  };
}

// Pipeline de busca: filtra pelo índice e ordena por relevância (ver faixas).
// `options.userId`: quem busca (define o que é visível; sem ele só aparecem fontes confiáveis e aprovados).
function buildSearchPipeline(query, limit = SEARCH_LIMIT, options = {}) {
  const tokens = tokenize(String(query || "").slice(0, 100)).slice(0, 8);
  if (!tokens.length) return null;

  const queryKey = normalizeText(String(query).slice(0, 100));

  return [
    {
      $match: {
        $and: [
          ...tokens.map((token) => ({
            searchTokens: { $regex: `^${escapeRegex(token)}` },
          })),
          visibleFoodFilter(options.userId),
          ...(options.source ? [{ source: options.source }] : []),
        ],
      },
    },
    {
      $addFields: {
        _rank: {
          $switch: {
            branches: [
              { case: { $eq: ["$searchKey", queryKey] }, then: 0 },
              {
                case: {
                  $regexMatch: {
                    input: { $ifNull: ["$searchKey", ""] },
                    regex: `^${escapeRegex(queryKey)}( |$)`,
                  },
                },
                then: 1,
              },
            ],
            default: 2,
          },
        },
        _generic: { $in: ["$source", GENERIC_SOURCES] },
        // Estimativa da IA ainda não revisada: sempre depois dos alimentos verificados.
        _unreviewed: { $and: [{ $eq: ["$source", "ai_mcp"] }, { $ne: ["$review", "approved"] }] },
        _scans: { $ifNull: ["$popularity", 0] },
        _length: { $strLenCP: { $ifNull: ["$searchKey", ""] } },
      },
    },
    // Faixas: genérico (que começa com a busca, ou qualquer um se a busca tem
    // várias palavras) > nome igual > começa com > o resto. Dentro da faixa, mais populares e nomes mais curtos primeiro.
    {
      $addFields: {
        _tier: {
          $switch: {
            branches: [
              { case: "$_unreviewed", then: 4 },
              {
                case: {
                  $and: [
                    "$_generic",
                    tokens.length > 1 ? true : { $lte: ["$_rank", 1] },
                  ],
                },
                then: 0,
              },
              { case: { $eq: ["$_rank", 0] }, then: 1 },
              { case: { $eq: ["$_rank", 1] }, then: 2 },
            ],
            default: 3,
          },
        },
      },
    },
    { $sort: { _tier: 1, _scans: -1, _length: 1, name: 1 } },
    { $limit: limit },
    {
      $project: {
        name: 1,
        brand: 1,
        barcode: 1,
        unit: 1,
        calories: 1,
        protein: 1,
        carbs: 1,
        fat: 1,
        alcohol: 1,
        portion: 1,
        measures: 1,
        source: 1,
        review: 1,
      },
    },
  ];
}

module.exports = {
  GENERIC_SOURCES,
  USER_SOURCES,
  matchQuality,
  visibleFoodFilter,
  buildSearchFields,
  buildSearchPipeline,
  escapeRegex,
  normalizeText,
  tokenize,
};
