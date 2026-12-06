// Rascunhos do assistente: o que ele propõe é guardado aqui e só chega ao diário
// quando o usuário confirma. Vale para qualquer canal (chat do app, MCP).

const AssistantDraft = require("../models/AssistantDraft");
const DiaryEntry = require("../models/DiaryEntry");
const FoodItem = require("../models/FoodItem");
const WeightEntry = require("../models/WeightEntry");
const { ensureISODate, shiftISODate } = require("../utils/dates");
const { calcTotals } = require("../utils/totals");
const { normalizeText, visibleFoodFilter } = require("../utils/foodSearch");
const { track } = require("../utils/analytics");
const { effectiveMeasures } = require("../utils/defaultMeasures");
const { weekBalanceChange, draftDeltas } = require("./weekBalance");
const { newItemId, dayRev, loadEntriesWithIds } = require("../utils/itemIds");

const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
const AUDIT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // confirmado: fica para auditoria e desfazer
const STALE_CONFIRM_MS = 60 * 1000; // "confirming" parado há mais que isso = processo morreu
const MAX_ITEMS = 30;
const MAX_AMOUNT = 3000; // g ou ml em um único item
const MEALS = ["breakfast", "lunch", "snack", "dinner", "supper", "other"];

// Erro que o modelo pode ler e corrigir (argumento ruim); não derruba a conversa.
class ToolError extends Error {}

const round1 = (value) => Math.round(value * 10) / 10;
const round2 = (value) => Math.round(value * 100) / 100;

const macros = (source) => ({
  kcal: round1(source.kcal),
  protein_g: round1(source.protein_g),
  carbs_g: round1(source.carbs_g),
  fat_g: round1(source.fat_g),
  ...(source.alcohol_g > 0 && { alcohol_g: round1(source.alcohol_g) }),
});

function parseDate(value, field = "date") {
  try {
    return ensureISODate(value);
  } catch {
    throw new ToolError(`${field} inválida: use YYYY-MM-DD.`);
  }
}

// Converte "3 fatias" de um alimento do banco em gramas/ml e nos macros.
function portionFromFood(food, quantity, unit) {
  const base = food.unit || "g";
  const wanted = normalizeText(unit);
  let amount;
  let unitLabel;
  if (wanted === base) {
    amount = quantity;
    unitLabel = base;
  } else {
    const measures = effectiveMeasures(food);
    const measure = measures.find((m) => normalizeText(m.label) === wanted);
    if (!measure) {
      const options = [base, ...measures.map((m) => m.label)].join(", ");
      throw new ToolError(`Unidade "${unit}" não existe para "${food.name}". Use uma destas: ${options}.`);
    }
    amount = quantity * measure.amount;
    unitLabel = measure.label;
  }
  // "2 bananas" não pode virar 2 g: números pequenos em g/ml quase sempre são contagem.
  if (unitLabel === base && quantity < 5) {
    throw new ToolError(
      `"${food.name}": ${quantity} ${base} parece uma contagem de unidades. Use uma medida (${(food.measures || []).map((m) => m.label).join(", ") || "nenhuma cadastrada"}) ou o peso real em ${base}.`,
    );
  }
  if (amount > MAX_AMOUNT) {
    throw new ToolError(`Quantidade grande demais para "${food.name}" (${Math.round(amount)} ${base}). Confira a unidade.`);
  }
  const factor = amount / (food.portion || 100);
  return {
    label: food.brand ? `${food.name} (${food.brand})` : food.name,
    qty: quantity,
    unit: unitLabel,
    amount: round1(amount),
    kcal: food.calories * factor,
    protein_g: food.protein * factor,
    carbs_g: food.carbs * factor,
    fat_g: food.fat * factor,
    ...(food.alcohol > 0 && { alcohol_g: food.alcohol * factor }),
    foodId: String(food._id),
    estimated: false,
  };
}

// Estimativa que não veio do banco: as calorias precisam bater com os macros.
function portionFromEstimate(item) {
  const { label, quantity, unit, kcal, protein_g, carbs_g, fat_g, alcohol_g } = item;
  if (!label || [kcal, protein_g, carbs_g, fat_g].some((v) => typeof v !== "number")) {
    throw new ToolError("Item sem food_id precisa de label, kcal, protein_g, carbs_g e fat_g.");
  }
  if (kcal > 5000) throw new ToolError(`"${label}": ${kcal} kcal é irreal para um item.`);
  if (alcohol_g !== undefined && (typeof alcohol_g !== "number" || !Number.isFinite(alcohol_g) || alcohol_g < 0 || alcohol_g > 500)) {
    throw new ToolError(`"${label}": alcohol_g inválido (0 a 500 g).`);
  }
  // Álcool: 7 kcal/g, sem contar como carboidrato.
  const estimated = 4 * protein_g + 4 * carbs_g + 9 * fat_g + 7 * (alcohol_g || 0);
  if (kcal > estimated * 1.35 + 40 || kcal < estimated * 0.65 - 40) {
    throw new ToolError(
      `"${label}": ${kcal} kcal não bate com os macros (≈${Math.round(estimated)} kcal). Corrija os números.`,
    );
  }
  return { label, qty: quantity, unit, kcal, protein_g, carbs_g, fat_g, ...(alcohol_g > 0 && { alcohol_g }), estimated: true };
}

