// Compensação de um evento (ex.: cervejas na sexta) com cortes proporcionais em itens
// JÁ registrados de outros dias, sem passar do piso de segurança por dia e preservando
// proteína quando há meta de proteína. Devolve um rascunho no formato de create_days_draft.
// As contas (planCuts) são puras; `planCompensation` reúne os dados.

const { loadWeek } = require("./weekPlan");
const { createMultiDayDraft, buildItems, ToolError } = require("./drafts");
const { distribute, safetyFloor } = require("./treatPlan");
const { loadEntriesWithIds } = require("../utils/itemIds");
const { calcTotals } = require("../utils/totals");
const { drinkToItem, drinksSummary } = require("../utils/drinks");

const MAX_ITEM_CUT = 0.5; // nenhum item perde mais da metade
const MIN_ITEM_KCAL = 30; // itens minúsculos não valem o corte
const PROTEIN_RICH = 0.4; // item com ≥ 40% das kcal em proteína é preservado quando há meta de proteína
const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const round1 = (value) => Math.round(value * 10) / 10;
const round2 = (value) => Math.round(value * 100) / 100;
const dayLabel = (date) => `${WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]} ${date.slice(8, 10)}/${date.slice(5, 7)}`;

const stepOf = (unit) => (["g", "ml"].includes(String(unit).toLowerCase()) ? 5 : 0.25);
const ceilStep = (value, step) => Math.ceil(value / step - 1e-9) * step;

// Nova quantidade de um item para cortar ~`cutKcal`: arredonda PARA CIMA no passo da unidade
// (o corte nunca passa do planejado) e nunca abaixo da metade. null = nada a cortar.
function newQuantity(item, cutKcal) {
  const step = stepOf(item.unit);
  const wanted = ceilStep(item.qty * (1 - cutKcal / item.kcal), step);
  const lowest = ceilStep(item.qty * (1 - MAX_ITEM_CUT), step);
  const quantity = round2(Math.max(wanted, lowest, step));
  return quantity < item.qty ? quantity : null;
}

// Reparte `amount` entre espaços proporcionalmente a `weights`, respeitando `caps`.
function distributeWeighted(amount, caps, weights) {
  const alloc = caps.map(() => 0);
  let remaining = amount;
  let open = caps.map((cap, index) => index).filter((index) => caps[index] > 0 && weights[index] > 0);
  while (remaining > 1e-6 && open.length) {
    const total = open.reduce((sum, index) => sum + weights[index], 0);
    let used = 0;
    const next = [];
    for (const index of open) {
      const take = Math.min((remaining * weights[index]) / total, caps[index] - alloc[index]);
      alloc[index] += take;
      used += take;
      if (alloc[index] < caps[index] - 1e-9) next.push(index);
    }
    if (used <= 1e-9) break;
    remaining -= used;
    open = next;
  }
  return { alloc, leftover: Math.max(0, remaining) };
}

const WEIGHT_BY_PREFERENCE = {
  proportional: (item) => item.kcal,
  carbs: (item) => (item.carbs_g || 0) * 4,
  fat: (item) => (item.fat_g || 0) * 9,
};

// days: [{ date, items: [{ iid, label, meal, qty, unit, kcal, protein_g, carbs_g, fat_g }] }]
function planCuts({ days, need, floor, preference = "proportional", preserveProtein = false }) {
  const prepared = days.map((day) => {
    const items = day.items.map((item) => {
      const proteinShare = item.kcal > 0 ? ((item.protein_g || 0) * 4) / item.kcal : 0;
      const eligible = item.kcal >= MIN_ITEM_KCAL && item.qty > 0 && !(preserveProtein && proteinShare >= PROTEIN_RICH);
      return { ...item, eligible, cap: eligible ? item.kcal * MAX_ITEM_CUT : 0 };
    });
    const dayKcal = day.items.reduce((sum, item) => sum + item.kcal, 0);
    const itemsCap = items.reduce((sum, item) => sum + item.cap, 0);
    return { date: day.date, items, dayKcal, dayCap: Math.max(0, Math.min(itemsCap, dayKcal - floor)) };
  });

  const { alloc: dayAlloc } = distribute(need, prepared.map((day) => day.dayCap));
  const result = prepared.map((day, dayIndex) => {
    const target = dayAlloc[dayIndex];
    const caps = day.items.map((item) => item.cap);
    let weights = day.items.map((item) => (item.eligible ? WEIGHT_BY_PREFERENCE[preference](item) : 0));
    let fallback = false;
    let first = distributeWeighted(target, caps, weights);
    // A preferência (carboidrato/gordura) não cobre o corte do dia: completa de forma proporcional.
    let itemAlloc = first.alloc;
    if (first.leftover > 1 && preference !== "proportional") {
      const rest = distributeWeighted(first.leftover, caps.map((cap, i) => cap - itemAlloc[i]), day.items.map((item) => (item.eligible ? item.kcal : 0)));
      itemAlloc = itemAlloc.map((value, i) => value + rest.alloc[i]);
      fallback = true;
    }
    const cuts = [];
    day.items.forEach((item, index) => {
      if (itemAlloc[index] < 1) return;
      const quantity = newQuantity(item, itemAlloc[index]);
      if (quantity === null) return;
      const kcalAfter = round1((item.kcal * quantity) / item.qty);
      cuts.push({ item, quantity, kcalAfter, cutKcal: round1(item.kcal - kcalAfter) });
    });
    const cutKcal = round1(cuts.reduce((sum, cut) => sum + cut.cutKcal, 0));
    return { date: day.date, dayKcal: day.dayKcal, dayCap: day.dayCap, cuts, cutKcal, fallback };
  });

  const total = round1(result.reduce((sum, day) => sum + day.cutKcal, 0));
  return { days: result, total, uncovered: round1(Math.max(0, need - total)) };
}

