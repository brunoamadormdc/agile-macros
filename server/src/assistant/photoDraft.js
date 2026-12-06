// Refeição a partir de uma FOTO (MCP). A imagem fica com o modelo do cliente (ChatGPT, Claude):
// o MacroWeek nunca a recebe. O modelo identifica os alimentos e estima as porções em gramas; aqui
// cada alimento é resolvido no banco (os números vêm do banco, não do palpite do modelo) e vira UM
// rascunho com a faixa de calorias da incerteza das porções. Nada é gravado sem confirm_draft.

const FoodItem = require("../models/FoodItem");
const { buildSearchPipeline, matchQuality } = require("../utils/foodSearch");
const { createDraft, ToolError } = require("./drafts");

const MAX_ITEMS = 15;
// Margem padrão quando o modelo não informa a faixa: erro típico de porção estimada por foto.
const DEFAULT_MARGIN = { low: 0.4, medium: 0.25, high: 0.15 };
const round1 = (value) => Math.round(value * 10) / 10;
const round0 = (value) => Math.round(value);

const candidateView = (food, query) => ({
  food_id: String(food._id),
  name: food.name,
  brand: food.brand || null,
  source: food.source,
  unit: food.unit || "g",
  match_quality: matchQuality(food, query),
  per_100: { kcal: round1(food.calories), protein_g: round1(food.protein), carbs_g: round1(food.carbs), fat_g: round1(food.fat) },
});

// Resolve um item da foto: food_id dado, busca única/exata no banco ou estimativa enviada.
async function resolveItem(userId, item) {
  const grams = item.grams;
  if (item.food_id) {
    return { kind: "food", input: { meal: item.meal, food_id: item.food_id, quantity: grams, unit: item.unit || "g", photo: true } };
  }
  const query = item.query || item.name;
  const pipeline = buildSearchPipeline(query, 5, { userId });
  const found = pipeline ? await FoodItem.aggregate(pipeline) : [];
  const unitOk = (food) => !item.unit || (food.unit || "g") === item.unit;
  const usable = found.filter(unitOk);
  if (usable.length && (usable.length === 1 || matchQuality(usable[0], query) === "exact")) {
    const food = usable[0];
    return { kind: "food", input: { meal: item.meal, food_id: String(food._id), quantity: grams, unit: food.unit || "g", photo: true } };
  }
  if (item.estimate) {
    const { kcal, protein_g, carbs_g, fat_g, alcohol_g } = item.estimate;
    return {
      kind: "estimate",
      input: { meal: item.meal, label: item.name, quantity: grams, unit: item.unit || "g", kcal, protein_g, carbs_g, fat_g, ...(alcohol_g > 0 && { alcohol_g }), photo: true },
    };
  }
  return {
    kind: "unresolved",
    unresolved: {
      name: item.name,
      reason: usable.length ? "ambiguous" : "not_found",
      candidates: usable.slice(0, 4).map((food) => candidateView(food, query)),
      how_to_fix: usable.length
        ? "Escolha um candidato e reenvie o item com food_id (o mesmo grams)."
        : "Reenvie o item com `estimate` { kcal, protein_g, carbs_g, fat_g } TOTAIS da porção (padrão), ou com um food_id de search_food. Só use propose_food se o usuário pedir para cadastrar o alimento na base.",
    },
  };
}

async function createPhotoDraft(ctx, args) {
  if (args.items.length > MAX_ITEMS) throw new ToolError(`No máximo ${MAX_ITEMS} itens por foto.`);
  const resolved = [];
  for (const [index, item] of args.items.entries()) {
    resolved.push({ item, index, ...(await resolveItem(ctx.userId, { ...item, meal: args.meal })) });
  }

  const unresolved = resolved.filter((r) => r.kind === "unresolved");
  if (unresolved.length) {
    return {
      status: "needs_input",
      message: `${unresolved.length} de ${resolved.length} itens precisam de ajuda antes do rascunho. Nenhum rascunho foi criado.`,
      unresolved: unresolved.map((r) => ({ index: r.index, ...r.unresolved })),
      resolved: resolved.filter((r) => r.kind !== "unresolved").map((r) => ({ index: r.index, name: r.item.name, how: r.kind === "food" ? "banco" : "estimativa" })),
      next: "Reenvie create_photo_draft com TODOS os itens (os já resolvidos podem ir como estão), corrigindo só os listados em unresolved.",
    };
  }

  const draft = await createDraft(ctx, { date: args.date, items: resolved.map((r) => r.input) });

  // Faixa de calorias: kcal por grama do item × faixa de gramas (informada ou pela confiança).
  let totalLow = 0;
  let totalHigh = 0;
  const lines = resolved.map((r, i) => {
    const drafted = draft.items[i];
    const grams = r.item.grams;
    const margin = DEFAULT_MARGIN[r.item.confidence || "medium"];
    const low = r.item.grams_low ?? grams * (1 - margin);
    const high = r.item.grams_high ?? grams * (1 + margin);
    const kcalLow = drafted.kcal * (Math.min(low, grams) / grams);
    const kcalHigh = drafted.kcal * (Math.max(high, grams) / grams);
    totalLow += kcalLow;
    totalHigh += kcalHigh;
    return {
      name: r.item.name,
      matched: drafted.label,
      how: r.kind === "food" ? "banco de alimentos" : "estimativa enviada",
      grams,
      grams_range: [round0(Math.min(low, grams)), round0(Math.max(high, grams))],
      confidence: r.item.confidence || "medium",
      kcal: drafted.kcal,
      kcal_range: [round0(kcalLow), round0(kcalHigh)],
    };
  });

  const central = draft.items.reduce((sum, item) => sum + item.kcal, 0);
  return {
    ...draft,
    photo_estimate: {
      total_kcal: round0(central),
      total_kcal_range: [round0(totalLow), round0(totalHigh)],
      items: lines,
      disclaimer: "Porções estimadas a partir de uma foto costumam errar 20% a 40% nas calorias; as faixas mostram isso. Os valores por 100 g vêm do banco de alimentos.",
      ask_user: "Mostre cada item com as gramas e a faixa e pergunte se está certo (e se faltou azeite, molho, bebida ou algo fora da foto). Corrija com um novo create_photo_draft ou update_items antes de confirmar.",
    },
  };
}

module.exports = { createPhotoDraft };
