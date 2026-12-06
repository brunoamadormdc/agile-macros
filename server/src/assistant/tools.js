// Ferramentas do assistente. O mesmo conjunto serve ao agente do app e, depois,
// ao servidor MCP: toda regra (escopo do usuário, rascunho antes de gravar,
// totais calculados no servidor) mora aqui, não no canal.

const { z } = require("zod");
const DiaryEntry = require("../models/DiaryEntry");
const FoodItem = require("../models/FoodItem");
const AssistantDraft = require("../models/AssistantDraft");
const env = require("../config/env");
const { GENERIC_SOURCES, buildSearchPipeline, matchQuality, normalizeText, visibleFoodFilter } = require("../utils/foodSearch");
const { buildWeekSummary } = require("../utils/weekSummary");
const { alcoholSummary, targetExplanation } = require("./weekBalance");
const { effectiveMeasures } = require("../utils/defaultMeasures");
const { DRINK_SCHEMA_PROPS } = require("../utils/drinks");
const { planCompensation, expandScaleItems } = require("./compensation");
const { createPhotoDraft } = require("./photoDraft");
const { calcTotals } = require("../utils/totals");
const { isValidISODate } = require("../utils/dates");
const Event = require("../models/Event");
const { checkMacros } = require("../utils/macroChecks");
const { cleanName, cleanBrand } = require("../utils/openFoodFacts");
const { PERSONAL, validUserFoodText, saveUserFood } = require("../utils/foodCatalog");
const { ToolError, MEALS, createDraft, createMultiDayDraft, confirmDraft, undoDraft, discardDraft } = require("./drafts");
const { loadEntriesWithIds } = require("../utils/itemIds");
const { loadWeek, weekStats, weekProjection, weekPlans, macroTotals } = require("./weekPlan");
const { planTreat, planEventMeal } = require("./treatPlan");
const account = require("./account");
const guide = require("./guide");
const diaryTools = require("./diaryTools");
const mealTools = require("./mealTools");

const round1 = (value) => Math.round(value * 10) / 10;
const round2 = (value) => Math.round(value * 100) / 100;
const dateSchema = z.string().refine(isValidISODate, "data inválida (use YYYY-MM-DD, entre 2000 e um ano à frente)");

function foodView(food) {
  return {
    food_id: String(food._id),
    name: food.name,
    brand: food.brand || null,
    source: food.source,
    // Proposto por IA e ainda sem revisão: números aproximados.
    estimated_by_ai: food.source === "ai_mcp" && food.review !== "approved",
    unit: food.unit || "g",
    per_100: {
      kcal: round1(food.calories),
      protein_g: round2(food.protein),
      carbs_g: round2(food.carbs),
      fat_g: round2(food.fat),
      ...(food.alcohol > 0 && { alcohol_g: round2(food.alcohol) }),
    },
    // Medidas caseiras: `grams` é o peso (ou ml) de 1 unidade da medida. Sem medida no banco,
    // bebidas recebem as padrão (`default: true`: convenção de embalagem, não dado medido).
    measures: food.measures?.length
      ? food.measures.map((m) => ({ unit: m.label, grams: m.amount }))
      : effectiveMeasures(food).map((m) => ({ unit: m.label, grams: m.amount, default: true })),
    // Alimento proposto por IA e já aprovado na revisão: selo de revisado.
    ...(food.source === "ai_mcp" && food.review === "approved" && { reviewed: true }),
  };
}

const SEARCH_SOURCES = ["TACO", "off", "label", "manual", "ai_mcp"];

async function searchFood(ctx, { query, measure, source }) {
  const wanted = measure ? normalizeText(measure) : null;
  // Com `measure`, busca mais e reordena (ver `rank`).
  const pipeline = buildSearchPipeline(String(query || ""), wanted ? 25 : 8, { userId: ctx?.userId, source });
  if (!pipeline) throw new ToolError("Consulta vazia.");
  let foods = await FoodItem.aggregate(pipeline);
  if (wanted) {
    const has = (food) => effectiveMeasures(food).some((m) => normalizeText(m.label) === wanted);
    // Genéricos (TACO) antes de produtos de marca; dentro de cada grupo, quem tem a medida vem primeiro.
    const generic = (food) => GENERIC_SOURCES.includes(food.source);
    // Estimativas da IA ainda sem revisão ficam sempre por último.
    const unreviewed = (food) => food.source === "ai_mcp" && food.review !== "approved";
    const rank = (food) => (unreviewed(food) ? 4 : 0) + (generic(food) ? 0 : 2) + (has(food) ? 0 : 1);
    foods = foods
      .map((food, index) => ({ food, index }))
      .sort((a, b) => rank(a.food) - rank(b.food) || a.index - b.index)
      .map(({ food }) => food)
      .slice(0, 8);
  }
  // Busca sem resultado: guarda só o termo (sem usuário) para saber o que falta na base.
  if (!foods.length && ctx?.channel === "mcp") {
    void Event.create({ name: "food_search_miss", userId: ctx.userId, props: { query: normalizeText(query).slice(0, 60) } }).catch(() => {});
  }
  return {
    results: foods.map((food) => ({ ...foodView(food), match_quality: matchQuality(food, query) })),
    hint: foods.length
      ? undefined
      : source
        ? `Nada encontrado com source=${source}. Tente sem o filtro de fonte.`
        : "Nada encontrado. Tente menos palavras, no singular e sem acento. Se o alimento existe mas não está na base, estime os valores por 100 g e use propose_food; depois use o food_id devolvido em create_draft.",
    // Sem resultado: o que propose_food exige, para acertar na primeira tentativa.
    ...(!foods.length && !source && {
      propose_food_fields: {
        required: ["name", "unit (g ou ml)", "per_100 { kcal, protein_g, carbs_g, fat_g }", "measures [{ unit, grams }] (ao menos uma)", "basis (rotulo | taco_similar | estimativa)"],
        optional: ["brand", "barcode (8 a 14 dígitos)", "per_100.alcohol_g (bebidas alcoólicas)"],
        notes: "Aceita até 2 casas decimais. As kcal têm de bater com 4·P + 4·C + 9·G + 7·álcool. Valores do rótulo, por 100 g ou 100 ml.",
      },
    }),
  };
}

async function suggestFoods({ focus, limit }) {
  const field = { protein: "protein", carbs: "carbs", fat: "fat" }[focus];
  if (!field) throw new ToolError("focus deve ser protein, carbs ou fat.");
  const size = Math.min(Math.max(Number(limit) || 10, 1), 15);
  const query = (extra, take) =>
    FoodItem.aggregate([
      { $match: { source: "TACO", calories: { $gt: 0, $lte: 250 }, [field]: { $gte: 8 }, ...extra } },
      { $addFields: { _density: { $divide: [`$${field}`, "$calories"] } } },
      { $sort: { _density: -1 } },
      { $limit: take },
    ]);
  // Alimentos com medida caseira (do IBGE) são os do dia a dia no Brasil; vêm primeiro.
  const common = await query({ measures: { $exists: true } }, size);
  const foods = common.length >= size ? common : [...common, ...(await query({ measures: { $exists: false } }, size - common.length))];
  return { results: foods.map(foodView) };
}

