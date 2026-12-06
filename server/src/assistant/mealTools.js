// Refeições salvas ("meu café de sempre") pelo MCP: listar, salvar, editar, excluir e lançar.
// Salvar/editar/excluir mexem só no modelo de refeições do usuário; lançar no diário é sempre
// por rascunho (confirm_draft). Apenas MCP (fora de AGENT_TOOLS).

const { z } = require("zod");
const SavedMeal = require("../models/SavedMeal");
const DiaryEntry = require("../models/DiaryEntry");
const { normalizeText } = require("../utils/foodSearch");
const { isValidISODate } = require("../utils/dates");
const { calcTotals } = require("../utils/totals");
const { track } = require("../utils/analytics");
const { ToolError, MEALS, buildItems, createMealDraft } = require("./drafts");
const { issueConfirmToken, requireConfirmToken } = require("./confirmToken");

const MAX_MEALS = 50;
const MAX_ITEMS = 30;
const round1 = (value) => Math.round(value * 10) / 10;
const dateSchema = z.string().refine(isValidISODate, "data inválida (use YYYY-MM-DD, entre 2000 e um ano à frente)");
const nameSchema = z.string().trim().min(1).max(60);

function parse(schema, args) {
  const result = schema.safeParse(args);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ToolError(`Argumento inválido (${issue.path.join(".") || "raiz"}): ${issue.message}`);
  }
  return result.data;
}

const nameKey = (name) => normalizeText(name).replace(/\s+/g, " ").trim();

// Item de create_draft (food_id + quantity + unit, ou estimativa), igual ao do rascunho.
const itemSchema = z.object({
  meal: z.enum(MEALS),
  food_id: z.string().optional(),
  quantity: z.number().positive(),
  unit: z.string().min(1).max(40),
  label: z.string().min(1).max(120).optional(),
  kcal: z.number().min(0).optional(),
  protein_g: z.number().min(0).optional(),
  carbs_g: z.number().min(0).optional(),
  fat_g: z.number().min(0).optional(),
  alcohol_g: z.number().min(0).max(500).optional(),
});

const totalsOf = (items) => {
  const totals = calcTotals(items);
  return { kcal: round1(totals.kcal), protein_g: round1(totals.protein_g), carbs_g: round1(totals.carbs_g), fat_g: round1(totals.fat_g), ...(totals.alcohol_g > 0 && { alcohol_g: round1(totals.alcohol_g) }) };
};

const itemView = (item, index) => ({
  index,
  meal: item.meal,
  label: item.label,
  quantity: item.qty,
  unit: item.unit,
  kcal: round1(item.kcal),
  protein_g: round1(item.protein_g),
  carbs_g: round1(item.carbs_g),
  fat_g: round1(item.fat_g),
  ...(item.alcohol_g > 0 && { alcohol_g: round1(item.alcohol_g) }),
});

function mealView(meal, full) {
  return {
    meal_id: String(meal._id),
    name: meal.name,
    item_count: meal.items.length,
    totals: totalsOf(meal.items),
    ...(full
      ? { items: meal.items.map(itemView) }
      : { items_preview: meal.items.slice(0, 6).map((item) => `${item.qty} ${item.unit} ${item.label}`) }),
  };
}

// Itens de create_draft → itens guardados (valores calculados no servidor a partir do banco).
async function storedFromInputs(inputs, userId) {
  if (!inputs.length) throw new ToolError("Informe ao menos um item.");
  if (inputs.length > MAX_ITEMS) throw new ToolError(`No máximo ${MAX_ITEMS} itens por refeição.`);
  const built = await buildItems(inputs, userId);
  return built.map((item) => ({
    meal: item.meal,
    label: item.label,
    qty: item.qty,
    unit: item.unit,
    amount: item.amount,
    kcal: item.kcal,
    protein_g: item.protein_g,
    carbs_g: item.carbs_g,
    fat_g: item.fat_g,
    ...(item.alcohol_g > 0 && { alcohol_g: item.alcohol_g }),
    source: item.foodId ? "catalog" : "ai",
  }));
}

