// Catálogo de comida prazerosa (refeição/dia "do lixo") resolvido no banco de alimentos.
//
// Cada entrada aponta para um alimento real do banco (nome exato, TACO) e define a
// "unidade" de porção usada nas sugestões (1 fatia de pizza = 100 g etc.). As calorias
// vêm do banco; `kcalRange` descarta entradas cujos dados do banco fujam do razoável.
// Tudo determinístico: a mesma consulta gera as mesmas sugestões.

const FoodItem = require("../models/FoodItem");
const { buildSearchPipeline, normalizeText } = require("../utils/foodSearch");

const B = "breakfast";
const L = "lunch";
const S = "snack";
const D = "dinner";

// role: main | side | dessert | drink — taste: savory | sweet
const SPECS = [
  // Pratos salgados
  { id: "pizza", label: "pizza", role: "main", taste: "savory", name: /^Pizza$/, unit: "fatia de pizza", plural: "fatias de pizza", unitG: 100, max: 6, meals: [L, D, S], range: [200, 330] },
  { id: "hamburguer", label: "hambúrguer", role: "main", taste: "savory", name: /^Hambúrguer \(sanduíche\)$/, unit: "hambúrguer", plural: "hambúrgueres", unitG: 125, max: 3, meals: [L, D, S], range: [250, 450] },
  { id: "cachorro-quente", label: "cachorro-quente", role: "main", taste: "savory", name: /^Cachorro-quente$/, unit: "cachorro-quente", plural: "cachorros-quentes", unitG: 125, max: 3, meals: [L, D, S], range: [250, 450] },
  { id: "coxinha", label: "coxinha", role: "main", taste: "savory", name: /^Coxinha$/, unit: "coxinha", plural: "coxinhas", unitG: 50, max: 8, meals: [S, L, D], range: [100, 200] },
  { id: "pao-de-queijo", label: "pão de queijo", role: "main", taste: "savory", name: /^Pão de queijo$/, unit: "pão de queijo", plural: "pães de queijo", unitG: 20, max: 12, meals: [B, S], range: [50, 100] },
  { id: "lasanha", label: "lasanha", role: "main", taste: "savory", name: /^Lasanha, carne, caseira$/, unit: "pedaço de lasanha", plural: "pedaços de lasanha", unitG: 150, max: 3, meals: [L, D], range: [200, 350] },
  { id: "feijoada", label: "feijoada", role: "main", taste: "savory", name: /^Feijoada$/, unit: "concha de feijoada", plural: "conchas de feijoada", unitG: 225, max: 3, meals: [L, D], range: [200, 320] },
  { id: "picanha", label: "picanha", role: "main", taste: "savory", name: /^Picanha\s+Assado\(a\)$/, unit: "porção de picanha (150 g)", plural: "porções de picanha (150 g)", unitG: 150, max: 3, meals: [L, D], range: [250, 450] },
  { id: "costela", label: "costela", role: "main", taste: "savory", name: /^Costela$/, unit: "porção de costela (150 g)", plural: "porções de costela (150 g)", unitG: 150, max: 2, meals: [L, D], range: [450, 650] },
  { id: "strogonoff", label: "strogonoff", role: "main", taste: "savory", name: /^Strogonoff$/, unit: "concha de strogonoff", plural: "conchas de strogonoff", unitG: 170, max: 3, meals: [L, D], range: [200, 320] },
  { id: "risoto", label: "risoto", role: "main", taste: "savory", name: /^Risoto$/, unit: "porção de risoto", plural: "porções de risoto", unitG: 250, max: 2, meals: [L, D], range: [220, 340] },
  { id: "nuggets", label: "nuggets de frango", role: "main", taste: "savory", name: /^Nuggets de frango Frito\(a\)$/, unit: "nugget", plural: "nuggets", unitG: 23, max: 14, meals: [L, D, S], range: [45, 85] },
  // Acompanhamentos
  { id: "batata-frita", label: "batata frita", role: "side", taste: "savory", name: /^Batata, inglesa, frita$/, unit: "porção de batata frita", plural: "porções de batata frita", unitG: 100, max: 3, meals: [L, D, S], range: [200, 340] },
  { id: "pao-de-alho", label: "pão de alho", role: "side", taste: "savory", name: /^Pão De Alho Nfs$/, unit: "pão de alho", plural: "pães de alho", unitG: 50, max: 4, meals: [L, D], range: [130, 220] },
  // Doces que valem como refeição/lanche
  { id: "acai", label: "açaí", role: "main", taste: "sweet", name: /^Açaí$/, unit: "copo de açaí", plural: "copos de açaí", unitG: 187, max: 2, meals: [B, S, L, D], range: [350, 650] },
  { id: "milk-shake", label: "milk shake", role: "main", taste: "sweet", name: /^Milk shake$/, unit: "copo de milk shake", plural: "copos de milk shake", unitG: 240, max: 2, meals: [B, S, L, D], range: [300, 450] },
  { id: "bolo-de-chocolate", label: "bolo de chocolate", role: "main", taste: "sweet", name: /^Bolo de chocolate$/, unit: "fatia de bolo de chocolate", plural: "fatias de bolo de chocolate", unitG: 60, max: 4, meals: [B, S], range: [180, 270] },
  { id: "donut", label: "donut", role: "main", taste: "sweet", name: /^Donut, polvilhado/, unit: "donut", plural: "donuts", unitG: 60, max: 4, meals: [B, S], range: [180, 270] },
  { id: "cheesecake", label: "cheesecake", role: "main", taste: "sweet", name: /^Cheesecake preparado a partir do tipo Mi/, unit: "fatia de cheesecake", plural: "fatias de cheesecake", unitG: 110, max: 3, meals: [S, D, L], range: [250, 380] },
  { id: "torta-de-limao", label: "torta de limão", role: "main", taste: "sweet", name: /^Torta de limão e merengue preparada a pa/, unit: "fatia de torta de limão", plural: "fatias de torta de limão", unitG: 110, max: 3, meals: [S, D, L], range: [250, 380] },
  // Sobremesas
  { id: "brigadeiro", label: "brigadeiro", role: "dessert", taste: "sweet", name: /^Brigadeiro$/, unit: "brigadeiro", plural: "brigadeiros", unitG: 15, max: 10, meals: [S, D, L, B], range: [35, 70] },
  { id: "chocolate", label: "chocolate", role: "dessert", taste: "sweet", name: /^Chocolate$/, unit: "porção de chocolate (40 g)", plural: "porções de chocolate (40 g)", unitG: 40, max: 4, meals: [S, D, L], range: [150, 260] },
  { id: "pudim", label: "pudim", role: "dessert", taste: "sweet", name: /^pudim$/, unit: "fatia de pudim", plural: "fatias de pudim", unitG: 120, max: 2, meals: [S, D, L], range: [150, 270] },
  { id: "pacoca", label: "paçoca", role: "dessert", taste: "sweet", name: /^Paçoca$/, unit: "paçoca", plural: "paçocas", unitG: 30, max: 5, meals: [S, D, L, B], range: [100, 180] },
  { id: "sorvete", label: "sorvete", role: "dessert", taste: "sweet", name: /^Sorvete, sabor baunilha, gordura nor/, unit: "bola de sorvete", plural: "bolas de sorvete", unitG: 60, max: 5, meals: [S, D, L], range: [80, 160] },
  // Bebidas
  { id: "refrigerante", label: "refrigerante", role: "drink", taste: "savory", name: /^Refrigerante, tipo cola$/, unit: "lata de refrigerante (350 ml)", plural: "latas de refrigerante (350 ml)", unitG: 350, max: 3, meals: [L, D, S], range: [90, 170] },
  { id: "cerveja", label: "cerveja", role: "drink", taste: "savory", name: /^Cerveja$/, unit: "lata de cerveja (350 ml)", plural: "latas de cerveja (350 ml)", unitG: 350, max: 4, meals: [L, D, S], range: [110, 200] },
  { id: "vinho", label: "vinho", role: "drink", taste: "savory", name: /^Vinho$/, unit: "taça de vinho (150 ml)", plural: "taças de vinho (150 ml)", unitG: 150, max: 3, meals: [D, L], range: [90, 170] },
  { id: "caipirinha", label: "caipirinha", role: "drink", taste: "savory", name: /^Caipirinha$/, unit: "caipirinha (200 ml)", plural: "caipirinhas (200 ml)", unitG: 200, max: 2, meals: [D, L, S], range: [200, 360] },
];