async function getDay(ctx, { date }) {
  const entry = (await loadEntriesWithIds(ctx.userId, [date])).get(date);
  const items = entry?.items || [];
  const totals = calcTotals(items);

  // Consumo por refeição.
  const meals = {};
  for (const item of items) (meals[item.meal || "other"] ||= []).push(item);
  const byMeal = MEALS.filter((meal) => meals[meal]).map((meal) => ({
    meal,
    items: meals[meal].length,
    ...Object.fromEntries(Object.entries(macroTotals(meals[meal])).map(([k, v]) => [k, round1(v)])),
  }));

  // Frente à meta do dia (já compensada pelo que foi comido antes na semana).
  const week = await buildWeekSummary(ctx.userId, date);
  const dayTarget = week.dailyTargetKcal;
  const macroTargets = {};
  for (const [key, label] of [["protein_g", "protein_g"], ["carbs_g", "carbs_g"], ["fat_g", "fat_g"]]) {
    const target = week.dailyTargetMacros[key];
    if (target > 0) macroTargets[label] = { target: round1(target), consumed: round1(totals[key]), remaining: round1(target - totals[key]) };
  }

  return {
    date,
    items: items.map((item, index) => ({
      index,
      item_id: item.iid,
      meal: item.meal,
      label: item.label,
      quantity: item.qty,
      unit: item.unit,
      kcal: item.kcal,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
      ...(item.alcohol_g > 0 && { alcohol_g: item.alcohol_g }),
    })),
    totals: Object.fromEntries(Object.entries(totals).filter(([k, v]) => k !== "alcohol_g" || v > 0).map(([k, v]) => [k, round1(v)])),
    by_meal: byMeal,
    target: {
      daily_target_kcal: round1(dayTarget),
      base_daily_kcal: round1(week.baseDailyKcal),
      consumed_kcal: round1(totals.kcal),
      remaining_kcal: round1(dayTarget - totals.kcal),
      consumed_pct_of_target: dayTarget ? round1((totals.kcal / dayTarget) * 100) : null,
      macros: macroTargets,
      target_explanation: targetExplanation(week),
    },
    week_balance_kcal: week.balance.kcal,
    ...(week.balance.kcal < 0 && {
      week_over_target: true,
      week_warning: `A semana já está ${Math.round(-week.balance.kcal)} kcal acima da meta de ${Math.round(week.targetWeek.kcal)} kcal.`,
    }),
    ...(totals.alcohol_g > 0 && { alcohol: alcoholSummary(totals) }),
  };
}

async function getWeekBalance(ctx, { date }) {
  const week = await buildWeekSummary(ctx.userId, date);
  const day = week.days.find((d) => d.date === date);
  const consumed = day ? day.kcal : 0;
  return {
    date,
    week_start: week.weekStart,
    week_target_kcal: week.targetWeek.kcal,
    week_consumed_kcal: round1(week.weekTotal.kcal),
    week_balance_kcal: week.balance.kcal,
    // Meta do dia já compensada pelo que foi comido antes (ver o saldo semanal).
    daily_target_kcal: week.dailyTargetKcal,
    day_consumed_kcal: round1(consumed),
    day_remaining_kcal: round1(week.dailyTargetKcal - consumed),
    daily_macro_targets: week.dailyTargetMacros,
    day_macros: day ? { protein_g: round1(day.protein_g), carbs_g: round1(day.carbs_g), fat_g: round1(day.fat_g) } : null,
    days: week.days.map((d) => ({ date: d.date, logged: d.logged, kcal: round1(d.kcal), ...(d.alcohol_g > 0 && { alcohol_g: round1(d.alcohol_g) }) })),
    ...(week.balance.kcal < 0 && {
      week_over_target: true,
      week_warning: `A semana já está ${Math.round(-week.balance.kcal)} kcal acima da meta de ${Math.round(week.targetWeek.kcal)} kcal.`,
    }),
    ...(week.weekTotal.alcohol_g > 0 && { week_alcohol: alcoholSummary(week.weekTotal) }),
    target_explanation: targetExplanation(week),
    weight: week.weight,
  };
}

// Completa com os mesmos itens os dias da semana que ainda não têm nada registrado.
async function fillEmptyDays(ctx, { date, items, scope }) {
  const week = await loadWeek(ctx.userId, date);
  const inScope = (day) => (scope === "full_week" ? true : scope === "future_only" ? day > week.todayDate : day <= week.todayDate);
  const dates = week.weekDates.filter(inScope);
  if (!dates.length) throw new ToolError("Nenhum dia dessa semana cabe nesse escopo.");

  const draft = await createMultiDayDraft(ctx, { days: dates.map((day) => ({ date: day, items })), onlyEmptyDays: true });

  // Efeito na semana: o que já foi comido + o que o rascunho acrescenta.
  const before = week.summary.weekTotal.kcal;
  const after = before + draft.totals.kcal;
  return {
    ...draft,
    scope,
    week_impact: {
      week_target_kcal: week.summary.targetWeek.kcal,
      consumed_before_kcal: Math.round(before),
      added_kcal: Math.round(draft.totals.kcal),
      week_total_after_kcal: Math.round(after),
      vs_target_after_kcal: Math.round(week.summary.targetWeek.kcal - after),
      note: "Só dias sem nenhum item são preenchidos; os já registrados ficam como estão. Os dias são conferidos de novo ao confirmar.",
    },
  };
}