// Por meal_id ou por nome (exato; senão, parte do nome se for única).
// `exact`: ações destrutivas aceitam só o nome exato ou o meal_id, nunca parte do nome.
async function resolveMeal(userId, { meal_id: id, name }, { exact = false } = {}) {
  if (id) {
    if (!/^[a-f\d]{24}$/i.test(id)) throw new ToolError("meal_id inválido. Use list_meals.");
    const found = await SavedMeal.findOne({ _id: id, userId });
    if (!found) throw new ToolError("Refeição salva não encontrada. Use list_meals.");
    return found;
  }
  if (!name) throw new ToolError("Informe name ou meal_id (de list_meals).");
  const key = nameKey(name);
  const same = await SavedMeal.findOne({ userId, nameKey: key });
  if (same) return same;
  const all = await SavedMeal.find({ userId });
  if (exact) {
    throw new ToolError(
      `Não há refeição salva com o nome exato "${name}". Use o nome completo ou o meal_id de list_meals.${all.length ? ` As suas: ${all.map((meal) => meal.name).join(", ")}.` : ""}`,
    );
  }
  const partial = all.filter((meal) => meal.nameKey.includes(key) || key.includes(meal.nameKey));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    throw new ToolError(`"${name}" combina com mais de uma refeição salva: ${partial.map((meal) => meal.name).join(", ")}. Pergunte qual (ou use meal_id).`);
  }
  throw new ToolError(
    all.length
      ? `Não há refeição salva "${name}". As suas: ${all.map((meal) => meal.name).join(", ")}.`
      : "Você ainda não tem refeições salvas. Use save_meal para criar a primeira.",
  );
}

async function listMeals(ctx, rawArgs) {
  const args = parse(z.object({ name: z.string().max(60).optional(), meal_id: z.string().optional() }), rawArgs);
  if (args.name || args.meal_id) {
    const meal = await resolveMeal(ctx.userId, args);
    return { meal: mealView(meal, true), next: "Use log_meal para lançar no diário (gera rascunho), update_meal para editar ou delete_meal para excluir." };
  }
  const meals = await SavedMeal.find({ userId: ctx.userId }).sort({ updatedAt: -1 });
  return {
    count: meals.length,
    meals: meals.map((meal) => mealView(meal, false)),
    next: meals.length
      ? "list_meals com name traz os itens de uma refeição; log_meal lança no diário."
      : "Nenhuma refeição salva ainda. Para criar: save_meal com source_date (de um dia já registrado) ou items.",
  };
}

const saveSchema = z.object({
  name: nameSchema,
  source_date: dateSchema.optional(),
  meals: z.array(z.enum(MEALS)).max(6).optional(),
  indices: z.array(z.number().int().min(0)).max(60).optional(),
  items: z.array(itemSchema).max(MAX_ITEMS).optional(),
  replace: z.boolean().optional(),
  confirm_token: z.string().max(200).optional(),
});

