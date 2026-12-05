// Rascunhos do assistente: o que ele propõe é guardado aqui e só chega ao diário
// quando o usuário confirma. Vale para qualquer canal (chat do app, MCP).

const AssistantDraft = require("../models/AssistantDraft");
const DiaryEntry = require("../models/DiaryEntry");
const FoodItem = require("../models/FoodItem");
const WeightEntry = require("../models/WeightEntry");
const { ensureISODate, shiftISODate } = require("../utils/dates");
const { calcTotals } = require("../utils/totals");
const { normalizeText } = require("../utils/foodSearch");
const { track } = require("../utils/analytics");

const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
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
    const measure = (food.measures || []).find((m) => normalizeText(m.label) === wanted);
    if (!measure) {
      const options = [base, ...(food.measures || []).map((m) => m.label)].join(", ");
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
    foodId: String(food._id),
    estimated: false,
  };
}

// Estimativa que não veio do banco: as calorias precisam bater com os macros.
function portionFromEstimate(item) {
  const { label, quantity, unit, kcal, protein_g, carbs_g, fat_g } = item;
  if (!label || [kcal, protein_g, carbs_g, fat_g].some((v) => typeof v !== "number")) {
    throw new ToolError("Item sem food_id precisa de label, kcal, protein_g, carbs_g e fat_g.");
  }
  if (kcal > 5000) throw new ToolError(`"${label}": ${kcal} kcal é irreal para um item.`);
  const estimated = 4 * protein_g + 4 * carbs_g + 9 * fat_g;
  if (kcal > estimated * 1.35 + 40 || kcal < estimated * 0.65 - 40) {
    throw new ToolError(
      `"${label}": ${kcal} kcal não bate com os macros (≈${Math.round(estimated)} kcal). Corrija os números.`,
    );
  }
  return { label, qty: quantity, unit, kcal, protein_g, carbs_g, fat_g, estimated: true };
}

async function buildItems(inputs) {
  const ids = [...new Set(inputs.map((i) => i.food_id).filter(Boolean))];
  const invalid = ids.find((id) => !/^[a-f\d]{24}$/i.test(id));
  if (invalid) throw new ToolError(`food_id "${invalid}" é inválido. Copie o food_id de search_food sem alterar.`);
  const foods = ids.length ? await FoodItem.find({ _id: { $in: ids } }).lean() : [];
  const byId = new Map(foods.map((food) => [String(food._id), food]));

  return inputs.map((input) => {
    const meal = MEALS.includes(input.meal) ? input.meal : "other";
    if (input.food_id) {
      const food = byId.get(input.food_id);
      if (!food) throw new ToolError(`food_id ${input.food_id} não existe. Busque o alimento de novo.`);
      return { meal, ...portionFromFood(food, input.quantity, input.unit) };
    }
    return { meal, ...portionFromEstimate(input) };
  });
}

// Remoções propostas: confere se o item ainda existe naquele índice.
async function buildRemovals(userId, removals) {
  const out = [];
  const entries = new Map();
  for (const removal of removals) {
    const date = parseDate(removal.date, "remove_items.date");
    if (!entries.has(date)) entries.set(date, await DiaryEntry.findOne({ userId, date }).lean());
    const item = entries.get(date)?.items?.[removal.index];
    if (!item) throw new ToolError(`Não há item no índice ${removal.index} do dia ${date}. Use get_day.`);
    out.push({ date, index: removal.index, label: item.label, kcal: item.kcal });
  }
  if (new Set(out.map((r) => `${r.date}:${r.index}`)).size !== out.length) {
    throw new ToolError("remove_items repete o mesmo item.");
  }
  return out;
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

function summarizeDraft(draft, dayBefore, dayItems = [], entriesByDate = null) {
  const added = calcTotals(draft.items);
  const removed = draft.removals
    .filter((r) => r.date === draft.date)
    .reduce((sum, r) => sum + r.kcal, 0);
  const dates = [...new Set(draft.items.map((item) => item.date || draft.date))].sort();
  const multi = dates.length > 1 || draft.onlyEmptyDays || draft.removals.some((r) => r.date !== draft.date);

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
          day_kcal_after: round1(before.kcal + totals.kcal - draft.removals.filter((r) => r.date === date).reduce((sum, r) => sum + r.kcal, 0)),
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
    })),
    removals: draft.removals.map(({ date, index, label, kcal }) => ({ date, index, label, kcal })),
    weight_kg: draft.weight?.kg ?? null,
    totals: macros(added),
    ...(multi
      ? {}
      : { day_kcal_before: round1(dayBefore.kcal), day_kcal_after: round1(dayBefore.kcal + added.kcal - removed) }),
    status: draft.status,
    warnings: duplicateWarnings(draft, dayItems),
  };
}