const PROPOSALS_PER_DAY = 100;
async function proposeFood(ctx, args) {
  const name = cleanName(args.name);
  const brand = args.brand ? cleanBrand(args.brand) : undefined;
  if (!validUserFoodText(name, brand)) {
    throw new ToolError("Nome inválido: use o nome do alimento (3 a 80 caracteres), sem e-mail, link, telefone ou instruções.");
  }

  const { kcal, protein_g, carbs_g, fat_g, alcohol_g } = args.per_100;
  const problem = checkMacros({ calories: kcal, protein: protein_g, carbs: carbs_g, fat: fat_g, alcohol: alcohol_g });
  if (problem) {
    const reasons = {
      macros_incompletos: "faltam macros",
      macros_negativos: "há valor negativo",
      valor_impossivel: "há valor impossível para 100 g (ex.: mais de 100 g de um macro, ou mais de 900 kcal)",
      macros_acima_de_100g: "proteína + carboidrato + gordura passam de 100 g por 100 g",
      calorias_incoerentes: "as calorias não batem com 4/4/9 kcal por grama dos macros (e 7 kcal por grama de álcool, se informado em alcohol_g)",
    };
    throw new ToolError(`Valores por 100 ${args.unit} recusados: ${reasons[problem] || problem}. Corrija e tente de novo.`);
  }

  const measures = [];
  for (const measure of args.measures) {
    const label = measure.unit.trim().toLowerCase().slice(0, 40);
    if (!label || PERSONAL.test(label) || label === "g" || label === "ml" || measures.some((m) => m.label === label)) continue;
    measures.push({ label, amount: Math.round(measure.grams * 10) / 10 });
  }
  if (!measures.length) throw new ToolError("Informe ao menos uma medida caseira válida (ex.: { unit: 'fatia', grams: 25 }).");

  if (args.barcode && !/^\d{8,14}$/.test(args.barcode)) throw new ToolError("barcode deve ter de 8 a 14 dígitos.");
  if (args.barcode) {
    const byBarcode = await FoodItem.findOne({ barcode: args.barcode, ...visibleFoodFilter(ctx.userId) }).lean();
    if (byBarcode) {
      return { already_exists: true, food: foodView(byBarcode), message: "Este código de barras já está na base. Use este food_id em create_draft." };
    }
  }

  // Já existe? Devolve o existente em vez de duplicar.
  const key = normalizeText(`${name} ${brand || ""}`);
  const candidates = await FoodItem.aggregate(buildSearchPipeline(`${name} ${brand || ""}`, 10, { userId: ctx.userId }));
  const same = candidates.find((food) => normalizeText(`${food.name} ${food.brand || ""}`) === key);
  if (same) {
    return { already_exists: true, food: foodView(same), message: "Este alimento já está na base. Use este food_id em create_draft." };
  }

  const rejected = await FoodItem.exists({ searchKey: normalizeText(name), review: "rejected", ...(brand ? { brand } : {}) });
  if (rejected) {
    throw new ToolError("Este alimento já foi proposto e rejeitado na revisão. Use um item estimado em create_draft.");
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const today = await FoodItem.countDocuments({ proposedBy: ctx.userId, createdAt: { $gte: since } });
  if (today >= PROPOSALS_PER_DAY) {
    throw new ToolError(`Limite de ${PROPOSALS_PER_DAY} alimentos propostos por dia atingido. Use itens estimados em create_draft.`);
  }

  // Duas casas: o valor do rótulo (ex.: 0,35 g de carboidrato por 100 ml) não pode ser distorcido antes do cálculo.
  const round = (value) => Math.round(value * 100) / 100;
  const { food, created } = await saveUserFood({
    name,
    brand,
    ...(args.barcode && { barcode: args.barcode }),
    calories: round(kcal),
    protein: round(protein_g),
    carbs: round(carbs_g),
    fat: round(fat_g),
    ...(alcohol_g > 0 && { alcohol: round(alcohol_g) }),
    portion: 100,
    unit: args.unit,
    source: "ai_mcp",
    proposedBy: ctx.userId,
    basis: args.basis,
    measures,
  }, ctx.userId);
  if (!created) {
    return { already_exists: true, food: foodView(food.toObject ? food.toObject() : food), message: "Este código de barras já está na base. Use este food_id em create_draft." };
  }
  void Event.create({ name: "food_proposed", userId: ctx.userId, props: { basis: args.basis } }).catch(() => {});

  return {
    created: true,
    food: foodView(food.toObject()),
    message:
      "Alimento criado como estimativa (aparece com selo de IA e passa por revisão). Use este food_id em create_draft com quantity e unit (g, ml ou uma das medidas).",
  };
}

async function getWeekStats(ctx, { date }) {
  return weekStats(await loadWeek(ctx.userId, date));
}

async function getWeekProjection(ctx, { date }) {
  return weekProjection(await loadWeek(ctx.userId, date));
}

async function planWeekFinish(ctx, { date, scenario, percent }) {
  const plan = weekPlans(await loadWeek(ctx.userId, date), { scenario, percent });
  if (plan.scenarios) {
    // Fontes de proteína do banco com a porção que entrega 25 g de proteína.
    const { results } = await suggestFoods({ focus: "protein", limit: 15 });
    const seen = new Set();
    plan.protein_food_ideas = results
      .filter((food) => food.per_100.protein_g > 0 && !/jacar|foca|avestruz|javali|capivara|tatu|\brã\b|coelho|gambá|cervo|alce|bisão|búfalo/i.test(food.name))
      // Variações do mesmo alimento (cru, cozido, grelhado) contam uma vez.
      .filter((food) => {
        const key = normalizeText(food.name)
          .replace(/\b(cru|cozido|grelhado|assado|frito|refogado|empanado|milanesa|brasa|churrasco|light|a)\b/g, "")
          .replace(/\s+/g, " ")
          .trim();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 6)
      .map((food) => {
        const grams = Math.round((25 / food.per_100.protein_g) * 100);
        return {
          food_id: food.food_id,
          name: food.name,
          grams_for_25g_protein: grams,
          kcal_for_that_portion: Math.round((food.per_100.kcal * grams) / 100),
        };
      });
  }
  return plan;
}

const itemSchema = z.object({
  meal: z.enum(MEALS),
  food_id: z.string().optional(),
  quantity: z.number().positive().max(5000),
  unit: z.string().min(1).max(40),
  label: z.string().min(1).max(120).optional(),
  kcal: z.number().min(0).optional(),
  protein_g: z.number().min(0).optional(),
  carbs_g: z.number().min(0).optional(),
  fat_g: z.number().min(0).optional(),
  alcohol_g: z.number().min(0).max(500).optional(),
});

// Referência a um item já registrado: item_id (de get_day) ou, por compatibilidade, o índice.
const itemRefSchema = z
  .object({ date: dateSchema, item_id: z.string().min(1).max(40).optional(), index: z.number().int().min(0).optional() })
  .refine((ref) => ref.item_id != null || ref.index != null, "informe item_id (de get_day) ou index");

const updateItemSchema = z
  .object({
    date: dateSchema,
    item_id: z.string().min(1).max(40).optional(),
    index: z.number().int().min(0).optional(),
    quantity: z.number().positive().optional(),
    meal: z.enum(MEALS).optional(),
  })
  .refine((ref) => ref.item_id != null || ref.index != null, "informe item_id (de get_day) ou index")
  .refine((ref) => ref.quantity != null || ref.meal != null, "informe quantity e/ou meal");

const drinksSchema = z
  .array(
    z.object({
      label: z.string().max(80).optional(),
      quantity: z.number().positive().max(50),
      volume_ml: z.number().min(10).max(2000),
      abv_pct: z.number().min(0).max(60),
      carbs_g_per_100ml: z.number().min(0).max(30).optional(),
    }),
  )
  .max(8);

const scaleItemsSchema = z
  .array(
    z.object({
      dates: z.array(dateSchema).min(1).max(14),
      percent: z.number().min(1).max(80),
      macro_focus: z.enum(["carbs", "fat"]).optional(),
      meals: z.array(z.enum(MEALS)).optional(),
      label_contains: z.string().min(1).max(60).optional(),
    }),
  )
  .max(10);

const draftArgsSchema = z.object({
  date: dateSchema,
  items: z.array(itemSchema).max(30).optional(),
  remove_items: z.array(itemRefSchema).max(60).optional(),
  update_items: z.array(updateItemSchema).max(60).optional(),
  scale_items: scaleItemsSchema.optional(),
  weight_kg: z.number().optional(),
  weight_date: dateSchema.optional(),
});

function parse(schema, args) {
  const result = schema.safeParse(args);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ToolError(`Argumento inválido (${issue.path.join(".") || "raiz"}): ${issue.message}`);
  }
  return result.data;
}

const DATE_PROP = { type: "string", description: "Data no formato YYYY-MM-DD." };
const MEAL_PROP = {
  type: "string",
  enum: MEALS,
  description: "breakfast=café da manhã, lunch=almoço, snack=lanche, dinner=jantar, supper=ceia, other=outro.",
};

// Definições no formato de function calling (JSON Schema); o MCP reaproveita.
const REMOVE_ITEMS_SCHEMA = {
  type: "array",
  description: "Itens já registrados a remover: item_id de get_day (preferido) ou index.",
  items: {
    type: "object",
    properties: { date: DATE_PROP, item_id: { type: "string" }, index: { type: "integer" } },
    required: ["date"],
  },
};
const UPDATE_ITEMS_SCHEMA = {
  type: "array",
  description:
    "Itens já registrados a ALTERAR sem remover e lançar de novo: item_id de get_day + nova quantity (mesma unidade; calorias e macros escalam proporcionalmente, calculado no servidor) e/ou nova meal.",
  items: {
    type: "object",
    properties: {
      date: DATE_PROP,
      item_id: { type: "string" },
      index: { type: "integer" },
      quantity: { type: "number", description: "Nova quantidade, na mesma unidade do item." },
      meal: MEAL_PROP,
    },
    required: ["date"],
  },
};
const SCALE_ITEMS_SCHEMA = {
  type: "array",
  maxItems: 10,
  description:
    "Redução percentual em GRUPO de itens já registrados, em vez de update_items um a um: para cada regra, os itens das datas (e das refeições / do macro / do nome informados) têm a quantidade reduzida em `percent`%; calorias e macros escalam no servidor. Ex.: carboidratos de segunda a quarta -20%: { dates: [seg, ter, qua], percent: 20, macro_focus: \"carbs\" }.",
  items: {
    type: "object",
    properties: {
      dates: { type: "array", minItems: 1, maxItems: 14, items: DATE_PROP },
      percent: { type: "number", minimum: 1, maximum: 80, description: "Redução em % (ex.: 20 = 20% menos)." },
      macro_focus: { type: "string", enum: ["carbs", "fat"], description: "Só itens em que carboidrato (ou gordura) responde por ≥ 50% das kcal." },
      meals: { type: "array", items: { type: "string", enum: ["breakfast", "lunch", "snack", "dinner", "supper", "other"] } },
      label_contains: { type: "string", description: "Só itens cujo nome contém este texto (ex.: pão)." },
    },
    required: ["dates", "percent"],
  },
};
const definitions = [
  {
    name: "search_food",
    description:
      "Busca alimentos no banco (TACO e produtos de mercado) por nome. Devolve food_id, macros por 100 g/ml (e alcohol_g, se houver), match_quality (exact, prefix, partial) e as medidas caseiras (ex.: fatia, colher de sopa) com o peso de cada uma; bebidas sem medida na base trazem as padrão (copo, lata 350 ml, long neck, garrafa 600 ml), marcadas default. Filtro opcional source (TACO, off, ai_mcp, label, manual). Use 1 a 3 palavras-chave no singular (ex.: 'pao frances', 'leite integral', 'ovo cozido').",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        measure: {
          type: "string",
          description: "Medida caseira desejada (ex.: colher de servir, fatia, unidade, copo); os alimentos que a têm vêm primeiro.",
        },
        source: {
          type: "string",
          enum: SEARCH_SOURCES,
          description: "Opcional: só alimentos desta fonte (TACO = genéricos brasileiros, off = produtos de mercado, ai_mcp = propostos por IA, label = rótulo de usuário, manual).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "suggest_foods",
    description:
      "Lista alimentos genéricos (TACO) com alta densidade de um macro, para sugerir o que comer. focus: protein, carbs ou fat.",
    parameters: {
      type: "object",
      properties: {
        focus: { type: "string", enum: ["protein", "carbs", "fat"] },
        limit: { type: "integer", minimum: 1, maximum: 15 },
      },
      required: ["focus"],
    },
  },
  {
    name: "get_day",
    description: "Itens já registrados no diário em uma data, com o índice de cada um, e os totais do dia.",
    parameters: { type: "object", properties: { date: DATE_PROP }, required: ["date"] },
  },
  {
    name: "get_week_balance",
    description:
      "Saldo da semana da data informada: meta semanal, consumido, meta do dia já compensada, quanto ainda cabe hoje, consumo por dia e peso.",
    parameters: { type: "object", properties: { date: DATE_PROP }, required: ["date"] },
  },
  {
    name: "propose_food",
    description:
      "Cadastra um alimento que NÃO foi encontrado em search_food (tente antes, com variações do nome). Informe os valores por 100 g/ml e as medidas caseiras com o peso em gramas; o servidor valida a coerência dos macros e devolve um food_id para usar em create_draft. O alimento entra na base com selo de estimativa da IA e é revisado depois, então seja fiel: prefira dados de rótulo ou de um alimento equivalente da TACO e informe a origem em basis. Não use para dados pessoais.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nome do alimento, sem marca (ex.: 'Pão de queijo congelado')." },
        brand: { type: "string", description: "Marca, se for produto de mercado." },
        barcode: { type: "string", description: "Código de barras (8 a 14 dígitos) do produto, se conhecido; permite achá-lo depois por lookup_barcode." },
        unit: { type: "string", enum: ["g", "ml"], description: "g para sólidos, ml para líquidos." },
        per_100: {
          type: "object",
          description: "Valores por 100 g (ou 100 ml).",
          properties: {
            kcal: { type: "number" },
            protein_g: { type: "number" },
            carbs_g: { type: "number" },
            fat_g: { type: "number" },
            alcohol_g: { type: "number", description: "Opcional: gramas de álcool por 100 (bebidas alcoólicas); 7 kcal/g, já incluídos em kcal." },
          },
          required: ["kcal", "protein_g", "carbs_g", "fat_g"],
        },
        measures: {
          type: "array",
          description: "Medidas caseiras com o peso de 1 unidade em gramas (ou ml). Ao menos uma.",
          items: {
            type: "object",
            properties: { unit: { type: "string", description: "ex.: fatia, unidade, colher de sopa, copo" }, grams: { type: "number" } },
            required: ["unit", "grams"],
          },
        },
        basis: { type: "string", enum: ["rotulo", "taco_similar", "estimativa"], description: "De onde vêm os números." },
      },
      required: ["name", "unit", "per_100", "measures", "basis"],
    },
  },
  {
    name: "get_week_stats",
    description:
      "Estatísticas da semana da data informada: média por dia registrado (kcal e macros), média por refeição, desvio em relação à base diária, dias sem registro e comparação com a semana anterior. Use para 'qual minha média na semana?' e 'como estou frente à semana passada?'.",
    parameters: { type: "object", properties: { date: DATE_PROP }, required: ["date"] },
  },
  {
    name: "get_week_projection",
    description:
      "Projeta como a semana termina se a pessoa continuar comendo na média dos dias já registrados (hoje conta pelo registrado ou pela média, o que for maior, até as 20h). Devolve o total projetado, o saldo frente à meta, a comparação com a manutenção calculada do perfil (déficit, normocalórica ou superávit, faixa ±3%) e o efeito estimado no peso.",
    parameters: { type: "object", properties: { date: DATE_PROP }, required: ["date"] },
  },
  {
    name: "plan_week_finish",
    description:
      "Planeja o resto da semana em cenários de déficit, normocalórica e superávit, medidos contra a manutenção do perfil (ou a meta semanal, sem perfil). Para cada cenário devolve o total da semana, quanto comer por dia até domingo, macros sugeridos, viabilidade (abaixo de 75% ou acima de 125% da base diária, ou do mínimo de segurança) e o efeito estimado no peso. Traz também alimentos ricos em proteína com porções. Use para 'o que como para terminar a semana em déficit?'.",
    parameters: {
      type: "object",
      properties: {
        date: DATE_PROP,
        scenario: { type: "string", enum: ["all", "deficit", "maintenance", "surplus"], description: "Padrão: all." },
        percent: { type: "number", description: "Só com um cenário específico: ajuste sobre a referência em % (ex.: -20 para déficit de 20%)." },
      },
      required: ["date"],
    },
  },
  {
    name: "create_draft",
    description:
      "Cria um RASCUNHO de registro (não grava no diário; o usuário confirma depois). A data pode ser qualquer dia, passado ou futuro (um dia por rascunho de itens novos; para vários dias use create_days_draft). Cada item novo vem do banco (food_id + quantity + unit, onde unit é g, ml ou uma medida de search_food) ou é uma estimativa (label + quantity + unit + kcal + macros totais do item) quando nada no banco serve. No MESMO rascunho: remove_items remove itens já registrados e update_items ALTERA a quantidade ou a refeição de itens já registrados (use item_id de get_day; não precisa remover e relançar), em qualquer data; weight_kg registra o peso do dia. Devolve os valores calculados pelo servidor e o efeito em cada dia.",
    parameters: {
      type: "object",
      properties: {
        date: DATE_PROP,
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              meal: MEAL_PROP,
              food_id: { type: "string", description: "id de search_food; omita só em estimativas." },
              quantity: { type: "number", description: "Quantas unidades (ex.: 3 para 3 fatias; 150 para 150 g)." },
              unit: { type: "string", description: "g, ml ou uma medida listada em search_food." },
              label: { type: "string", description: "Nome do item (obrigatório em estimativas)." },
              kcal: { type: "number", description: "Estimativa: kcal TOTAIS do item, não por 100 g." },
              protein_g: { type: "number" },
              carbs_g: { type: "number" },
              fat_g: { type: "number" },
              alcohol_g: { type: "number", description: "Estimativa com álcool (cerveja, vinho, destilado): gramas de álcool do item. Conta 7 kcal/g nas kcal, sem ser carboidrato." },
            },
            required: ["meal", "quantity", "unit"],
          },
        },
        remove_items: REMOVE_ITEMS_SCHEMA,
        update_items: UPDATE_ITEMS_SCHEMA,
        scale_items: SCALE_ITEMS_SCHEMA,
        scale_items: SCALE_ITEMS_SCHEMA,
        weight_kg: { type: "number" },
        weight_date: DATE_PROP,
      },
      required: ["date"],
    },
  },
  {
    name: "confirm_draft",
    description:
      "Aplica um rascunho ao diário. Chame só depois que o usuário confirmar explicitamente. Seguro para repetir: confirmar o mesmo rascunho de novo devolve o resultado original (already_confirmed) sem duplicar. Se o diário mudou desde a proposta, devolve code=conflict com os dias afetados e nada é gravado: refaça o rascunho com get_day.",
    parameters: {
      type: "object",
      properties: { draft_id: { type: "string" } },
      required: ["draft_id"],
    },
  },
  {
    name: "discard_draft",
    description: "Descarta um rascunho pendente.",
    parameters: {
      type: "object",
      properties: { draft_id: { type: "string" } },
      required: ["draft_id"],
    },
  },
  {
    name: "undo_draft",
    description:
      "Desfaz um rascunho JÁ CONFIRMADO, devolvendo os dias ao estado anterior (o histórico fica guardado). Sem draft_id desfaz o último confirmado. Só chame se o usuário pedir para desfazer. Recusa (code=conflict) se o diário mudou depois da confirmação, para não apagar registros novos.",
    parameters: {
      type: "object",
      properties: { draft_id: { type: "string", description: "Opcional: o último confirmado se omitido." } },
    },
  },
];