async function saveMeal(ctx, rawArgs) {
  const args = parse(saveSchema, rawArgs);
  if (!args.source_date === !args.items?.length) {
    throw new ToolError("Informe source_date (salvar a partir de um dia já registrado) OU items, não os dois.");
  }
  const key = nameKey(args.name);
  if (!key) throw new ToolError("Dê um nome para a refeição.");

  let items;
  if (args.source_date) {
    const entry = await DiaryEntry.findOne({ userId: ctx.userId, date: args.source_date }).lean();
    let picked = (entry?.items || []).map((item, index) => ({ item, index }));
    if (!picked.length) throw new ToolError(`O dia ${args.source_date} não tem itens.`);
    if (args.indices?.length) {
      const missing = args.indices.find((index) => !picked.some((p) => p.index === index));
      if (missing !== undefined) throw new ToolError(`Não há item no índice ${missing} do dia ${args.source_date}. Use get_day.`);
      picked = picked.filter((p) => args.indices.includes(p.index));
    }
    if (args.meals?.length) picked = picked.filter(({ item }) => args.meals.includes(item.meal || "other"));
    if (!picked.length) throw new ToolError("Nenhum item corresponde aos filtros informados.");
    if (picked.length > MAX_ITEMS) throw new ToolError(`No máximo ${MAX_ITEMS} itens por refeição.`);
    items = picked.map(({ item }) => ({
      meal: MEALS.includes(item.meal) ? item.meal : "other",
      label: item.label,
      qty: item.qty,
      unit: item.unit,
      kcal: item.kcal,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
      ...(item.alcohol_g > 0 && { alcohol_g: item.alcohol_g }),
      source: item.source,
    }));
  } else {
    items = await storedFromInputs(args.items, ctx.userId);
  }

  const existing = await SavedMeal.findOne({ userId: ctx.userId, nameKey: key });
  if (existing && !args.replace) {
    throw new ToolError(`Já existe uma refeição salva chamada "${existing.name}". Use replace=true para substituí-la, update_meal para ajustá-la, ou escolha outro nome.`);
  }
  if (!existing && (await SavedMeal.countDocuments({ userId: ctx.userId })) >= MAX_MEALS) {
    throw new ToolError(`Limite de ${MAX_MEALS} refeições salvas. Exclua alguma com delete_meal.`);
  }

  if (existing && args.replace) {
    // Substituir apaga o conteúdo anterior: prévia e confirm_token antes de gravar.
    if (!args.confirm_token) {
      return {
        status: "needs_confirmation",
        will_replace: { name: existing.name, current_items: existing.items.length, current_kcal: totalsOf(existing.items).kcal, new_items: items.length, new_kcal: totalsOf(items).kcal },
        confirm_token: issueConfirmToken(ctx.userId, "save_meal", args),
        next: "Isto substitui a refeição salva atual. Pergunte ao usuário e, só depois do \"sim\" explícito, chame save_meal de novo com os MESMOS dados, replace=true e o confirm_token.",
      };
    }
    requireConfirmToken(ctx.userId, "save_meal", args, args.confirm_token);
  }

  const saved = existing
    ? await SavedMeal.findOneAndUpdate({ _id: existing._id }, { $set: { name: args.name, items } }, { new: true })
    : await SavedMeal.create({ userId: ctx.userId, name: args.name, nameKey: key, items });
  track(null, "saved_meal_saved", { userId: ctx.userId, props: { replaced: Boolean(existing), items: items.length, channel: "mcp" } });
  return { saved: true, replaced: Boolean(existing), meal: mealView(saved, true), next: "Para lançar no diário use log_meal (gera rascunho)." };
}

const updateSchema = z.object({
  name: z.string().max(60).optional(),
  meal_id: z.string().optional(),
  new_name: nameSchema.optional(),
  add_items: z.array(itemSchema).max(MAX_ITEMS).optional(),
  remove_indices: z.array(z.number().int().min(0)).max(MAX_ITEMS).optional(),
});

async function updateMeal(ctx, rawArgs) {
  const args = parse(updateSchema, rawArgs);
  if (!args.new_name && !args.add_items?.length && !args.remove_indices?.length) {
    throw new ToolError("Informe new_name, add_items e/ou remove_indices.");
  }
  const meal = await resolveMeal(ctx.userId, args);
  let items = meal.items.map((item) => item.toObject());
  if (args.remove_indices?.length) {
    const bad = args.remove_indices.find((index) => index >= items.length);
    if (bad !== undefined) throw new ToolError(`A refeição não tem item no índice ${bad}. Use list_meals com name.`);
    const drop = new Set(args.remove_indices);
    items = items.filter((_, index) => !drop.has(index));
  }
  if (args.add_items?.length) items = [...items, ...(await storedFromInputs(args.add_items, ctx.userId))];
  if (!items.length) throw new ToolError("A refeição ficaria sem itens. Para apagá-la use delete_meal.");
  if (items.length > MAX_ITEMS) throw new ToolError(`No máximo ${MAX_ITEMS} itens por refeição.`);

  const set = { items };
  if (args.new_name) {
    const key = nameKey(args.new_name);
    const clash = await SavedMeal.findOne({ userId: ctx.userId, nameKey: key, _id: { $ne: meal._id } });
    if (clash) throw new ToolError(`Já existe uma refeição salva chamada "${clash.name}".`);
    set.name = args.new_name;
    set.nameKey = key;
  }
  const updated = await SavedMeal.findOneAndUpdate({ _id: meal._id, userId: ctx.userId }, { $set: set }, { new: true });
  return { updated: true, meal: mealView(updated, true) };
}