async function createDraft(ctx, args) {
  const date = parseDate(args.date);
  const inputs = args.items || [];
  if (inputs.length > MAX_ITEMS) throw new ToolError(`No máximo ${MAX_ITEMS} itens por rascunho.`);

  const items = await buildItems(inputs);
  const removals = await buildRemovals(ctx.userId, args.remove_items || []);

  let weight;
  if (args.weight_kg != null) {
    const weightDate = parseDate(args.weight_date || date, "weight_date");
    if (weightDate > shiftISODate(new Date().toISOString().slice(0, 10), 1)) {
      throw new ToolError("Não dá para registrar o peso de um dia futuro.");
    }
    if (args.weight_kg < 30 || args.weight_kg > 300) throw new ToolError("Peso fora do intervalo 30–300 kg.");
    weight = { date: weightDate, kg: round1(args.weight_kg) };
  }
  if (!items.length && !removals.length && !weight) {
    throw new ToolError("Rascunho vazio: informe items, remove_items ou weight_kg.");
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
    removals,
    weight,
    expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
  });

  const entry = await DiaryEntry.findOne({ userId: ctx.userId, date }).lean();
  return summarizeDraft(draft, calcTotals(entry?.items || []), entry?.items || []);
}

const MAX_DAYS = 14;
const MAX_TOTAL_ITEMS = 250;

// Rascunho com itens em várias datas. Com onlyEmptyDays, datas que já têm registro ficam
// de fora (e são conferidas de novo ao confirmar). `days`: [{ date, items }] no formato de create_draft.
async function createMultiDayDraft(ctx, { days, onlyEmptyDays = false }) {
  if (!days.length) throw new ToolError("Informe ao menos um dia.");
  if (days.length > MAX_DAYS) throw new ToolError(`No máximo ${MAX_DAYS} dias por rascunho.`);
  const dates = days.map((day) => parseDate(day.date, "days.date"));
  if (new Set(dates).size !== dates.length) throw new ToolError("days repete a mesma data.");
  if (days.some((day) => !day.items?.length || day.items.length > MAX_ITEMS)) {
    throw new ToolError(`Cada dia precisa de 1 a ${MAX_ITEMS} itens.`);
  }
  if (days.reduce((sum, day) => sum + day.items.length, 0) > MAX_TOTAL_ITEMS) {
    throw new ToolError(`No máximo ${MAX_TOTAL_ITEMS} itens no total.`);
  }

  const entries = await DiaryEntry.find({ userId: ctx.userId, date: { $in: dates } }).lean();
  const entriesByDate = Object.fromEntries(entries.map((entry) => [entry.date, entry]));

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
  if (!kept.length) {
    throw new ToolError("Todos esses dias já têm registro, então não há nada a preencher.");
  }

  const built = await buildItems(kept.flatMap((day) => day.items));
  const items = [];
  let cursor = 0;
  for (const day of kept) {
    for (let i = 0; i < day.items.length; i += 1) items.push({ ...built[cursor++], date: day.date });
  }

  const draft = await AssistantDraft.create({
    userId: ctx.userId,
    channel: ctx.channel || "mcp",
    date: kept.map((day) => day.date).sort()[0],
    items,
    onlyEmptyDays,
    expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
  });
  return { ...summarizeDraft(draft, { kcal: 0 }, [], entriesByDate), skipped_days: skipped };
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

  const entries = await DiaryEntry.find({ userId: ctx.userId, date: { $in: dates } }).lean();
  const entriesByDate = Object.fromEntries(entries.map((entry) => [entry.date, entry]));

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
        source: item.source,
        estimated: Boolean(item.estimated),
        date,
      });
    }
    if (replace) {
      (entriesByDate[date]?.items || []).forEach((existing, index) => {
        if (meals?.length && !meals.includes(existing.meal || "other")) return;
        removals.push({ date, index, label: existing.label, kcal: existing.kcal });
      });
    }
  }

  const draft = await AssistantDraft.create({
    userId: ctx.userId,
    channel: ctx.channel || "mcp",
    date: dates[0],
    items,
    removals,
    expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
  });
  const summary =
    dates.length === 1
      ? summarizeDraft(draft, calcTotals(entriesByDate[dates[0]]?.items || []), entriesByDate[dates[0]]?.items || [])
      : summarizeDraft(draft, { kcal: 0 }, [], entriesByDate);
  return { ...summary, copied_from: { date: source, items: picked.length }, replace };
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