// Itens no mesmo formato do create_draft.
const DRAFT_ITEMS_SCHEMA = definitions.find((tool) => tool.name === "create_draft").parameters.properties.items;

definitions.push(
  {
    name: "create_days_draft",
    description:
      "Cria um RASCUNHO com alterações em VÁRIAS datas de uma vez: itens novos por dia (days), remoção (remove_items) e alteração de quantidade/refeição (update_items) de itens já registrados, tudo num único rascunho com o efeito por dia, confirmado de uma vez (tudo ou nada). Cada dia de days traz seus itens no formato de create_draft (food_id + quantity + unit, ou estimativa). A data pode ser passada ou futura. Com only_empty_days=true, dias que já têm registro são ignorados (e conferidos de novo ao confirmar). Não grava: mostre o rascunho e peça confirmação antes de confirm_draft.",
    parameters: {
      type: "object",
      properties: {
        days: {
          type: "array",
          maxItems: 14,
          items: {
            type: "object",
            properties: { date: DATE_PROP, items: DRAFT_ITEMS_SCHEMA },
            required: ["date", "items"],
          },
        },
        only_empty_days: { type: "boolean", description: "Só preenche dias sem nenhum item. Padrão: false." },
        remove_items: REMOVE_ITEMS_SCHEMA,
        update_items: UPDATE_ITEMS_SCHEMA,
      },
      required: [],
    },
  },
  {
    name: "fill_empty_days",
    description:
      "Completa a semana: lança os MESMOS itens em todos os dias da semana da data informada que ainda não têm nenhum item registrado (dias já registrados nunca são alterados). scope: until_today (padrão: dias passados e hoje), full_week (a semana toda, inclusive dias futuros) ou future_only. Devolve o rascunho por dia e o efeito na semana (total após o rascunho frente à meta). Não grava: mostre e peça confirmação antes de confirm_draft. Para dias com refeições diferentes, use create_days_draft.",
    parameters: {
      type: "object",
      properties: {
        date: { ...DATE_PROP, description: "Qualquer data da semana a completar (YYYY-MM-DD)." },
        items: DRAFT_ITEMS_SCHEMA,
        scope: { type: "string", enum: ["until_today", "full_week", "future_only"] },
      },
      required: ["date", "items"],
    },
  },
);