async function buildItems(inputs, userId) {
  const ids = [...new Set(inputs.map((i) => i.food_id).filter(Boolean))];
  const invalid = ids.find((id) => !/^[a-f\d]{24}$/i.test(id));
  if (invalid) throw new ToolError(`food_id "${invalid}" é inválido. Copie o food_id de search_food sem alterar.`);
  const foods = ids.length ? await FoodItem.find({ _id: { $in: ids }, ...visibleFoodFilter(userId) }).lean() : [];
  const byId = new Map(foods.map((food) => [String(food._id), food]));

  return inputs.map((input) => {
    const meal = MEALS.includes(input.meal) ? input.meal : "other";
    if (input.food_id) {
      const food = byId.get(input.food_id);
      if (!food) throw new ToolError(`food_id ${input.food_id} não existe. Busque o alimento de novo.`);
      return { meal, ...portionFromFood(food, input.quantity, input.unit), ...(input.photo && { photoEstimate: true }) };
    }
    return { meal, ...portionFromEstimate(input), ...(input.photo && { photoEstimate: true }) };
  });
}

// Erro de conflito estruturado: o agente lê `conflicts` e refaz o rascunho com dados atuais.
function conflictError(conflicts, message) {
  const err = new Error(
    message || "O diário mudou depois que este rascunho foi criado. Nada foi gravado.",
  );
  err.status = 409;
  err.payload = {
    code: "conflict",
    conflicts,
    next: "Chame get_day nas datas indicadas e crie um rascunho novo com os dados atuais; este rascunho não pode mais ser confirmado.",
  };
  return err;
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Remoções e alterações de itens já registrados. Cada item é resolvido para o id persistente
// (item_id, ou o índice de get_day convertido em id), e a "versão" do dia é guardada para
// detectar mudanças entre a proposta e a confirmação.
async function buildOps(userId, removeItems = [], updateItems = []) {
  const refs = [...removeItems, ...updateItems];
  const dates = [...new Set(refs.map((ref) => parseDate(ref.date, "date")))];
  const entries = dates.length ? await loadEntriesWithIds(userId, dates) : new Map();

  const locate = (ref, field) => {
    const date = parseDate(ref.date, `${field}.date`);
    if (ref.item_id == null && ref.index == null) {
      throw new ToolError(`${field}: informe item_id (de get_day) ou index.`);
    }
    const items = entries.get(date)?.items || [];
    const index = ref.item_id != null ? items.findIndex((item) => item.iid === ref.item_id) : ref.index;
    const item = items[index];
    if (!item) {
      throw new ToolError(
        ref.item_id != null
          ? `Não há item ${ref.item_id} no dia ${date}. Use get_day.`
          : `Não há item no índice ${ref.index} do dia ${date}. Use get_day.`,
      );
    }
    return { date, item, index };
  };

  const removals = removeItems.map((ref) => {
    const { date, item, index } = locate(ref, "remove_items");
    return { date, itemId: item.iid, index, label: item.label, kcal: item.kcal };
  });
  const updates = updateItems.map((ref) => {
    const { date, item, index } = locate(ref, "update_items");
    if (ref.quantity == null && !ref.meal) throw new ToolError("update_items: informe quantity e/ou meal.");
    if (ref.meal && !MEALS.includes(ref.meal)) throw new ToolError(`update_items: meal inválida (${MEALS.join(", ")}).`);
    let after = { qty: item.qty, kcal: item.kcal, protein_g: item.protein_g, carbs_g: item.carbs_g, fat_g: item.fat_g, alcohol_g: item.alcohol_g || 0 };
    if (ref.quantity != null) {
      if (!(ref.quantity > 0)) throw new ToolError("update_items: quantity precisa ser maior que zero.");
      if (!(item.qty > 0)) throw new ToolError(`O item "${item.label}" não tem quantidade válida para recalcular; remova e adicione de novo.`);
      if (["g", "ml"].includes(item.unit) && ref.quantity > MAX_AMOUNT) {
        throw new ToolError(`Quantidade acima de ${MAX_AMOUNT} ${item.unit} em um único item.`);
      }
      // A unidade não muda: os valores escalam de forma proporcional (determinístico).
      const factor = ref.quantity / item.qty;
      after = {
        qty: ref.quantity,
        kcal: round2(item.kcal * factor),
        protein_g: round2(item.protein_g * factor),
        carbs_g: round2(item.carbs_g * factor),
        fat_g: round2(item.fat_g * factor),
        alcohol_g: round2((item.alcohol_g || 0) * factor),
      };
    }
    return {
      date,
      itemId: item.iid,
      index,
      label: item.label,
      unit: item.unit,
      meal: item.meal || "other",
      newMeal: ref.meal || undefined,
      before: { qty: item.qty, kcal: item.kcal, protein_g: item.protein_g, carbs_g: item.carbs_g, fat_g: item.fat_g, alcohol_g: item.alcohol_g || 0 },
      after,
    };
  });

  const ids = [...removals, ...updates].map((op) => `${op.date}:${op.itemId}`);
  if (new Set(ids).size !== ids.length) {
    throw new ToolError("remove_items/update_items repetem o mesmo item (ou removem e alteram o mesmo item).");
  }
  const baseRevs = dates.map((date) => ({ date, rev: dayRev(entries.get(date)?.items || []) }));
  return { removals, updates, baseRevs, dates };
}

// Item novo com o mesmo nome de um que o dia já tem, sem remoção correspondente:
// quase sempre é uma correção esquecida (o item antigo ficaria duplicado).
function duplicateWarnings(draft, dayItems) {
  const removed = new Set(draft.removals.filter((r) => r.date === draft.date).map((r) => r.index));
  const warnings = [];
  draft.items.filter((item) => (item.date || draft.date) === draft.date).forEach((item) => {
    const index = dayItems.findIndex(
      (existing, i) =>
        !removed.has(i) && normalizeText(existing.label) === normalizeText(item.label),
    );
    if (index >= 0) {
      warnings.push(
        `"${item.label}" já está no dia (índice ${index}, ${dayItems[index].qty} ${dayItems[index].unit}). Se for uma correção, crie o rascunho de novo com remove_items [{date:"${draft.date}", index:${index}}]; se for outra porção, ignore este aviso.`,
      );
    }
  });
  return warnings;
}

// Variação de kcal de um dia causada por remoções e alterações do rascunho.
const opsDelta = (draft, date) =>
  draft.updates.filter((u) => u.date === date).reduce((sum, u) => sum + (u.after.kcal - u.before.kcal), 0) -
  draft.removals.filter((r) => r.date === date).reduce((sum, r) => sum + r.kcal, 0);

function summarizeDraft(draft, dayBefore, dayItems = [], entriesByDate = null) {
  const added = calcTotals(draft.items);
  const dates = [
    ...new Set([
      ...draft.items.map((item) => item.date || draft.date),
      ...draft.removals.map((r) => r.date),
      ...draft.updates.map((u) => u.date),
    ]),
  ].sort();
  const multi = dates.length > 1 || draft.onlyEmptyDays || dates.some((date) => date !== draft.date);

  // Vários dias: um bloco por data, com o que o dia já tinha.
  const days = multi
    ? dates.map((date) => {
        const list = draft.items.filter((item) => (item.date || draft.date) === date);
        const before = calcTotals(entriesByDate?.[date]?.items || []);
        const totals = calcTotals(list);
        return {
          date,
          items: list.length,
          totals: macros(totals),
          day_kcal_before: round1(before.kcal),
          day_kcal_after: round1(before.kcal + totals.kcal + opsDelta(draft, date)),
        };
      })
    : undefined;

  return {
    draft_id: String(draft._id),
    date: draft.date,
    ...(multi ? { days, only_empty_days: Boolean(draft.onlyEmptyDays) } : {}),
    items: draft.items.map((item) => ({
      ...(multi ? { date: item.date || draft.date } : {}),
      meal: item.meal,
      label: item.label,
      quantity: item.qty,
      unit: item.unit,
      approx_amount: item.amount ?? null,
      ...macros(item),
      estimated: item.estimated,
      ...(item.photoEstimate && { photo_estimate: true }),
    })),
    removals: draft.removals.map(({ date, itemId, index, label, kcal }) => ({ date, item_id: itemId, index, label, kcal })),
    updates: draft.updates.map((u) => ({
      date: u.date,
      item_id: u.itemId,
      label: u.label,
      unit: u.unit,
      quantity_before: u.before.qty,
      quantity_after: u.after.qty,
      meal_after: u.newMeal || u.meal,
      kcal_before: round1(u.before.kcal),
      kcal_after: round1(u.after.kcal),
      protein_g_after: round1(u.after.protein_g),
      carbs_g_after: round1(u.after.carbs_g),
      fat_g_after: round1(u.after.fat_g),
    })),
    weight_kg: draft.weight?.kg ?? null,
    totals: macros(added),
    ...(multi
      ? {}
      : { day_kcal_before: round1(dayBefore.kcal), day_kcal_after: round1(dayBefore.kcal + added.kcal + opsDelta(draft, draft.date)) }),
    status: draft.status,
    warnings: duplicateWarnings(draft, dayItems),
  };
}

// Junta o saldo semanal antes/depois e o aviso de excesso ao resumo do rascunho.
async function withWeekBalance(userId, draft, summary) {
  const balance = await weekBalanceChange(userId, draftDeltas(draft));
  const warnings = [...(summary.warnings || []), ...(balance.week_warnings || [])];
  return { ...summary, ...balance, warnings };
}

async function createDraft(ctx, args) {
  const date = parseDate(args.date);
  const inputs = args.items || [];
  if (inputs.length > MAX_ITEMS) throw new ToolError(`No máximo ${MAX_ITEMS} itens por rascunho.`);

  const items = await buildItems(inputs, ctx.userId);
  const ops = await buildOps(ctx.userId, args.remove_items || [], args.update_items || []);

  let weight;
  if (args.weight_kg != null) {
    const weightDate = parseDate(args.weight_date || date, "weight_date");
    if (weightDate > shiftISODate(new Date().toISOString().slice(0, 10), 1)) {
      throw new ToolError("Não dá para registrar o peso de um dia futuro.");
    }
    if (args.weight_kg < 30 || args.weight_kg > 300) throw new ToolError("Peso fora do intervalo 30–300 kg.");
    weight = { date: weightDate, kg: round1(args.weight_kg) };
  }
  if (!items.length && !ops.removals.length && !ops.updates.length && !weight) {
    throw new ToolError("Rascunho vazio: informe items, remove_items, update_items ou weight_kg.");
  }

  // Um rascunho novo na mesma conversa substitui o anterior ainda pendente.
  if (ctx.conversationId) {
    await AssistantDraft.updateMany(
      { userId: ctx.userId, conversationId: ctx.conversationId, status: "pending" },
      { $set: { status: "superseded" } },
    );
  }

  const draft = await AssistantDraft.create({
    userId: ctx.userId,
    conversationId: ctx.conversationId,
    channel: ctx.channel || "app",
    date,
    items,
    removals: ops.removals,
    updates: ops.updates,
    baseRevs: ops.baseRevs,
    weight,
    expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
  });

  const entries = await loadEntriesWithIds(ctx.userId, [date, ...ops.dates]);
  const entry = entries.get(date);
  const summary = summarizeDraft(draft, calcTotals(entry?.items || []), entry?.items || [], Object.fromEntries(entries));
  return withWeekBalance(ctx.userId, draft, summary);
}

const MAX_DAYS = 14;
const MAX_TOTAL_ITEMS = 250;

// Rascunho com itens em várias datas. Com onlyEmptyDays, datas que já têm registro ficam
// de fora (e são conferidas de novo ao confirmar). `days`: [{ date, items }] no formato de create_draft.
async function createMultiDayDraft(ctx, { days = [], onlyEmptyDays = false, removeItems = [], updateItems = [] }) {
  const ops = await buildOps(ctx.userId, removeItems, updateItems);
  const hasOps = ops.removals.length > 0 || ops.updates.length > 0;
  if (!days.length && !hasOps) throw new ToolError("Informe ao menos um dia (days) ou itens para remover/alterar.");
  if (days.length > MAX_DAYS) throw new ToolError(`No máximo ${MAX_DAYS} dias por rascunho.`);
  const dates = days.map((day) => parseDate(day.date, "days.date"));
  if (new Set(dates).size !== dates.length) throw new ToolError("days repete a mesma data.");
  if (days.some((day) => !day.items?.length || day.items.length > MAX_ITEMS)) {
    throw new ToolError(`Cada dia precisa de 1 a ${MAX_ITEMS} itens.`);
  }
  if (days.reduce((sum, day) => sum + day.items.length, 0) > MAX_TOTAL_ITEMS) {
    throw new ToolError(`No máximo ${MAX_TOTAL_ITEMS} itens no total.`);
  }

  const entriesByDate = Object.fromEntries(await loadEntriesWithIds(ctx.userId, [...dates, ...ops.dates]));

  const skipped = [];
  const kept = [];
  days.forEach((day, index) => {
    const existing = entriesByDate[dates[index]];
    if (onlyEmptyDays && existing?.items?.length) {
      skipped.push({ date: dates[index], existing_kcal: round1(calcTotals(existing.items).kcal) });
    } else {
      kept.push({ date: dates[index], items: day.items });
    }
  });
  if (!kept.length && !hasOps) {
    throw new ToolError("Todos esses dias já têm registro, então não há nada a preencher.");
  }

  const built = await buildItems(kept.flatMap((day) => day.items), ctx.userId);
  const items = [];
  let cursor = 0;
  for (const day of kept) {
    for (let i = 0; i < day.items.length; i += 1) items.push({ ...built[cursor++], date: day.date });
  }

  const draft = await AssistantDraft.create({
    userId: ctx.userId,
    channel: ctx.channel || "mcp",
    date: [...kept.map((day) => day.date), ...ops.dates].sort()[0],
    items,
    removals: ops.removals,
    updates: ops.updates,
    baseRevs: ops.baseRevs,
    onlyEmptyDays,
    expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
  });
  return withWeekBalance(ctx.userId, draft, { ...summarizeDraft(draft, { kcal: 0 }, [], entriesByDate), skipped_days: skipped });
}

// Copia itens de um dia para outros dias. Os itens vão como estão (já validados quando
// foram registrados). Com `replace`, o que os dias de destino já tinham sai no mesmo rascunho
// (só as refeições copiadas, se `meals` for informado).
async function createCopyDraft(ctx, { sourceDate, targetDates, meals, indices, replace = false }) {
  const source = parseDate(sourceDate, "source_date");
  const dates = [...new Set(targetDates.map((date) => parseDate(date, "target_dates")))].filter((date) => date !== source).sort();
  if (!dates.length) throw new ToolError("Informe ao menos um dia de destino diferente do dia de origem.");
  if (dates.length > MAX_DAYS) throw new ToolError(`No máximo ${MAX_DAYS} dias de destino por rascunho.`);

  const sourceEntry = await DiaryEntry.findOne({ userId: ctx.userId, date: source }).lean();
  let picked = (sourceEntry?.items || []).map((item, index) => ({ item, index }));
  if (!picked.length) throw new ToolError(`O dia ${source} não tem itens para copiar.`);
  if (indices?.length) {
    const missing = indices.find((index) => !picked.some((entry) => entry.index === index));
    if (missing !== undefined) throw new ToolError(`Não há item no índice ${missing} do dia ${source}. Use get_day.`);
    picked = picked.filter((entry) => indices.includes(entry.index));
  }
  if (meals?.length) picked = picked.filter(({ item }) => meals.includes(item.meal || "other"));
  if (!picked.length) throw new ToolError("Nenhum item corresponde aos filtros informados.");
  if (picked.length * dates.length > MAX_TOTAL_ITEMS) throw new ToolError(`No máximo ${MAX_TOTAL_ITEMS} itens no total.`);

  const entriesByDate = Object.fromEntries(await loadEntriesWithIds(ctx.userId, dates));

  const items = [];
  const removals = [];
  for (const date of dates) {
    for (const { item } of picked) {
      items.push({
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
        estimated: Boolean(item.estimated),
        ...(item.photoEstimate && { photoEstimate: true }),
        date,
      });
    }
    if (replace) {
      (entriesByDate[date]?.items || []).forEach((existing, index) => {
        if (meals?.length && !meals.includes(existing.meal || "other")) return;
        removals.push({ date, itemId: existing.iid, index, label: existing.label, kcal: existing.kcal });
      });
    }
  }

  const removalDates = [...new Set(removals.map((removal) => removal.date))];

  const draft = await AssistantDraft.create({
    userId: ctx.userId,
    channel: ctx.channel || "mcp",
    date: dates[0],
    items,
    removals,
    baseRevs: removalDates.map((date) => ({ date, rev: dayRev(entriesByDate[date]?.items || []) })),
    expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
  });
  const summary =
    dates.length === 1
      ? summarizeDraft(draft, calcTotals(entriesByDate[dates[0]]?.items || []), entriesByDate[dates[0]]?.items || [])
      : summarizeDraft(draft, { kcal: 0 }, [], entriesByDate);
  return withWeekBalance(ctx.userId, draft, { ...summary, copied_from: { date: source, items: picked.length }, replace });
}

// Lança uma refeição salva (itens já com valores) em uma ou mais datas. `portions` escala
// quantidade e macros; `slot` troca a refeição do dia (café, almoço...) de todos os itens.
async function createMealDraft(ctx, { saved, dates: rawDates, slot, portions = 1 }) {
  const dates = [...new Set(rawDates.map((date) => parseDate(date)))].sort();
  if (!dates.length) throw new ToolError("Informe a data (date ou dates).");
  if (dates.length > MAX_DAYS) throw new ToolError(`No máximo ${MAX_DAYS} dias por rascunho.`);
  if (!(portions >= 0.25 && portions <= 10)) throw new ToolError("portions precisa estar entre 0,25 e 10.");
  if (slot && !MEALS.includes(slot)) throw new ToolError(`meal inválida (${MEALS.join(", ")}).`);
  if (saved.items.length * dates.length > MAX_TOTAL_ITEMS) throw new ToolError(`No máximo ${MAX_TOTAL_ITEMS} itens no total.`);

  const entries = await DiaryEntry.find({ userId: ctx.userId, date: { $in: dates } }).lean();
  const entriesByDate = Object.fromEntries(entries.map((entry) => [entry.date, entry]));

  const items = [];
  for (const date of dates) {
    for (const item of saved.items) {
      items.push({
        meal: slot || (MEALS.includes(item.meal) ? item.meal : "other"),
        label: item.label,
        qty: round2(item.qty * portions),
        unit: item.unit,
        amount: item.amount ? round1(item.amount * portions) : undefined,
        kcal: round2(item.kcal * portions),
        protein_g: round2(item.protein_g * portions),
        carbs_g: round2(item.carbs_g * portions),
        fat_g: round2(item.fat_g * portions),
        ...(item.alcohol_g > 0 && { alcohol_g: round2(item.alcohol_g * portions) }),
        source: item.source,
        estimated: item.source === "ai",
        date,
      });
    }
  }

  const draft = await AssistantDraft.create({
    userId: ctx.userId,
    channel: ctx.channel || "mcp",
    date: dates[0],
    items,
    expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
  });
  const summary =
    dates.length === 1
      ? summarizeDraft(draft, calcTotals(entriesByDate[dates[0]]?.items || []), entriesByDate[dates[0]]?.items || [])
      : summarizeDraft(draft, { kcal: 0 }, [], entriesByDate);
  return withWeekBalance(ctx.userId, draft, { ...summary, saved_meal: { meal_id: String(saved._id), name: saved.name }, portions });
}

async function loadPendingDraft(userId, draftId) {
  const draft = await AssistantDraft.findOne({
    _id: draftId,
    userId,
    status: "pending",
    expiresAt: { $gt: new Date() },
  });
  if (!draft) {
    const err = new Error("Rascunho não encontrado, expirado ou já resolvido.");
    err.status = 404;
    throw err;
  }
  return draft;
}

// Estado anterior dos dias e do peso: restaura o que o rascunho gravou (rollback e desfazer).
async function restoreDays(userId, snapshot, dates) {
  for (const date of dates) {
    const day = snapshot?.days?.find((entry) => entry.date === date);
    if (!day) continue;
    if (day.existed) {
      await DiaryEntry.updateOne({ userId, date }, { $set: { items: day.items, totals: calcTotals(day.items) } });
    } else {
      await DiaryEntry.deleteOne({ userId, date });
    }
  }
}

// Só mexe no peso se ele ainda for o que este rascunho gravou.
async function restoreWeight(userId, snapshot, draftKg) {
  const weight = snapshot?.weight;
  if (!weight) return false;
  const current = await WeightEntry.findOne({ userId, date: weight.date }).lean();
  if (!current || current.weightKg !== draftKg) return false;
  if (weight.existed) await WeightEntry.updateOne({ userId, date: weight.date }, { $set: { weightKg: weight.kg } });
  else await WeightEntry.deleteOne({ userId, date: weight.date });
  return true;
}

// Reverte o que uma confirmação interrompida/falha já gravou. `retryable`: volta a pendente.
async function rollbackDraft(draftId, reason, retryable) {
  const draft = await AssistantDraft.findById(draftId);
  if (!draft) return;
  await restoreDays(draft.userId, draft.snapshot, draft.appliedDates);
  if (draft.weight) await restoreWeight(draft.userId, draft.snapshot, draft.weight.kg);
  await AssistantDraft.updateOne(
    { _id: draftId },
    {
      $set: { status: retryable ? "pending" : "failed", failReason: reason, appliedDates: [] },
      $unset: { snapshot: 1, confirmingAt: 1 },
    },
  );
}

const STATUS_TEXT = {
  discarded: "descartado",
  superseded: "substituído por um rascunho mais novo",
  undone: "desfeito",
  failed: "revertido por uma falha",
};

// Outra chamada está confirmando o mesmo rascunho: espera o resultado em vez de falhar.
async function waitForConfirmation(draftId, userId) {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const current = await AssistantDraft.findOne({ _id: draftId, userId }).lean();
    if (current?.status === "confirmed") return { ...current.result, already_confirmed: true };
    if (current?.status !== "confirming") break;
  }
  throw httpError(409, "Este rascunho está sendo confirmado agora. Consulte get_day antes de tentar de novo.");
}