// Aplica o rascunho ao diário. Totais sempre recalculados no servidor.
async function confirmDraft(userId, draftId) {
  const draft = await loadPendingDraft(userId, draftId);

  // Valida as remoções antes de travar o rascunho: o diário pode ter mudado.
  const removalsByDate = new Map();
  for (const removal of draft.removals) {
    const list = removalsByDate.get(removal.date) || [];
    list.push(removal);
    removalsByDate.set(removal.date, list);
  }
  for (const [date, list] of removalsByDate) {
    const entry = await DiaryEntry.findOne({ userId, date }).lean();
    for (const removal of list) {
      if (entry?.items?.[removal.index]?.label !== removal.label) {
        const err = new Error(`O item "${removal.label}" mudou de lugar em ${date}. Peça um novo rascunho.`);
        err.status = 409;
        throw err;
      }
    }
  }

  const claimed = await AssistantDraft.findOneAndUpdate(
    { _id: draft._id, userId, status: "pending" },
    { $set: { status: "confirmed" } },
  );
  if (!claimed) {
    const err = new Error("Rascunho já foi resolvido.");
    err.status = 409;
    throw err;
  }

  for (const [date, list] of removalsByDate) {
    const entry = await DiaryEntry.findOne({ userId, date });
    [...list]
      .sort((a, b) => b.index - a.index)
      .forEach((removal) => entry.items.splice(removal.index, 1));
    entry.totals = calcTotals(entry.items);
    await entry.save();
  }

  let entry = null;
  const appliedDays = [];
  const skippedDays = [];
  const itemsByDate = new Map();
  for (const item of draft.items) {
    const date = item.date || draft.date;
    itemsByDate.set(date, [...(itemsByDate.get(date) || []), item]);
  }
  for (const [date, list] of [...itemsByDate].sort(([a], [b]) => a.localeCompare(b))) {
    // Rascunho de dias vazios: o dia pode ter sido preenchido depois de proposto.
    const current = await DiaryEntry.findOne({ userId, date }).lean();
    if (draft.onlyEmptyDays && current?.items?.length) {
      skippedDays.push({ date, existing_kcal: round1(calcTotals(current.items).kcal) });
      continue;
    }
    const target = await DiaryEntry.findOneAndUpdate(
      { userId, date },
      { $setOnInsert: { userId, date } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );
    const wasEmpty = target.items.length === 0;
    for (const item of list) {
      target.items.push({
        label: item.label,
        qty: item.qty,
        unit: item.unit,
        meal: item.meal,
        kcal: round2(item.kcal),
        protein_g: round2(item.protein_g),
        carbs_g: round2(item.carbs_g),
        fat_g: round2(item.fat_g),
        source: item.source || "ai",
        estimated: item.estimated || undefined,
      });
      track(null, "item_added", { userId, props: { source: "ai", meal: item.meal } });
    }
    target.totals = calcTotals(target.items);
    await target.save();
    appliedDays.push({ date, added: list.length, day_kcal: round1(target.totals.kcal) });
    if (date === draft.date) entry = target;

    if (wasEmpty) {
      const days = await DiaryEntry.countDocuments({ userId, "items.0": { $exists: true } });
      if (days === 1) track(null, "first_item_added", { userId });
    }
  }

  if (draft.weight) {
    await WeightEntry.findOneAndUpdate(
      { userId, date: draft.weight.date },
      { $set: { weightKg: draft.weight.kg } },
      { upsert: true, setDefaultsOnInsert: true },
    );
    track(null, "weight_logged", { userId });
  }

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
    },
  });

  const day = entry || (await DiaryEntry.findOne({ userId, date: draft.date }).lean());
  return {
    date: draft.date,
    ...(draft.onlyEmptyDays || itemsByDate.size > 1 ? { days: appliedDays, skipped_days: skippedDays } : {}),
    added: appliedDays.reduce((sum, day) => sum + day.added, 0),
    removed: draft.removals.length,
    weight_kg: draft.weight?.kg ?? null,
    day_totals: macros(day?.totals || { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }),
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
  confirmDraft,
  discardDraft,
  summarizeDraft,
};