// Evento: kcal informadas e/ou itens/bebidas (que viram itens do rascunho).
async function eventFrom(userId, event) {
  const inputs = [...(event.items || []), ...(event.drinks || []).map((drink) => drinkToItem(drink, event.meal || "dinner"))];
  const built = inputs.length ? await buildItems(inputs, userId) : [];
  const itemsKcal = built.reduce((sum, item) => sum + item.kcal, 0);
  return { inputs, itemsKcal, drinks: event.drinks?.length ? drinksSummary(event.drinks) : null };
}

async function planCompensation(ctx, args) {
  const week = await loadWeek(ctx.userId, args.date);
  if (week.position === "past") throw new ToolError("Essa semana já terminou: não há dias a compensar. Use uma data da semana atual ou de uma semana futura.");
  const { event } = args;
  if (!week.weekDates.includes(event.date)) throw new ToolError("event.date precisa estar na mesma semana de `date`.");

  const preference = args.cut_preference || "proportional";
  const blocked = new Set(args.blocked_days || []);
  const notes = [];
  const skipped = [];
  const floor = safetyFloor(week.profile);

  // Dias que podem ser cortados: padrão = todos menos o evento, os bloqueados e os que já passaram.
  const requested = args.allowed_days?.length ? args.allowed_days : week.weekDates;
  const allowed = [];
  for (const date of requested) {
    if (!week.weekDates.includes(date)) throw new ToolError(`allowed_days: ${date} não está na semana de ${week.weekStart}.`);
    if (date === event.date) {
      if (args.allowed_days?.length) skipped.push({ date, reason: "é o dia do evento" });
    } else if (blocked.has(date)) skipped.push({ date, reason: "bloqueado" });
    else if (week.position === "current" && date < week.todayDate) skipped.push({ date, reason: "dia que já passou" });
    else allowed.push(date);
  }
  if (!allowed.length) throw new ToolError("Nenhum dia disponível para compensar (veja allowed_days e blocked_days).");

  const { inputs, itemsKcal, drinks } = await eventFrom(ctx.userId, event);
  const eventKcal = round1(typeof event.kcal === "number" ? event.kcal : itemsKcal);
  if (!(eventKcal > 0)) throw new ToolError("Informe o evento: event.kcal, event.items (com food_id ou estimativa) ou event.drinks.");

  const balance = week.summary.balance.kcal; // meta − consumido (já inclui o que está registrado)
  const alreadyLogged = Boolean(event.already_logged);
  const need = round1(alreadyLogged ? Math.max(0, -balance) : Math.max(0, eventKcal - balance));

  const entries = await loadEntriesWithIds(ctx.userId, allowed);
  const days = allowed.map((date) => ({ date, items: entries.get(date)?.items || [] }));
  for (const day of days.filter((d) => !d.items.length)) skipped.push({ date: day.date, reason: "sem itens registrados para cortar" });
  const withItems = days.filter((day) => day.items.length);

  const preserveProtein = (week.summary.targetWeek.protein_g || 0) > 0;
  const plan = planCuts({ days: withItems, need, floor, preference, preserveProtein });

  const dayViews = plan.days.map((day) => {
    const source = withItems.find((d) => d.date === day.date);
    const before = calcTotals(source.items);
    const cutProtein = day.cuts.reduce((sum, cut) => sum + (cut.item.protein_g || 0) * (1 - cut.quantity / cut.item.qty), 0);
    return {
      date: day.date,
      label: dayLabel(day.date),
      day_kcal_before: round1(before.kcal),
      day_kcal_after: round1(before.kcal - day.cutKcal),
      cut_kcal: day.cutKcal,
      safety_floor_kcal: floor,
      ...(preserveProtein && { protein_g_before: round1(before.protein_g), protein_g_after: round1(before.protein_g - cutProtein) }),
      ...(day.fallback && { note: `Poucos itens com muito ${preference === "carbs" ? "carboidrato" : "gordura"}: completei o corte do dia proporcionalmente.` }),
      items: day.cuts.map(({ item, quantity, kcalAfter, cutKcal }) => ({
        item_id: item.iid,
        label: item.label,
        meal: item.meal,
        unit: item.unit,
        quantity_before: item.qty,
        quantity_after: quantity,
        kcal_before: round1(item.kcal),
        kcal_after: kcalAfter,
        cut_kcal: cutKcal,
      })),
    };
  }).filter((day) => day.items.length);
  for (const day of plan.days.filter((d) => !d.cuts.length && withItems.find((w) => w.date === d.date))) {
    skipped.push({ date: day.date, reason: day.dayCap <= 0 ? `já está no piso de segurança (${floor} kcal) ou sem itens cortáveis` : "sem corte necessário" });
  }

  const balanceAfterEvent = alreadyLogged ? balance : round1(balance - eventKcal);
  const balanceAfterCuts = round1(balanceAfterEvent + plan.total);
  if (preserveProtein) notes.push("Itens ricos em proteína ficam de fora dos cortes (há meta de proteína).");
  if (plan.uncovered > 0) notes.push(`Os dias escolhidos não comportam todo o corte sem passar do piso de ${floor} kcal ou de 50% por item: ficam ${Math.round(plan.uncovered)} kcal sem compensar. Libere mais dias (allowed_days) ou aceite o excedente.`);
  if (need === 0) notes.push("A semana já comporta o evento: não é preciso cortar nada.");
  if (!inputs.length && !alreadyLogged) notes.push("O evento foi informado só em kcal: o rascunho tem apenas os cortes. Registre o evento depois (create_draft).");

  const updateItems = dayViews.flatMap((day) => day.items.map((item) => ({ date: day.date, item_id: item.item_id, quantity: item.quantity_after })));
  const eventDays = !alreadyLogged && inputs.length ? [{ date: event.date, items: inputs.map((item) => ({ ...item, meal: item.meal || event.meal || "dinner" })) }] : [];
  let draft = null;
  if (args.create_draft !== false && (updateItems.length || eventDays.length)) {
    draft = await createMultiDayDraft(ctx, { days: eventDays, updateItems });
  }

  return {
    status: "ready",
    week_start: week.weekStart,
    event: { date: event.date, label: dayLabel(event.date), kcal: eventKcal, already_logged: alreadyLogged, ...(drinks && { drinks }) },
    week: {
      target_kcal: week.summary.targetWeek.kcal,
      balance_before_kcal: round1(balance),
      balance_after_event_kcal: balanceAfterEvent,
      need_to_compensate_kcal: need,
      cut_total_kcal: plan.total,
      uncovered_kcal: plan.uncovered,
      balance_after_cuts_kcal: balanceAfterCuts,
      fully_compensated: plan.uncovered <= 0.5,
    },
    cut_preference: preference,
    days: dayViews,
    skipped_days: skipped,
    notes,
    draft,
    next: draft
      ? "Mostre os cortes por item e o efeito na semana. Só confirme (confirm_draft) depois do \"sim\" explícito do usuário."
      : "Nenhum rascunho foi criado (nada a cortar). Explique o resultado ao usuário.",
  };
}