let cache = null;

// Resolve as entradas no banco (uma vez por processo). Entradas sem alimento ou com
// calorias fora da faixa esperada ficam de fora.
async function loadCatalog() {
  if (cache) return cache;
  const foods = await FoodItem.find({ source: "TACO", name: { $in: SPECS.map((spec) => spec.name) } }).lean();
  const resolved = [];
  for (const spec of SPECS) {
    const food = foods.find((item) => spec.name.test(item.name));
    if (!food) continue;
    const kcalPerUnit = (food.calories * spec.unitG) / (food.portion || 100);
    if (kcalPerUnit < spec.range[0] || kcalPerUnit > spec.range[1]) continue;
    const per = (value) => (value * spec.unitG) / (food.portion || 100);
    resolved.push({
      ...spec,
      foodId: String(food._id),
      foodName: food.name,
      baseUnit: food.unit || "g",
      perUnit: { kcal: kcalPerUnit, protein_g: per(food.protein), carbs_g: per(food.carbs), fat_g: per(food.fat) },
    });
  }
  cache = resolved;
  return cache;
}

const plural = (entry, qty) => (qty === 1 ? entry.unit : entry.plural);
const round0 = (value) => Math.round(value);

// Item de rascunho: quantidade em g/ml (a conta nutricional é do servidor).
function toItem(entry, qty, meal) {
  return { meal, food_id: entry.foodId, quantity: entry.unitG * qty, unit: entry.baseUnit };
}