definitions.push(
  {
    name: "plan_treat",
    description:
      "Planeja uma REFEIÇÃO do lixo ou um DIA do lixo sem sair da meta semanal. Funciona em etapas: sem `kind`, devolve status needs_input com a pergunta 'refeição ou dia inteiro?'; depois pergunta o dia (com a capacidade de cada um), a refeição ou o tipo de dia (dentro da média, ou dia grande compensado nos seguintes), e o gosto (doce, salgado, misto). REPASSE as perguntas ao usuário e chame de novo com as respostas, mantendo os parâmetros anteriores. Se todos os próximos dias já estão preenchidos, pergunta qual substituir. Aceita `wishes` (alimentos pedidos, ex.: ['pizza','sorvete']) e dimensiona as porções. Devolve opções com calorias, compensação por dia e combinações de comida do banco. Com create_draft=true, option_id (e combo / combos por refeição), cria o RASCUNHO (substituindo o que o dia/refeição tinha, com replace_days); não grava até confirm_draft.",
    parameters: {
      type: "object",
      properties: {
        date: { ...DATE_PROP, description: "Qualquer data da semana a planejar: a atual ou uma futura." },
        kind: { type: "string", enum: ["meal", "day"], description: "meal = refeição do lixo; day = dia inteiro." },
        day: { ...DATE_PROP, description: "Dia escolhido (hoje ou futuro desta semana)." },
        meal: { type: "string", enum: ["breakfast", "lunch", "snack", "dinner"], description: "Refeição, quando kind=meal." },
        day_style: { type: "string", enum: ["within_average", "big_day"], description: "Quando kind=day." },
        taste: { type: "string", enum: ["savory", "sweet", "mixed"] },
        wishes: { type: "array", maxItems: 5, items: { type: "string" }, description: "Alimentos que o usuário quer (ex.: pizza, sorvete)." },
        replace_days: { type: "array", items: DATE_PROP, description: "Datas cujo conteúdo o usuário aceitou substituir." },
        option_id: { type: "string", description: "Opção escolhida (devolvida em options[].option_id), com create_draft." },
        combo: { type: "integer", minimum: 1, maximum: 3, description: "Combinação escolhida (refeição)." },
        combos: { type: "object", description: "Combinação por refeição no dia inteiro, ex.: { lunch: 2, dinner: 1 }.", additionalProperties: { type: "integer" } },
        create_draft: { type: "boolean", description: "Cria o rascunho da opção escolhida." },
      },
      required: ["date"],
    },
  },
  {
    name: "plan_event_meal",
    description:
      "Evento de última hora: hoje (ou outro dia desta semana) vai ter uma refeição fora do plano. Pergunta quanto a pessoa pretende comer (ou oferece 3 níveis: leve ≈700, média ≈1000, livre ≈1500 kcal) e mostra, para cada um, o que sobra para o resto do dia e a compensação nos outros dias até voltar à média da semana (nunca abaixo do mínimo de segurança), o excedente se não couber, dicas de escolha e ideias leves para as refeições seguintes. Não grava nada.",
    parameters: {
      type: "object",
      properties: {
        date: { ...DATE_PROP, description: "Qualquer data da semana a planejar: a atual ou uma futura." },
        event_date: { ...DATE_PROP, description: "Dia do evento; padrão: hoje (obrigatório em semana futura)." },
        meal: { type: "string", enum: ["breakfast", "lunch", "snack", "dinner"], description: "Refeição do evento; padrão: almoço." },
        expected_kcal: { type: "number", description: "Calorias de COMIDA que a pessoa pretende comer no evento (as bebidas vão em drinks)." },
        drinks: {
          type: "array",
          maxItems: 8,
          description: "Bebidas alcoólicas do evento (ex.: 8 latas de 350 ml a 4%): o servidor converte em kcal (7 kcal/g de álcool + carboidrato) e gramas de álcool, e soma ao evento.",
          items: { type: "object", properties: DRINK_SCHEMA_PROPS, required: ["quantity", "volume_ml", "abv_pct"] },
        },
        tips: { type: "boolean", description: "Incluir dicas de escolha (padrão: sim)." },
      },
      required: ["date"],
    },
  },
);

