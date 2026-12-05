// Ferramentas do assistente. O mesmo conjunto serve ao agente do app e, depois,
// ao servidor MCP: toda regra (escopo do usuário, rascunho antes de gravar,
// totais calculados no servidor) mora aqui, não no canal.

const { z } = require("zod");
const DiaryEntry = require("../models/DiaryEntry");
const FoodItem = require("../models/FoodItem");
const { GENERIC_SOURCES, buildSearchPipeline, normalizeText } = require("../utils/foodSearch");
const { buildWeekSummary } = require("../utils/weekSummary");
const { calcTotals } = require("../utils/totals");
const { ToolError, MEALS, createDraft, confirmDraft, discardDraft } = require("./drafts");
const { loadWeek, weekStats, weekProjection, weekPlans, macroTotals } = require("./weekPlan");

const round1 = (value) => Math.round(value * 10) / 10;
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function foodView(food) {
  return {
    food_id: String(food._id),
    name: food.name,
    brand: food.brand || null,
    source: food.source,
    unit: food.unit || "g",
    per_100: {
      kcal: round1(food.calories),
      protein_g: round1(food.protein),
      carbs_g: round1(food.carbs),
      fat_g: round1(food.fat),
    },
    // Medidas caseiras: `grams` é o peso (ou ml) de 1 unidade da medida.
    measures: (food.measures || []).map((m) => ({ unit: m.label, grams: m.amount })),
  };
}

async function searchFood({ query, measure }) {
  const wanted = measure ? normalizeText(measure) : null;
  // Com `measure`, busca mais e reordena (ver `rank`).
  const pipeline = buildSearchPipeline(String(query || ""), wanted ? 25 : 8);
  if (!pipeline) throw new ToolError("Consulta vazia.");
  let foods = await FoodItem.aggregate(pipeline);
  if (wanted) {
    const has = (food) => (food.measures || []).some((m) => normalizeText(m.label) === wanted);
    // Genéricos (TACO) antes de produtos de marca; dentro de cada grupo, quem tem a medida vem primeiro.
    const generic = (food) => GENERIC_SOURCES.includes(food.source);
    const rank = (food) => (generic(food) ? 0 : 2) + (has(food) ? 0 : 1);
    foods = foods
      .map((food, index) => ({ food, index }))
      .sort((a, b) => rank(a.food) - rank(b.food) || a.index - b.index)
      .map(({ food }) => food)
      .slice(0, 8);
  }
  return {
    results: foods.map(foodView),
    hint: foods.length
      ? undefined
      : "Nada encontrado. Tente menos palavras, no singular e sem acento, ou estime por conta própria.",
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
  const entry = await DiaryEntry.findOne({ userId: ctx.userId, date }).lean();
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
      meal: item.meal,
      label: item.label,
      quantity: item.qty,
      unit: item.unit,
      kcal: item.kcal,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
    })),
    totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, round1(v)])),
    by_meal: byMeal,
    target: {
      daily_target_kcal: round1(dayTarget),
      base_daily_kcal: round1(week.baseDailyKcal),
      consumed_kcal: round1(totals.kcal),
      remaining_kcal: round1(dayTarget - totals.kcal),
      consumed_pct_of_target: dayTarget ? round1((totals.kcal / dayTarget) * 100) : null,
      macros: macroTargets,
    },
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
    days: week.days.map((d) => ({ date: d.date, logged: d.logged, kcal: round1(d.kcal) })),
    weight: week.weight,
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
      .filter((food) => food.per_100.protein_g > 0)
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
});

const draftArgsSchema = z.object({
  date: dateSchema,
  items: z.array(itemSchema).max(30).optional(),
  remove_items: z.array(z.object({ date: dateSchema, index: z.number().int().min(0) })).max(30).optional(),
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
const definitions = [
  {
    name: "search_food",
    description:
      "Busca alimentos no banco (TACO e produtos de mercado) por nome. Devolve food_id, macros por 100 g/ml e as medidas caseiras (ex.: fatia, colher de sopa) com o peso de cada uma. Use 1 a 3 palavras-chave no singular (ex.: 'pao frances', 'leite integral', 'ovo cozido').",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        measure: {
          type: "string",
          description: "Medida caseira desejada (ex.: colher de servir, fatia, unidade, copo); os alimentos que a têm vêm primeiro.",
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
      "Cria um RASCUNHO de registro (não grava no diário; o usuário confirma depois). Cada item vem do banco (food_id + quantity + unit, onde unit é g, ml ou uma medida de search_food) ou é uma estimativa (label + quantity + unit + kcal + macros totais do item) quando nada no banco serve. remove_items remove itens já registrados (índices de get_day), útil para corrigir; weight_kg registra o peso do dia. Devolve os valores calculados pelo servidor.",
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
            },
            required: ["meal", "quantity", "unit"],
          },
        },
        remove_items: {
          type: "array",
          items: {
            type: "object",
            properties: { date: DATE_PROP, index: { type: "integer" } },
            required: ["date", "index"],
          },
        },
        weight_kg: { type: "number" },
        weight_date: DATE_PROP,
      },
      required: ["date"],
    },
  },
  {
    name: "confirm_draft",
    description: "Aplica um rascunho ao diário. Chame só depois que o usuário confirmar explicitamente.",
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
];

const handlers = {
  search_food: (ctx, args) =>
    searchFood(parse(z.object({ query: z.string().min(1).max(100), measure: z.string().max(40).optional() }), args)),
  suggest_foods: (ctx, args) =>
    suggestFoods(parse(z.object({ focus: z.string(), limit: z.number().optional() }), args)),
  get_day: (ctx, args) => getDay(ctx, parse(z.object({ date: dateSchema }), args)),
  get_week_balance: (ctx, args) => getWeekBalance(ctx, parse(z.object({ date: dateSchema }), args)),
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
  create_draft: (ctx, args) => createDraft(ctx, parse(draftArgsSchema, args)),
  confirm_draft: (ctx, args) => confirmDraft(ctx.userId, parse(z.object({ draft_id: z.string() }), args).draft_id),
  discard_draft: (ctx, args) => discardDraft(ctx.userId, parse(z.object({ draft_id: z.string() }), args).draft_id),
};

// Executa uma ferramenta. Erros do modelo viram `{ error }` para ele corrigir;
// os demais (falha de banco etc.) sobem.
async function callTool(name, args, ctx) {
  const handler = handlers[name];
  if (!handler) return { error: `Ferramenta desconhecida: ${name}` };
  try {
    return await handler(ctx, args || {});
  } catch (error) {
    if (error instanceof ToolError || error.status) return { error: error.message };
    throw error;
  }
}

// O agente do app não confirma sozinho: a confirmação é uma ação do usuário na interface.
const AGENT_TOOLS = ["search_food", "suggest_foods", "get_day", "get_week_balance", "create_draft"];

module.exports = { definitions, callTool, AGENT_TOOLS };