function line(entry, qty) {
  return {
    id: entry.id || entry.foodId,
    food_id: entry.foodId,
    name: entry.label,
    quantity: qty,
    unit: plural(entry, qty),
    display: `${qty} ${plural(entry, qty)}`,
    grams_or_ml: entry.unitG * qty,
    kcal: round0(entry.perUnit.kcal * qty),
    protein_g: Math.round(entry.perUnit.protein_g * qty * 10) / 10,
    carbs_g: Math.round(entry.perUnit.carbs_g * qty * 10) / 10,
    fat_g: Math.round(entry.perUnit.fat_g * qty * 10) / 10,
  };
}

const bestQty = (entry, kcal) => Math.max(1, Math.min(entry.max, Math.round(kcal / entry.perUnit.kcal)));

function finalizeCombo(parts, meal, targetKcal) {
  const lines = parts.map(({ entry, qty }) => line(entry, qty));
  const total = lines.reduce((sum, item) => sum + item.kcal, 0);
  return {
    items: parts.map(({ entry, qty }) => toItem(entry, qty, meal)),
    lines,
    total_kcal: total,
    diff_vs_target_pct: targetKcal ? Math.round(((total - targetKcal) / targetKcal) * 100) : null,
    protein_g: Math.round(lines.reduce((sum, item) => sum + item.protein_g, 0)),
    carbs_g: Math.round(lines.reduce((sum, item) => sum + item.carbs_g, 0)),
    fat_g: Math.round(lines.reduce((sum, item) => sum + item.fat_g, 0)),
  };
}