async function deleteMeal(ctx, rawArgs) {
  const args = parse(z.object({ name: z.string().max(60).optional(), meal_id: z.string().optional(), confirm_token: z.string().max(200).optional() }), rawArgs);
  const meal = await resolveMeal(ctx.userId, args, { exact: true });
  const payload = { meal_id: String(meal._id) };
  if (!args.confirm_token) {
    return {
      status: "needs_confirmation",
      will_delete: { meal_id: String(meal._id), name: meal.name, items: meal.items.length, kcal: totalsOf(meal.items).kcal },
      confirm_token: issueConfirmToken(ctx.userId, "delete_meal", payload),
      next: "Pergunte ao usuário se pode excluir esta refeição salva (o diário não muda). Só depois do \"sim\" explícito chame delete_meal de novo com o mesmo name/meal_id e o confirm_token.",
    };
  }
  requireConfirmToken(ctx.userId, "delete_meal", payload, args.confirm_token);
  await SavedMeal.deleteOne({ _id: meal._id, userId: ctx.userId });
  track(null, "saved_meal_deleted", { userId: ctx.userId, props: { channel: "mcp" } });
  return { deleted: true, name: meal.name, items: meal.items.length };
}

const logSchema = z.object({
  name: z.string().max(60).optional(),
  meal_id: z.string().optional(),
  date: dateSchema.optional(),
  dates: z.array(dateSchema).max(14).optional(),
  meal: z.enum(MEALS).optional(),
  portions: z.number().optional(),
});

async function logMeal(ctx, rawArgs) {
  const args = parse(logSchema, rawArgs);
  const dates = [...(args.dates || []), ...(args.date ? [args.date] : [])];
  if (!dates.length) throw new ToolError("Informe date (ou dates) em YYYY-MM-DD.");
  const saved = await resolveMeal(ctx.userId, args);
  return createMealDraft(ctx, { saved, dates, slot: args.meal, portions: args.portions ?? 1 });
}

const DATE_PROP = { type: "string", description: "Data no formato YYYY-MM-DD." };
const MEAL_ENUM = { type: "string", enum: MEALS };
const REF_PROPS = {
  name: { type: "string", description: "Nome da refeição salva (exato, ou parte única dele)." },
  meal_id: { type: "string", description: "Id de list_meals (alternativa ao nome)." },
};

// Mesmo formato dos itens de create_draft.
const ITEM_SCHEMA = {
  type: "object",
  properties: {
    meal: { ...MEAL_ENUM, description: "breakfast, lunch, snack, dinner, supper ou other." },
    food_id: { type: "string", description: "id de search_food; omita só em estimativas." },
    quantity: { type: "number" },
    unit: { type: "string", description: "g, ml ou uma medida listada em search_food." },
    label: { type: "string", description: "Obrigatório em estimativas." },
    kcal: { type: "number", description: "Estimativa: kcal TOTAIS do item." },
    protein_g: { type: "number" },
    carbs_g: { type: "number" },
    fat_g: { type: "number" },
    alcohol_g: { type: "number", description: "Estimativa com álcool (cerveja, vinho, destilado): gramas de álcool do item. Conta 7 kcal/g nas kcal, sem ser carboidrato." },
  },
  required: ["meal", "quantity", "unit"],
};