const handlers = {
  search_food: (ctx, args) =>
    searchFood(ctx, parse(z.object({ query: z.string().min(1).max(100), measure: z.string().max(40).optional(), source: z.enum(SEARCH_SOURCES).optional() }), args)),
  suggest_foods: (ctx, args) =>
    suggestFoods(parse(z.object({ focus: z.string(), limit: z.number().optional() }), args)),
  get_day: (ctx, args) => getDay(ctx, parse(z.object({ date: dateSchema }), args)),
  get_week_balance: (ctx, args) => getWeekBalance(ctx, parse(z.object({ date: dateSchema }), args)),
  create_days_draft: async (ctx, args) => {
    const { days, only_empty_days: onlyEmptyDays, remove_items: removeItems, update_items: baseUpdates, scale_items: scaleItems } = parse(
      z.object({
        days: z.array(z.object({ date: dateSchema, items: z.array(itemSchema).min(1).max(30) })).max(14).optional(),
        only_empty_days: z.boolean().optional(),
        remove_items: z.array(itemRefSchema).max(60).optional(),
        update_items: z.array(updateItemSchema).max(60).optional(),
        scale_items: scaleItemsSchema.optional(),
      }),
      args,
    );
    const updateItems = scaleItems?.length ? [...(baseUpdates || []), ...(await expandScaleItems(ctx.userId, scaleItems))] : baseUpdates;
    return createMultiDayDraft(ctx, { days, onlyEmptyDays: Boolean(onlyEmptyDays), removeItems, updateItems });
  },
  fill_empty_days: (ctx, args) =>
    fillEmptyDays(
      ctx,
      parse(
        z.object({
          date: dateSchema,
          items: z.array(itemSchema).min(1).max(30),
          scope: z.enum(["until_today", "full_week", "future_only"]).default("until_today"),
        }),
        args,
      ),
    ),
  plan_treat: (ctx, args) =>
    planTreat(
      ctx,
      parse(
        z.object({
          date: dateSchema,
          kind: z.enum(["meal", "day"]).optional(),
          day: dateSchema.optional(),
          meal: z.enum(["breakfast", "lunch", "snack", "dinner"]).optional(),
          day_style: z.enum(["within_average", "big_day"]).optional(),
          taste: z.enum(["savory", "sweet", "mixed"]).optional(),
          wishes: z.array(z.string().min(2).max(40)).max(5).optional(),
          replace_days: z.array(dateSchema).max(7).optional(),
          option_id: z.string().max(40).optional(),
          combo: z.number().int().min(1).max(3).optional(),
          combos: z.record(z.number().int().min(1).max(3)).optional(),
          create_draft: z.boolean().optional(),
        }),
        args,
      ),
    ),
  plan_event_meal: (ctx, args) =>
    planEventMeal(
      ctx,
      parse(
        z.object({
          date: dateSchema,
          event_date: dateSchema.optional(),
          meal: z.enum(["breakfast", "lunch", "snack", "dinner"]).optional(),
          expected_kcal: z.number().min(100).max(5000).optional(),
          drinks: drinksSchema.optional(),
          tips: z.boolean().optional(),
        }),
        args,
      ),
    ),
  propose_food: (ctx, args) =>
    proposeFood(
      ctx,
      parse(
        z.object({
          name: z.string().min(1).max(120),
          brand: z.string().max(80).optional(),
          barcode: z.string().max(20).optional(),
          unit: z.enum(["g", "ml"]),
          per_100: z.object({
            kcal: z.number().min(0).max(1000),
            protein_g: z.number().min(0).max(200),
            carbs_g: z.number().min(0).max(200),
            fat_g: z.number().min(0).max(200),
            alcohol_g: z.number().min(0).max(100).optional(),
          }),
          measures: z
            .array(z.object({ unit: z.string().min(1).max(40), grams: z.number().positive().max(3000) }))
            .min(1)
            .max(6),
          basis: z.enum(["rotulo", "taco_similar", "estimativa"]),
        }),
        args,
      ),
    ),
  get_week_stats: (ctx, args) => getWeekStats(ctx, parse(z.object({ date: dateSchema }), args)),
  get_week_projection: (ctx, args) => getWeekProjection(ctx, parse(z.object({ date: dateSchema }), args)),
  plan_week_finish: (ctx, args) =>
    planWeekFinish(
      ctx,
      parse(
        z.object({
          date: dateSchema,
          scenario: z.enum(["all", "deficit", "maintenance", "surplus"]).optional(),
          percent: z.number().min(-40).max(40).optional(),
        }),
        args,
      ),
    ),
  create_draft: async (ctx, args) => {
    const { scale_items: scaleItems, ...draftArgs } = parse(draftArgsSchema, args);
    if (scaleItems?.length) draftArgs.update_items = [...(draftArgs.update_items || []), ...(await expandScaleItems(ctx.userId, scaleItems))];
    return createDraft(ctx, draftArgs);
  },
  confirm_draft: async (ctx, args) => {
    const { draft_id: draftId } = parse(z.object({ draft_id: z.string() }), args);
    // No MCP o rascunho precisa ser mostrado ao usuário antes da confirmação: um create_draft seguido
    // de confirm_draft em instantes quase sempre é o modelo pulando a etapa do usuário. Barreira
    // técnica de velocidade (não prova a aprovação humana); ajustável por MCP_MIN_REVIEW_MS.
    if (ctx.channel === "mcp" && env.mcpMinReviewMs > 0 && /^[a-f\d]{24}$/i.test(draftId)) {
      const draft = await AssistantDraft.findOne({ _id: draftId, userId: ctx.userId, status: "pending" }).select("createdAt").lean();
      if (draft && Date.now() - draft.createdAt.getTime() < env.mcpMinReviewMs) {
        throw new ToolError("Mostre o rascunho ao usuário e espere a resposta dele antes de confirmar: ele acabou de ser criado. Chame confirm_draft só depois do \"sim\" explícito.");
      }
    }
    return confirmDraft(ctx.userId, draftId);
  },
  discard_draft: (ctx, args) => discardDraft(ctx.userId, parse(z.object({ draft_id: z.string() }), args).draft_id),
  undo_draft: (ctx, args) => undoDraft(ctx.userId, parse(z.object({ draft_id: z.string().optional() }), args).draft_id),
};