const isObjectId = (value) => /^[a-f\d]{24}$/i.test(String(value));

// Aplica o rascunho ao diário, de forma idempotente e com rollback:
// confirmar de novo devolve o mesmo resultado; se a gravação falhar no meio, o que já foi
// gravado volta ao estado anterior. Totais sempre recalculados no servidor.
async function confirmDraft(userId, draftId) {
  if (!isObjectId(draftId)) throw httpError(404, "Rascunho não encontrado, expirado ou já resolvido.");
  const draft = await AssistantDraft.findOne({ _id: draftId, userId });
  if (!draft) throw httpError(404, "Rascunho não encontrado, expirado ou já resolvido.");

  if (draft.status === "confirmed") return { ...draft.result, already_confirmed: true };
  if (draft.status === "confirming") {
    if (Date.now() - draft.confirmingAt.getTime() < STALE_CONFIRM_MS) return waitForConfirmation(draft._id, userId);
    await rollbackDraft(draft._id, "Confirmação anterior interrompida.", false);
    throw httpError(409, "A confirmação anterior foi interrompida e desfeita; nada ficou gravado. Peça um novo rascunho.");
  }
  if (draft.status !== "pending") {
    throw httpError(409, `Este rascunho foi ${STATUS_TEXT[draft.status] || "encerrado"} e não pode ser confirmado.`);
  }
  if (draft.expiresAt <= new Date()) throw httpError(404, "Rascunho expirado. Peça um novo.");
  if (draft.removals.some((r) => !r.itemId)) {
    throw httpError(409, "Este rascunho é de uma versão anterior e não pode ser confirmado. Peça um novo.");
  }

  const itemsByDate = new Map();
  for (const item of draft.items) {
    const date = item.date || draft.date;
    itemsByDate.set(date, [...(itemsByDate.get(date) || []), item]);
  }
  const opDates = new Set([...draft.removals.map((r) => r.date), ...draft.updates.map((u) => u.date)]);
  const affected = [...new Set([...itemsByDate.keys(), ...opDates])].sort();
  const current = await loadEntriesWithIds(userId, affected);

  // Dias com remoção/alteração: se mudaram desde a proposta, nada é gravado.
  const conflicts = [];
  for (const date of opDates) {
    const items = current.get(date)?.items || [];
    const base = draft.baseRevs.find((entry) => entry.date === date);
    if (base && base.rev === dayRev(items)) continue;
    const refs = [...draft.removals, ...draft.updates].filter((op) => op.date === date);
    conflicts.push({
      date,
      reason: "day_changed",
      current_kcal: round1(calcTotals(items).kcal),
      items: refs.map((op) => ({
        item_id: op.itemId,
        label: op.label,
        status: items.some((item) => item.iid === op.itemId) ? "present" : "missing",
      })),
    });
  }
  if (conflicts.length) throw conflictError(conflicts);

  const snapshot = {
    days: affected.map((date) => ({
      date,
      existed: Boolean(current.get(date)),
      items: current.get(date)?.items || [],
    })),
  };
  if (draft.weight) {
    const existing = await WeightEntry.findOne({ userId, date: draft.weight.date }).lean();
    snapshot.weight = { date: draft.weight.date, existed: Boolean(existing), kg: existing?.weightKg ?? null };
  }

  // Reivindica o rascunho (e guarda o snapshot) numa só escrita: só uma chamada passa daqui.
  const claimed = await AssistantDraft.findOneAndUpdate(
    { _id: draft._id, userId, status: "pending", expiresAt: { $gt: new Date() } },
    { $set: { status: "confirming", confirmingAt: new Date(), snapshot, appliedDates: [] } },
  );
  if (!claimed) return confirmDraft(userId, draftId);

  const written = [];
  const skippedDays = [];
  try {
    for (const date of affected) {
      const entry = current.get(date);
      let items = (entry?.items || []).map((item) => ({ ...item }));
      const list = itemsByDate.get(date) || [];
      // Rascunho de dias vazios: o dia pode ter sido preenchido depois de proposto.
      if (draft.onlyEmptyDays && !opDates.has(date) && items.length) {
        skippedDays.push({ date, existing_kcal: round1(calcTotals(items).kcal) });
        continue;
      }
      const removedIds = new Set(draft.removals.filter((r) => r.date === date).map((r) => r.itemId));
      items = items.filter((item) => !removedIds.has(item.iid));
      for (const update of draft.updates.filter((u) => u.date === date)) {
        const target = items.find((item) => item.iid === update.itemId);
        if (update.after.qty !== update.before.qty) {
          Object.assign(target, {
            qty: update.after.qty,
            kcal: update.after.kcal,
            protein_g: update.after.protein_g,
            carbs_g: update.after.carbs_g,
            fat_g: update.after.fat_g,
            alcohol_g: update.after.alcohol_g || 0,
          });
        }
        if (update.newMeal) target.meal = update.newMeal;
      }
      for (const item of list) {
        items.push({
          iid: newItemId(),
          label: item.label,
          qty: item.qty,
          unit: item.unit,
          meal: item.meal,
          kcal: round2(item.kcal),
          protein_g: round2(item.protein_g),
          carbs_g: round2(item.carbs_g),
          fat_g: round2(item.fat_g),
          ...(item.alcohol_g > 0 && { alcohol_g: round2(item.alcohol_g) }),
          source: item.source || "ai",
          estimated: item.estimated || undefined,
          photoEstimate: item.photoEstimate || undefined,
        });
      }
      const totals = calcTotals(items);

      // Marca o dia como "tocado" antes de gravar: se o processo morrer, o rollback o cobre.
      await AssistantDraft.updateOne({ _id: draft._id }, { $addToSet: { appliedDates: date } });
      if (entry) {
        const result = await DiaryEntry.updateOne({ _id: entry._id, updatedAt: entry.updatedAt }, { $set: { items, totals } });
        if (!result.matchedCount) {
          throw conflictError([{ date, reason: "day_changed_during_confirm" }], "O dia mudou durante a confirmação. Nada foi gravado.");
        }
      } else {
        try {
          await DiaryEntry.create({ userId, date, items, totals });
        } catch (error) {
          if (error.code === 11000) {
            throw conflictError([{ date, reason: "day_changed_during_confirm" }], "O dia mudou durante a confirmação. Nada foi gravado.");
          }
          throw error;
        }
      }
      written.push({ date, items, totals, added: list.length, wasEmpty: !entry?.items?.length });
    }

    if (draft.weight) {
      await WeightEntry.findOneAndUpdate(
        { userId, date: draft.weight.date },
        { $set: { weightKg: draft.weight.kg } },
        { upsert: true, setDefaultsOnInsert: true },
      );
    }
  } catch (error) {
    const isConflict = error.payload?.code === "conflict";
    await rollbackDraft(draft._id, error.message, !isConflict);
    if (isConflict) throw error;
    console.error("Confirmação de rascunho falhou e foi revertida:", error);
    throw httpError(500, "A gravação falhou e foi desfeita; nada ficou salvo. Tente confirmar de novo.");
  }

  const applied = written.find((day) => day.date === draft.date);
  const dayTotals =
    applied?.totals || calcTotals(current.get(draft.date)?.items || []);
  const result = {
    draft_id: String(draft._id),
    date: draft.date,
    ...(draft.onlyEmptyDays || written.length + skippedDays.length > 1
      ? { days: written.filter((day) => day.added > 0 || opDates.has(day.date)).map((day) => ({ date: day.date, added: day.added, day_kcal: round1(day.totals.kcal) })), skipped_days: skippedDays }
      : {}),
    added: written.reduce((sum, day) => sum + day.added, 0),
    removed: draft.removals.length,
    updated: draft.updates.length,
    weight_kg: draft.weight?.kg ?? null,
    day_totals: macros(dayTotals),
  };
  // Saldo da semana depois de gravar (o aviso nunca pode desfazer uma confirmação já gravada).
  try {
    const deltas = draftDeltas(draft);
    for (const skipped of skippedDays) deltas.delete(skipped.date);
    Object.assign(result, await weekBalanceChange(userId, deltas, { applied: true }));
    if (result.week_warnings?.length === 0) delete result.week_warnings;
  } catch (error) {
    console.error("Saldo semanal indisponível na confirmação:", error.message);
  }
  await AssistantDraft.updateOne(
    { _id: draft._id, status: "confirming" },
    {
      $set: {
        status: "confirmed",
        confirmedAt: new Date(),
        expiresAt: new Date(Date.now() + AUDIT_TTL_MS),
        appliedRevs: written.map((day) => ({ date: day.date, rev: dayRev(day.items) })),
        result,
      },
      $unset: { confirmingAt: 1 },
    },
  );

  // Eventos só depois de gravar tudo: rollback não deixa métrica falsa.
  for (const day of written) {
    for (const item of itemsByDate.get(day.date) || []) {
      track(null, "item_added", { userId, props: { source: "ai", meal: item.meal } });
    }
    if (day.wasEmpty && day.added > 0) {
      const days = await DiaryEntry.countDocuments({ userId, "items.0": { $exists: true } });
      if (days === 1) track(null, "first_item_added", { userId });
    }
  }
  if (draft.weight) track(null, "weight_logged", { userId });

  // Alimentos propostos por IA usados no rascunho: contagem para priorizar a revisão no /admin.
  const aiFoodIds = draft.items.map((item) => item.foodId).filter(Boolean);
  if (aiFoodIds.length) {
    void FoodItem.updateMany({ _id: { $in: aiFoodIds }, source: "ai_mcp" }, { $inc: { uses: 1 } }).catch(() => {});
  }
  track(null, "assistant_draft_confirmed", {
    userId,
    props: {
      channel: draft.channel,
      items: draft.items.length,
      estimated: draft.items.filter((i) => i.estimated).length,
      removed: draft.removals.length,
      updated: draft.updates.length,
    },
  });

  return result;
}