const definitions = [
  {
    name: "list_meals",
    description:
      "Lista as refeições salvas do usuário (\"meu café\", \"marmita\"), com total de kcal e macros e uma prévia dos itens. Com name (ou meal_id) devolve uma refeição com todos os itens.",
    parameters: { type: "object", properties: REF_PROPS },
  },
  {
    name: "save_meal",
    description:
      "Salva uma refeição com nome para repetir depois. Duas fontes (use UMA): source_date (+ meals e/ou indices de get_day) para salvar o que já foi registrado num dia, ou items no formato de create_draft (food_id + quantity + unit, ou estimativa). Os valores são os de agora e ficam guardados. Nome repetido exige replace=true, que SUBSTITUI a refeição existente em dois passos (a prévia devolve um confirm_token; só depois do \"sim\" do usuário chame de novo com os mesmos dados e o confirm_token). Limite de 50 refeições e 30 itens. Não mexe no diário.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nome da refeição (até 60 caracteres)." },
        source_date: { ...DATE_PROP, description: "Salvar a partir deste dia já registrado." },
        meals: { type: "array", items: MEAL_ENUM, description: "Com source_date: só estas refeições do dia." },
        indices: { type: "array", items: { type: "integer", minimum: 0 }, description: "Com source_date: só estes itens (índices de get_day)." },
        items: { type: "array", items: ITEM_SCHEMA, description: "Alternativa a source_date." },
        replace: { type: "boolean", description: "Substituir uma refeição salva com o mesmo nome (em dois passos, com confirm_token)." },
        confirm_token: { type: "string", description: "Token da prévia de substituição." },
      },
      required: ["name"],
    },
  },
  {
    name: "update_meal",
    description:
      "Edita uma refeição salva: renomear (new_name), acrescentar itens (add_items, formato de create_draft) e/ou remover itens por índice (remove_indices, de list_meals com name). Não muda a quantidade de um item: remova e adicione de novo. Não mexe no diário.",
    parameters: {
      type: "object",
      properties: {
        ...REF_PROPS,
        new_name: { type: "string" },
        add_items: { type: "array", items: ITEM_SCHEMA },
        remove_indices: { type: "array", items: { type: "integer", minimum: 0 } },
      },
    },
  },
  {
    name: "delete_meal",
    description:
      "Exclui uma refeição salva em DOIS passos (o diário não é afetado): a primeira chamada devolve o que será excluído e um confirm_token; só depois do \"sim\" explícito do usuário chame de novo com o mesmo name e o confirm_token. Aceita só o nome EXATO ou o meal_id, nunca parte do nome.",
    parameters: { type: "object", properties: { ...REF_PROPS, confirm_token: { type: "string" } } },
  },
  {
    name: "log_meal",
    description:
      "Lança uma refeição salva no diário: cria um RASCUNHO (não grava) em date ou dates (até 14, passados ou futuros). meal troca a refeição do dia de todos os itens (ex.: salvou como café mas vai comer no lanche); portions (0,25 a 10) escala a porção (ex.: 0.5 = metade, 2 = dobro). Mostre o rascunho e só chame confirm_draft depois do sim explícito do usuário.",
    parameters: {
      type: "object",
      properties: {
        ...REF_PROPS,
        date: DATE_PROP,
        dates: { type: "array", items: DATE_PROP, maxItems: 14 },
        meal: { ...MEAL_ENUM, description: "Opcional: refeição do dia para todos os itens." },
        portions: { type: "number", description: "Multiplicador da porção (padrão 1)." },
      },
    },
  },
];

const handlers = {
  list_meals: (ctx, args) => listMeals(ctx, args),
  save_meal: (ctx, args) => saveMeal(ctx, args),
  update_meal: (ctx, args) => updateMeal(ctx, args),
  delete_meal: (ctx, args) => deleteMeal(ctx, args),
  log_meal: (ctx, args) => logMeal(ctx, args),
};

module.exports = { definitions, handlers };