// Combinações para uma refeição de ~targetKcal. taste: savory | sweet | mixed.
// Cada variante usa um prato principal diferente; sobra de calorias vira acompanhamento,
// sobremesa e bebida conforme o gosto.
function buildCombos(catalog, { targetKcal, meal, taste = "mixed", count = 3, avoidIds = [] }) {
  const fits = (entry) => entry.meals.includes(meal);
  // Misto: prato salgado + sobremesa; em café da manhã e lanche, os doces também valem como prato principal.
  const mainOk = (entry) => (taste === "mixed" ? entry.taste === "savory" || meal === B || meal === S : entry.taste === taste);
  let mains = catalog.filter((entry) => entry.role === "main" && fits(entry) && mainOk(entry));
  if (!mains.length) mains = catalog.filter((entry) => entry.role === "main" && fits(entry));
  const sides = catalog.filter((entry) => entry.role === "side" && fits(entry));
  const desserts = catalog.filter((entry) => entry.role === "dessert" && fits(entry));
  const drinks = catalog.filter((entry) => entry.role === "drink" && fits(entry));
  const mainShare = taste === "sweet" ? 0.7 : taste === "mixed" ? 0.55 : 0.62;

  const combos = [];
  const ordered = [...mains].sort((a, b) => a.id.localeCompare(b.id));
  for (let index = 0; index < ordered.length && combos.length < count; index += 1) {
    // rotaciona o ponto de partida para variar o prato de uma refeição para a outra
    const main = ordered[(index + avoidIds.length) % ordered.length];
    if (avoidIds.includes(main.id) && ordered.length > avoidIds.length) continue;
    const parts = [{ entry: main, qty: bestQty(main, targetKcal * mainShare) }];
    let left = targetKcal - parts[0].entry.perUnit.kcal * parts[0].qty;

    if (taste !== "sweet" && sides.length && left > 150) {
      const side = sides[(index + 1) % sides.length];
      const qty = Math.min(side.max, Math.max(0, Math.round((left * 0.5) / side.perUnit.kcal)));
      if (qty > 0) {
        parts.push({ entry: side, qty });
        left -= side.perUnit.kcal * qty;
      }
    }
    if (taste !== "savory" && desserts.length && left > 80) {
      const dessert = desserts[(index + 1) % desserts.length];
      const qty = Math.min(dessert.max, Math.max(1, Math.round((taste === "sweet" ? left * 0.7 : left * 0.6) / dessert.perUnit.kcal)));
      parts.push({ entry: dessert, qty });
      left -= dessert.perUnit.kcal * qty;
    }
    if (drinks.length && left > 90) {
      const drink = drinks.find((entry) => entry.id === "refrigerante") || drinks[0];
      const qty = Math.min(drink.max, Math.max(0, Math.round(left / drink.perUnit.kcal)));
      if (qty > 0) parts.push({ entry: drink, qty });
    }
    combos.push(finalizeCombo(parts, meal, targetKcal));
  }
  return combos;
}

// Pedidos livres do usuário ("pizza", "sorvete"): casa com o catálogo e, se não achar,
// com o banco. Divide o alvo igualmente entre os pedidos.
async function sizeWishes(catalog, { wishes, targetKcal, meal }) {
  const share = targetKcal / wishes.length;
  const sized = [];
  const notFound = [];
  for (const wish of wishes) {
    const key = normalizeText(wish);
    const hit = catalog.find((entry) => normalizeText(entry.label).includes(key) || key.includes(normalizeText(entry.label)));
    if (hit) {
      sized.push({ entry: hit, qty: bestQty(hit, share) });
      continue;
    }
    // Fora do catálogo: primeiro alimento genérico do banco, porção de 100 g ou a primeira medida caseira.
    const [food] = (await FoodItem.aggregate(buildSearchPipeline(wish, 5))).filter((item) => item.source === "TACO" && item.calories > 0);
    if (!food) {
      notFound.push(wish);
      continue;
    }
    const measure = (food.measures || [])[0];
    const unitG = measure ? measure.amount : 100;
    const entry = {
      foodId: String(food._id),
      label: food.name,
      id: `wish:${food._id}`,
      unit: measure ? `${measure.label} de ${food.name}` : `porção de 100 g de ${food.name}`,
      plural: measure ? `${measure.label}s de ${food.name}` : `porções de 100 g de ${food.name}`,
      unitG,
      baseUnit: food.unit || "g",
      max: 12,
      perUnit: {
        kcal: (food.calories * unitG) / (food.portion || 100),
        protein_g: (food.protein * unitG) / (food.portion || 100),
        carbs_g: (food.carbs * unitG) / (food.portion || 100),
        fat_g: (food.fat * unitG) / (food.portion || 100),
      },
    };
    sized.push({ entry, qty: bestQty(entry, share) });
  }
  if (!sized.length) return { combo: null, notFound };
  return { combo: finalizeCombo(sized, meal, targetKcal), notFound };
}

module.exports = { loadCatalog, buildCombos, sizeWishes, SPECS };