// Desfaz um rascunho confirmado (o último, se draft_id não for informado), preservando o
// registro. Recusa se os dias mudaram depois da confirmação, para não apagar registros novos.
async function undoDraft(userId, draftId) {
  if (draftId && !isObjectId(draftId)) throw httpError(404, "Rascunho não encontrado.");
  const draft = draftId
    ? await AssistantDraft.findOne({ _id: draftId, userId })
    : await AssistantDraft.findOne({ userId, status: "confirmed" }).sort({ confirmedAt: -1 });
  if (!draft) throw httpError(404, "Não há alteração confirmada para desfazer (o histórico guarda 7 dias).");
  if (draft.status === "undone") return { undone: true, already_undone: true, draft_id: String(draft._id) };
  if (draft.status !== "confirmed") throw httpError(409, "Só dá para desfazer um rascunho já confirmado.");

  const current = await DiaryEntry.find({ userId, date: { $in: draft.appliedDates } }).lean();
  const byDate = new Map(current.map((entry) => [entry.date, entry]));
  const conflicts = [];
  for (const date of draft.appliedDates) {
    const rev = draft.appliedRevs.find((entry) => entry.date === date)?.rev;
    const items = byDate.get(date)?.items || [];
    if (rev !== dayRev(items)) {
      conflicts.push({ date, reason: "day_changed_after_confirm", current_kcal: round1(calcTotals(items).kcal) });
    }
  }
  if (conflicts.length) {
    throw conflictError(
      conflicts,
      "O diário mudou depois dessa confirmação; para não apagar o que foi registrado depois, nada foi desfeito.",
    );
  }

  const claimed = await AssistantDraft.findOneAndUpdate(
    { _id: draft._id, userId, status: "confirmed" },
    { $set: { status: "undone", undoneAt: new Date() } },
  );
  if (!claimed) throw httpError(409, "Este rascunho já foi desfeito.");

  try {
    await restoreDays(userId, draft.snapshot, draft.appliedDates);
    if (draft.weight) await restoreWeight(userId, draft.snapshot, draft.weight.kg);
  } catch (error) {
    // Restaurar é idempotente: volta a "confirmado" para tentar de novo.
    await AssistantDraft.updateOne({ _id: draft._id }, { $set: { status: "confirmed" }, $unset: { undoneAt: 1 } });
    console.error("Desfazer rascunho falhou:", error);
    throw httpError(500, "Não foi possível desfazer agora. Tente de novo.");
  }

  track(null, "assistant_draft_undone", { userId, props: { channel: draft.channel } });
  return {
    undone: true,
    draft_id: String(draft._id),
    restored_days: draft.appliedDates.map((date) => {
      const day = draft.snapshot?.days?.find((entry) => entry.date === date);
      return { date, day_kcal: round1(calcTotals(day?.items || []).kcal), items: day?.items?.length || 0 };
    }),
  };
}

async function discardDraft(userId, draftId) {
  const draft = await loadPendingDraft(userId, draftId);
  draft.status = "discarded";
  await draft.save();
  return { discarded: true };
}

module.exports = {
  ToolError,
  MEALS,
  createDraft,
  createMultiDayDraft,
  createCopyDraft,
  createMealDraft,
  buildItems,
  confirmDraft,
  undoDraft,
  discardDraft,
  summarizeDraft,
};