// scale_items → update_items: reduz `percent`% a quantidade dos itens que casam com o filtro.
// { dates: [..], percent: 1–80, macro_focus?: "carbs"|"fat", meals?: [..], label_contains?: "..." }
async function expandScaleItems(userId, scaleItems) {
  const dates = [...new Set(scaleItems.flatMap((scale) => scale.dates))];
  const entries = await loadEntriesWithIds(userId, dates);
  const updates = [];
  for (const scale of scaleItems) {
    let matched = 0;
    for (const date of scale.dates) {
      for (const item of entries.get(date)?.items || []) {
        if (scale.meals?.length && !scale.meals.includes(item.meal || "other")) continue;
        if (scale.label_contains && !String(item.label).toLowerCase().includes(scale.label_contains.toLowerCase())) continue;
        if (scale.macro_focus) {
          const share = scale.macro_focus === "carbs" ? ((item.carbs_g || 0) * 4) / (item.kcal || 1) : ((item.fat_g || 0) * 9) / (item.kcal || 1);
          if (share < 0.5) continue;
        }
        const step = stepOf(item.unit);
        const quantity = round2(Math.max(ceilStep(item.qty * (1 - scale.percent / 100), step), step));
        if (!(quantity < item.qty)) continue;
        updates.push({ date, item_id: item.iid, quantity });
        matched += 1;
      }
    }
    if (!matched) throw new ToolError("scale_items: nenhum item registrado casa com o filtro (datas, refeições, macro_focus ou label_contains).");
  }
  return updates;
}

module.exports = { planCompensation, planCuts, expandScaleItems, distributeWeighted, newQuantity };