// Executa uma ferramenta. Erros do modelo viram `{ error }` para ele corrigir;
// os demais (falha de banco etc.) sobem.
// Compensação de um evento com cortes em itens já registrados de outros dias (MCP).
definitions.push({
  name: "plan_compensation",
  description:
    "Compensa um evento (ex.: 8 cervejas na sexta, um jantar fora) cortando itens JÁ registrados em outros dias da semana, atual ou futura, e devolve um RASCUNHO no formato de create_days_draft para confirmar de uma vez. Informe o evento (event.kcal, ou event.items com food_id/estimativa, ou event.drinks com bebida + quantidade + volume + teor alcoólico), os dias permitidos (allowed_days; padrão: todos menos o do evento e os que já passaram) e os bloqueados (blocked_days, ex.: um dia do lixo já planejado). cut_preference: proportional (padrão), carbs ou fat; com meta de proteína, itens ricos em proteína não são cortados. Devolve cortes por item (ex.: pão 150 g → 100 g), o efeito por dia, o saldo da semana antes/depois e quanto ficou sem compensar; nenhum dia passa do piso de segurança nem item perde mais de 50%. Mostre o resultado ao usuário e só confirme (confirm_draft) com o \"sim\" explícito.",
  parameters: {
    type: "object",
    properties: {
      date: { ...DATE_PROP, description: "Qualquer data da semana a planejar (atual ou futura)." },
      event: {
        type: "object",
        description: "O evento a compensar.",
        properties: {
          date: { ...DATE_PROP, description: "Dia do evento (na mesma semana de `date`)." },
          meal: { type: "string", enum: ["breakfast", "lunch", "snack", "dinner", "supper", "other"], description: "Refeição do evento; padrão: jantar." },
          kcal: { type: "number", description: "Kcal estimadas do evento (se não informar items/drinks)." },
          items: DRAFT_ITEMS_SCHEMA,
          drinks: {
            type: "array",
            maxItems: 8,
            description: "Bebidas alcoólicas: bebida + quantidade + volume + teor. Convertidas em kcal e gramas de álcool e incluídas no rascunho.",
            items: { type: "object", properties: DRINK_SCHEMA_PROPS, required: ["quantity", "volume_ml", "abv_pct"] },
          },
          already_logged: { type: "boolean", description: "true se o evento já está no diário (então só compensa o que passou da meta)." },
        },
        required: ["date"],
      },
      allowed_days: { type: "array", items: DATE_PROP, description: "Dias que podem ter cortes. Padrão: todos da semana, menos o evento, os bloqueados e os que já passaram." },
      blocked_days: { type: "array", items: DATE_PROP, description: "Dias que NÃO podem ser cortados (ex.: dia do lixo já planejado)." },
      cut_preference: { type: "string", enum: ["proportional", "carbs", "fat"], description: "Onde cortar: proporcional (padrão), nos itens ricos em carboidrato ou nos ricos em gordura." },
      create_draft: { type: "boolean", description: "Cria o rascunho (padrão: true). false só mostra a proposta." },
    },
    required: ["date", "event"],
  },
});
handlers.plan_compensation = (ctx, args) =>
  planCompensation(
    ctx,
    parse(
      z.object({
        date: dateSchema,
        event: z.object({
          date: dateSchema,
          meal: z.enum(MEALS).optional(),
          kcal: z.number().positive().max(20000).optional(),
          items: z.array(itemSchema).max(30).optional(),
          drinks: drinksSchema.optional(),
          already_logged: z.boolean().optional(),
        }),
        allowed_days: z.array(dateSchema).max(7).optional(),
        blocked_days: z.array(dateSchema).max(7).optional(),
        cut_preference: z.enum(["proportional", "carbs", "fat"]).optional(),
        create_draft: z.boolean().optional(),
      }),
      args,
    ),
  );

// Refeição a partir de uma foto: o modelo do cliente vê a imagem e estima; o banco calcula (MCP).
definitions.push({
  name: "create_photo_draft",
  description:
    "Cria um RASCUNHO de refeição a partir de uma FOTO de prato que o usuário enviou a VOCÊ (a imagem não vai para o MacroWeek). Você identifica os alimentos e estima as porções em gramas; o servidor acha cada alimento no banco (os números vêm do banco, não do seu palpite) e devolve UM rascunho com a faixa de calorias da incerteza. Item ambíguo ou ausente volta em needs_input (com candidatos): reenvie com food_id ou, se não existir na base, com `estimate` (kcal e macros TOTAIS da porção; é o padrão, não use propose_food a menos que o usuário peça). Antes de chamar, pergunte o que a foto não mostra (azeite, molhos, bebida, tamanho do prato) e avise que porção por foto erra 20–40%. Mostre os itens, as gramas e a faixa e só confirme (confirm_draft) com o \"sim\" explícito. Chame get_guide topic=photo_meal para o protocolo.",
  parameters: {
    type: "object",
    properties: {
      date: { ...DATE_PROP, description: "Data da refeição (padrão: use get_today)." },
      meal: { type: "string", enum: MEALS, description: "Refeição: breakfast, lunch, snack, dinner, supper ou other." },
      items: {
        type: "array",
        minItems: 1,
        maxItems: 15,
        description: "Alimentos vistos no prato (decomponha pratos mistos em ingredientes).",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "Nome do alimento, como o usuário o chamaria (ex.: arroz branco cozido)." },
            grams: { type: "number", description: "Porção estimada em g (ou ml, com unit=ml). Mínimo 5." },
            grams_low: { type: "number", description: "Estimativa mínima plausível (opcional; senão vem da confiança)." },
            grams_high: { type: "number", description: "Estimativa máxima plausível (opcional)." },
            confidence: { type: "string", enum: ["low", "medium", "high"], description: "Sua confiança na porção (faixa padrão: ±40%, ±25%, ±15%)." },
            unit: { type: "string", enum: ["g", "ml"], description: "g (padrão) ou ml para líquidos." },
            query: { type: "string", description: "Termo de busca no banco, se diferente do nome (1 a 3 palavras)." },
            food_id: { type: "string", description: "id de search_food, se você já o escolheu." },
            estimate: {
              type: "object",
              description: "Só se o alimento não existe no banco: nutrição TOTAL da porção estimada.",
              properties: { kcal: { type: "number" }, protein_g: { type: "number" }, carbs_g: { type: "number" }, fat_g: { type: "number" }, alcohol_g: { type: "number" } },
              required: ["kcal", "protein_g", "carbs_g", "fat_g"],
            },
          },
          required: ["name", "grams"],
        },
      },
    },
    required: ["date", "meal", "items"],
  },
});
handlers.create_photo_draft = (ctx, args) =>
  createPhotoDraft(
    ctx,
    parse(
      z.object({
        date: dateSchema,
        meal: z.enum(MEALS),
        items: z
          .array(
            z.object({
              name: z.string().min(1).max(120),
              grams: z.number().min(5).max(3000),
              grams_low: z.number().min(1).max(3000).optional(),
              grams_high: z.number().min(1).max(3000).optional(),
              confidence: z.enum(["low", "medium", "high"]).optional(),
              unit: z.enum(["g", "ml"]).optional(),
              query: z.string().min(1).max(100).optional(),
              food_id: z.string().max(40).optional(),
              estimate: z
                .object({
                  kcal: z.number().min(0).max(5000),
                  protein_g: z.number().min(0).max(500),
                  carbs_g: z.number().min(0).max(1000),
                  fat_g: z.number().min(0).max(500),
                  alcohol_g: z.number().min(0).max(500).optional(),
                })
                .optional(),
            }),
          )
          .min(1)
          .max(15),
      }),
      args,
    ),
  );

// Conta, onboarding, meta, peso, guia, copiar dias, recentes e código de barras: só no MCP (fora de AGENT_TOOLS).
definitions.push(...account.definitions, ...guide.definitions, ...diaryTools.definitions, ...mealTools.definitions);
Object.assign(handlers, account.handlers, guide.handlers, diaryTools.handlers, mealTools.handlers);

async function callTool(name, args, ctx) {
  const handler = handlers[name];
  if (!handler) return { error: `Ferramenta desconhecida: ${name}` };
  try {
    return await handler(ctx, args || {});
  } catch (error) {
    if (error instanceof ToolError || error.status) return { error: error.message, ...(error.payload || {}) };
    throw error;
  }
}

// O agente do app não confirma sozinho: a confirmação é uma ação do usuário na interface.
const AGENT_TOOLS = ["search_food", "suggest_foods", "get_day", "get_week_balance", "create_draft"];

module.exports = { definitions, callTool, AGENT_TOOLS, foodView };
