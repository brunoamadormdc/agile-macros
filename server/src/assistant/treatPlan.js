// Planejador de "lixo" controlado: uma refeição ou um dia fora da média sem sair da meta
// semanal, e o plano para um evento de última hora. As contas são puras (testáveis sem
// banco); `planTreat` e `planEventMeal` reúnem os dados e montam as respostas.
//
// Modelo: o orçamento da semana é a meta semanal. Dias passados e dias futuros já
// preenchidos (e não substituídos) são "fixos". Os demais (hoje e os dias vazios ou
// escolhidos para substituir) formam o conjunto ajustável S, que divide o saldo B por
// igual: o dia normal vale N = B / |S|. Um excesso num dia é compensado por igual nos
// outros dias de S (e, numa refeição, nas refeições restantes do mesmo dia), sem passar
// do piso (mínimo de segurança por dia). O que não couber vira excedente da semana.

const DiaryEntry = require("../models/DiaryEntry");
const { loadWeek, projectWeek } = require("./weekPlan");
const { loadCatalog, buildCombos, sizeWishes } = require("./treatCatalog");
const { createDraft, ToolError } = require("./drafts");
const FoodItem = require("../models/FoodItem");
const { normalizeText } = require("../utils/foodSearch");
const { drinksSummary } = require("../utils/drinks");

const MEAL_SHARE = { breakfast: 0.2, lunch: 0.35, snack: 0.1, dinner: 0.35 };
const MEAL_LABEL = { breakfast: "café da manhã", lunch: "almoço", snack: "lanche", dinner: "jantar" };
const MEAL_ORDER = ["breakfast", "lunch", "snack", "dinner"];
const MEAL_TIERS = [
  { id: "light", label: "Leve", kcal: 700 },
  { id: "medium", label: "Média", kcal: 1000 },
  { id: "free", label: "Livre", kcal: 1500 },
];
const DAY_CAP_KCAL = 4500; // teto absoluto de um dia do lixo
const WITHIN_AVERAGE_PCT = 0.15; // "dia do lixo dentro da média": até +15% da meta do dia
const REMAINING_MEALS_MAX_CUT = 0.5; // refeições restantes do dia aguentam até -50%
const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const round0 = (value) => Math.round(value);
const round10 = (value) => Math.round(value / 10) * 10;
const round50 = (value) => Math.round(value / 50) * 50;

// Mínimo de segurança por dia (sem sexo no perfil, o mais conservador).
function safetyFloor(profile) {
  return profile?.gender === "female" ? 1200 : 1500;
}

// Reparte `amount` por igual entre os espaços, respeitando a capacidade de cada um
// (o que um espaço não aguenta vai para os demais). Devolve o que sobrou.
function distribute(amount, caps) {
  const alloc = caps.map(() => 0);
  let remaining = amount;
  let open = caps.map((cap, index) => index).filter((index) => caps[index] > 0);
  while (remaining > 1e-6 && open.length) {
    const share = remaining / open.length;
    let used = 0;
    const next = [];
    for (const index of open) {
      const take = Math.min(share, caps[index] - alloc[index]);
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

// Conjunto ajustável e saldo. days: [{ date, kcal, logged }] na ordem da semana.
function buildModel({ weeklyTarget, days, todayIndex, assumedEachKcal, replaceDates = [], floor }) {
  const slots = [];
  let fixedKcal = 0;
  days.forEach((day, index) => {
    if (index < todayIndex) {
      fixedKcal += day.logged ? day.kcal : assumedEachKcal;
    } else if (index === todayIndex) {
      const replaced = replaceDates.includes(day.date);
      slots.push({ date: day.date, today: true, soFar: replaced ? 0 : day.kcal, hadItems: day.logged, replaced });
    } else if (!day.logged || replaceDates.includes(day.date)) {
      slots.push({ date: day.date, today: false, soFar: 0, hadItems: day.logged, replaced: day.logged });
    } else {
      fixedKcal += day.kcal;
    }
  });
  const budget = weeklyTarget - fixedKcal;
  return { slots, fixedKcal, budget, normal: slots.length ? budget / slots.length : 0, floor, weeklyTarget };
}

// Um dia inteiro de T kcal em `date`; os outros dias dividem o resto por igual.
function evaluateDay(model, date, total) {
  const others = model.slots.filter((slot) => slot.date !== date);
  const required = model.budget - total;
  let eachOther = others.length ? required / others.length : null;
  let leftover = 0;
  if (others.length) {
    if (eachOther < model.floor) {
      leftover = (model.floor - eachOther) * others.length;
      eachOther = model.floor;
    }
  } else if (total > model.budget) {
    leftover = total - model.budget;
  }
  return {
    total_kcal: round0(total),
    others: others.map((slot) => ({ date: slot.date, target_kcal: round0(eachOther) })),
    others_each_kcal: eachOther === null ? null : round0(eachOther),
    leftover_kcal: round0(leftover),
  };
}

// Maior dia possível sem passar do piso nos demais nem do teto absoluto.
function maxDayKcal(model, date) {
  const others = model.slots.filter((slot) => slot.date !== date).length;
  const room = others ? model.budget - others * model.floor : model.budget;
  return Math.max(0, Math.min(DAY_CAP_KCAL, room));
}

// Uma refeição de `mealKcal` no dia `date`. `done` = kcal já registrados no dia (fora a refeição);
// `doneMeals` = refeições já registradas. As demais refeições do dia seguem o normal e a
// compensação se divide entre elas e os outros dias.
function evaluateMeal(model, { date, meal, mealKcal, doneKcal, doneMeals }) {
  const others = model.slots.filter((slot) => slot.date !== date);
  const normal = model.normal;
  const remainingMeals = MEAL_ORDER.filter((key) => key !== meal && !doneMeals.includes(key));
  const remainingPlanned = remainingMeals.reduce((sum, key) => sum + normal * MEAL_SHARE[key], 0);
  const dayTotal = doneKcal + mealKcal + remainingPlanned;
  const excess = dayTotal - normal;

  let allocOthers = others.map(() => 0);
  let allocDay = 0;
  let leftover = 0;
  if (excess > 0) {
    const otherCaps = others.map(() => Math.max(0, normal - model.floor));
    const dayCap = remainingPlanned > 0 ? Math.min(remainingPlanned * REMAINING_MEALS_MAX_CUT, Math.max(0, dayTotal - model.floor)) : 0;
    const result = distribute(excess, [...otherCaps, dayCap]);
    allocOthers = result.alloc.slice(0, others.length);
    allocDay = result.alloc[others.length];
    leftover = result.leftover;
  }

  const factor = remainingPlanned > 0 ? (remainingPlanned - allocDay) / remainingPlanned : 0;
  return {
    meal_kcal: round0(mealKcal),
    day_total_kcal: round0(dayTotal - allocDay),
    day_normal_kcal: round0(normal),
    excess_vs_normal_kcal: round0(Math.max(0, excess)),
    fits_without_compensation: excess <= 0,
    rest_of_day: remainingMeals.map((key) => ({ meal: key, label: MEAL_LABEL[key], target_kcal: round10(normal * MEAL_SHARE[key] * factor) })),
    other_days: others.map((slot, index) => ({ date: slot.date, target_kcal: round0(normal - allocOthers[index]) })),
    leftover_kcal: round0(leftover),
  };
}

// Maior refeição que cabe sem sobrar excedente (busca binária).
function maxMealKcal(model, args) {
  let low = 0;
  let high = 3000;
  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    if (evaluateMeal(model, { ...args, mealKcal: mid }).leftover_kcal <= 0) low = mid;
    else high = mid;
  }
  return round50(low);
}

const dayLabel = (date, todayDate) => {
  const weekday = WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
  const [, month, day] = date.split("-");
  return `${weekday} ${day}/${month}${date === todayDate ? " (hoje)" : ""}`;
};

// Contexto da semana para o planejador.
async function loadTreatContext(userId, date) {
  const week = await loadWeek(userId, date);
  if (week.position === "past") {
    throw new ToolError("Essa semana já terminou: não há dias a planejar. Use uma data da semana atual ou de uma semana futura.");
  }
  const { summary } = week;
  const projection = projectWeek({ days: summary.days, position: week.position, todayIndex: week.todayIndex, todayOpen: week.todayOpen });
  const assumedEachKcal = projection ? projection.avgKcal : summary.baseDailyKcal;
  const floor = safetyFloor(week.profile);
  return {
    week,
    days: summary.days,
    todayIndex: week.todayIndex,
    todayDate: week.todayDate,
    weeklyTarget: summary.targetWeek.kcal,
    baseDaily: summary.baseDailyKcal,
    avgClosedKcal: projection ? projection.avgKcal : null,
    assumedEachKcal,
    floor,
    entry: (day) => week.entriesByDate[day] || null,
  };
}

function modelFor(context, replaceDates = []) {
  return buildModel({
    weeklyTarget: context.weeklyTarget,
    days: context.days,
    todayIndex: context.todayIndex,
    assumedEachKcal: context.assumedEachKcal,
    replaceDates,
    floor: context.floor,
  });
}

function facts(context, model) {
  return {
    week_target_kcal: round0(context.weeklyTarget),
    registered_in_week_kcal: round0(context.days.reduce((sum, day) => sum + day.kcal, 0)),
    avg_closed_day_kcal: context.avgClosedKcal === null ? null : round0(context.avgClosedKcal),
    base_daily_kcal: round0(context.baseDaily),
    remaining_budget_kcal: round0(model.budget),
    adjustable_days: model.slots.length,
    normal_day_kcal: round0(model.normal),
    safety_floor_kcal: context.floor,
  };
}

const mealsDone = (entry, exceptMeal) => {
  const items = entry?.items || [];
  const done = [...new Set(items.map((item) => item.meal))].filter((meal) => MEAL_ORDER.includes(meal) && meal !== exceptMeal);
  const doneKcal = items.filter((item) => item.meal !== exceptMeal).reduce((sum, item) => sum + (item.kcal || 0), 0);
  return { doneMeals: done, doneKcal };
};

// --- plan_treat ----------------------------------------------------------

const TASTE_QUESTION = {
  id: "taste",
  question: "Prefere algo doce, salgado ou um pouco dos dois?",
  options: [
    { value: "savory", label: "Salgado" },
    { value: "sweet", label: "Doce" },
    { value: "mixed", label: "Misto (salgado + sobremesa)" },
  ],
};

// Dias que podem receber o lixo, com a capacidade de cada um.
function candidateDays(context, kind) {
  return context.days
    .map((day, index) => ({ day, index }))
    .filter(({ index }) => index >= context.todayIndex)
    .map(({ day, index }) => {
      // Dia futuro já preenchido entra como substituível para medir a capacidade.
      const model = modelFor(context, day.logged && index > context.todayIndex ? [day.date] : []);
      const state = index === context.todayIndex ? (day.logged ? "today_partial" : "today_empty") : day.logged ? "has_items" : "empty";
      return {
        value: day.date,
        label: dayLabel(day.date, context.todayDate),
        state,
        planned_kcal: round0(day.kcal),
        max_day_kcal: round50(maxDayKcal(model, day.date)),
        max_meal_kcal: kind === "meal" ? maxMealKcal(model, { date: day.date, meal: "lunch", ...mealsDone(context.entry(day.date), "lunch") }) : undefined,
        normal_day_kcal: round0(model.normal),
      };
    });
}

async function planTreat(ctx, args) {
  const context = await loadTreatContext(ctx.userId, args.date);
  const replaceDates = args.replace_days || [];
  const baseModel = modelFor(context);
  const summaryFacts = facts(context, baseModel);

  // 1) dia inteiro ou refeição?
  if (!args.kind) {
    return {
      status: "needs_input",
      instructions: "Pergunte ao usuário e chame plan_treat de novo (mesma data) com as respostas. Apresente os números de contexto em linguagem simples.",
      context: summaryFacts,
      questions: [
        {
          id: "kind",
          question: "Você quer uma refeição do lixo ou um dia inteiro do lixo?",
          options: [
            { value: "meal", label: "Uma refeição do lixo", detail: "só uma refeição maior, o resto do dia segue normal" },
            { value: "day", label: "Um dia inteiro", detail: "um dia dentro da média ou um dia grande compensado nos seguintes" },
          ],
        },
      ],
      days: candidateDays(context, "day").map(({ value, label, state, planned_kcal, max_day_kcal }) => ({ date: value, label, state, planned_kcal, max_day_kcal })),
    };
  }

  // 2) quais dias/refeição/estilo/gosto faltam?
  const questions = [];
  const candidates = candidateDays(context, args.kind);
  const chosen = args.day ? candidates.find((c) => c.value === args.day) : null;
  if (args.day && !chosen) throw new ToolError("day precisa ser hoje ou um dia futuro desta semana.");

  if (!args.day) {
    // Sem nenhum dia futuro vazio (ex.: a semana foi completada antecipadamente): perguntar qual substituir.
    const futureDays = candidates.filter((c) => c.state === "has_items" || c.state === "empty");
    const allFilled = futureDays.length > 0 && futureDays.every((c) => c.state === "has_items");
    questions.push({
      id: "day",
      question: allFilled
        ? "Os próximos dias já estão todos preenchidos. Qual deles você quer substituir pelo lixo? (os itens do dia escolhido seriam trocados, só depois da sua confirmação) Também posso usar o dia de hoje."
        : "Em qual dia você quer o lixo?",
      options: candidates.map((c) => ({
        value: c.value,
        label: c.label,
        detail: `${c.state === "has_items" ? "já tem itens" : c.state === "today_partial" ? "já tem registros hoje" : "vazio"}; cabe até ≈${args.kind === "day" ? c.max_day_kcal : c.max_meal_kcal} kcal ${args.kind === "day" ? "no dia" : "numa refeição"}`,
      })),
    });
  } else {
    // Substituição: dia inteiro com itens, ou refeição que já tem itens. Nada é apagado até confirmar o rascunho.
    const entry = context.entry(args.day);
    const existing = entry?.items || [];
    const replacing = args.kind === "day" ? existing.length > 0 : args.meal && existing.some((item) => item.meal === args.meal);
    if (replacing && !replaceDates.includes(args.day)) {
      questions.push({
        id: "replace_days",
        question:
          args.kind === "day"
            ? `${chosen.label} já tem ${chosen.planned_kcal} kcal registrados. Posso substituir o que está lá pelo lixo? (nada é apagado até você confirmar o rascunho)`
            : `${chosen.label} já tem itens no ${MEAL_LABEL[args.meal]}. Posso trocar só essa refeição pelo lixo? (o resto do dia fica como está)`,
        options: [{ value: [args.day], label: "Sim, substituir" }, { value: [], label: "Não, escolher outro" }],
      });
    }
  }
  if (args.kind === "meal" && !args.meal) {
    questions.push({
      id: "meal",
      question: "Qual refeição?",
      options: MEAL_ORDER.map((key) => ({ value: key, label: MEAL_LABEL[key] })),
    });
  }
  if (args.kind === "day" && !args.day_style) {
    questions.push({
      id: "day_style",
      question: "Que tipo de dia do lixo?",
      options: [
        { value: "within_average", label: "Dentro da média", detail: `até ${Math.round(WITHIN_AVERAGE_PCT * 100)}% acima da meta do dia, compensando o excedente nos outros` },
        { value: "big_day", label: "Dia grande", detail: "um dia bem acima da média (mostro 3 tamanhos) compensado nos dias seguintes" },
      ],
    });
  }
  if (!args.taste && !(args.wishes && args.wishes.length)) questions.push(TASTE_QUESTION);
  if (questions.length) {
    return {
      status: "needs_input",
      instructions: "Pergunte ao usuário (de uma vez só) e chame plan_treat de novo com as respostas, mantendo os parâmetros já informados. O usuário também pode pedir alimentos específicos (wishes).",
      context: summaryFacts,
      questions,
    };
  }

  // 3) pronto: calcula as opções
  const date = args.day;
  // Dia futuro já preenchido vira ajustável; no dia inteiro, o que o dia tinha sai (se confirmado).
  const model = modelFor(context, replaceDates.includes(date) || chosen.state === "has_items" ? [date] : []);
  const catalog = await loadCatalog();
  const taste = args.taste || "mixed";
  const wishes = (args.wishes || []).slice(0, 5);
  const todayEntry = context.entry(date);

  const options = [];
  let notFound = [];

  const combosFor = async (meal, target, avoid = []) => {
    if (wishes.length) {
      const sized = await sizeWishes(catalog, { wishes, targetKcal: target, meal });
      notFound = sized.notFound;
      return sized.combo ? [sized.combo] : [];
    }
    return buildCombos(catalog, { targetKcal: target, meal, taste, count: args.kind === "day" ? 2 : 3, avoidIds: avoid });
  };

  if (args.kind === "meal") {
    const { doneMeals, doneKcal } = mealsDone(todayEntry, args.meal);
    const base = { date, meal: args.meal, doneKcal, doneMeals };
    const maxMeal = maxMealKcal(model, base);
    for (const tier of MEAL_TIERS) {
      const evaluation = evaluateMeal(model, { ...base, mealKcal: tier.kcal });
      options.push({
        option_id: `meal:${tier.id}`,
        label: `${tier.label} (≈ ${tier.kcal} kcal)`,
        fits_in_weekly_target: evaluation.leftover_kcal <= 0,
        ...evaluation,
        combos: await combosFor(args.meal, tier.kcal),
      });
    }
    return finalize(ctx, args, {
      status: "ready",
      kind: "meal",
      date: dayLabel(date, context.todayDate),
      meal: MEAL_LABEL[args.meal],
      context: summaryFacts,
      max_meal_kcal_without_exceeding_week: maxMeal,
      options,
      notes: baseNotes(context, model, notFound),
    }, { date, meal: args.meal, todayEntry });
  }

  // dia inteiro
  const slot = model.slots.find((s) => s.date === date);
  const normal = model.normal;
  const onlyDay = model.slots.length === 1;
  const maxTotal = maxDayKcal(model, date);
  const dayOptions = [];
  const addDay = async (id, label, rawTotal) => {
    // Nenhum dia do lixo passa do teto absoluto, mesmo que o saldo da semana seja enorme.
    const total = Math.min(rawTotal, DAY_CAP_KCAL);
    const evaluation = evaluateDay(model, date, Math.max(total, slot.soFar));
    const menu = [];
    const avoid = [];
    for (const meal of MEAL_ORDER) {
      const target = evaluation.total_kcal * MEAL_SHARE[meal];
      const combos = await combosFor(meal, target, avoid);
      if (combos[0]) combos[0].lines.forEach((l) => avoid.push(l.id));
      menu.push({ meal, label: MEAL_LABEL[meal], target_kcal: round10(target), combos });
    }
    dayOptions.push({ option_id: id, label, fits_in_weekly_target: evaluation.leftover_kcal <= 0, ...evaluation, menu });
  };

  if (onlyDay) {
    // Último dia ajustável: o saldo todo é o que dá para gastar.
    await addDay("day:spend_all", "Usar todo o saldo da semana", Math.min(model.budget, DAY_CAP_KCAL));
    await addDay("day:spend_most", "Usar cerca de 80% do saldo", Math.min(model.budget * 0.8, DAY_CAP_KCAL));
  } else if (args.day_style === "within_average") {
    await addDay("day:within_average", `Dentro da média (+${Math.round(WITHIN_AVERAGE_PCT * 100)}%)`, normal * (1 + WITHIN_AVERAGE_PCT));
  } else if (maxTotal <= normal * (1 + WITHIN_AVERAGE_PCT) + 100) {
    await addDay("day:within_average", "Só cabe um dia dentro da média", normal * (1 + WITHIN_AVERAGE_PCT));
  } else {
    await addDay("day:big_moderate", "Dia grande moderado", round50(normal + 0.4 * (maxTotal - normal)));
    await addDay("day:big_large", "Dia grande", round50(normal + 0.7 * (maxTotal - normal)));
    await addDay("day:big_max", "Máximo possível", round50(maxTotal));
  }

  return finalize(ctx, args, {
    status: "ready",
    kind: "day",
    date: dayLabel(date, context.todayDate),
    context: summaryFacts,
    last_adjustable_day: onlyDay,
    max_day_kcal_without_exceeding_week: round50(maxTotal),
    options: dayOptions,
    notes: baseNotes(context, model, notFound, onlyDay),
  }, { date, todayEntry });
}

function baseNotes(context, model, notFound, onlyDay = false) {
  const notes = [
    "Compensação dividida por igual entre os dias que ainda podem mudar; nenhum dia fica abaixo de " + `${model.floor} kcal (mínimo de segurança).`,
    "As calorias das sugestões vêm do banco de alimentos; o app mostra a meta de cada dia já compensada, mas limita o ajuste a 75%–125% da base, então os alvos exibidos lá podem diferir dos daqui.",
  ];
  if (onlyDay) notes.push("É o último dia que pode mudar: o saldo da semana é o que existe para gastar.");
  if (context.avgClosedKcal !== null && context.avgClosedKcal < context.baseDaily * 0.6) {
    notes.push(
      `Os dias fechados têm média de ${round0(context.avgClosedKcal)} kcal, bem abaixo da meta diária (${round0(context.baseDaily)} kcal). O saldo grande pode vir de registros incompletos; confira antes de usar tudo.`,
    );
  }
  if (model.normal > 3000) notes.push(`O saldo da semana permitiria ${round0(model.normal)} kcal por dia; nenhum dia do lixo passa de ${DAY_CAP_KCAL} kcal.`);
  if (model.budget <= 0) notes.push("A semana já está no limite da meta: qualquer lixo vira excedente.");
  if (notFound?.length) notes.push(`Não encontrei no banco: ${notFound.join(", ")}.`);
  return notes;
}

// Opção escolhida + create_draft: gera o rascunho (substituindo o que o dia/refeição já tinha).
async function finalize(ctx, args, response, info) {
  if (!args.create_draft) return response;
  const option = response.options.find((o) => o.option_id === args.option_id);
  if (!option) throw new ToolError(`option_id inválido. Use um destes: ${response.options.map((o) => o.option_id).join(", ")}.`);

  const picks = args.combos || {};
  const items = [];
  if (response.kind === "meal") {
    const combo = option.combos[(args.combo || 1) - 1];
    if (!combo) throw new ToolError("combo inválido para essa opção.");
    items.push(...combo.items);
  } else {
    for (const part of option.menu) {
      const combo = part.combos[(picks[part.meal] || 1) - 1];
      if (combo) items.push(...combo.items);
    }
  }

  // Substituição: remove os itens que o dia (ou só a refeição) já tinha; exige confirmação explícita.
  const existing = info.todayEntry?.items || [];
  const remove = existing
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => (response.kind === "meal" ? item.meal === info.meal : true))
    .map(({ index }) => ({ date: info.date, index }));
  if (remove.length && !(args.replace_days || []).includes(info.date)) {
    throw new ToolError(`Já há itens nesse ${response.kind === "meal" ? "refeição" : "dia"}. Confirme a substituição com o usuário e passe replace_days: ["${info.date}"].`);
  }
  const draft = await createDraft(ctx, { date: info.date, items, remove_items: remove });
  return { ...response, draft };
}

// Carnes exóticas da tabela que não fazem sentido como sugestão.
const EXOTIC = /jacar|foca|avestruz|javali|capivara|tatu|\brã\b|coelho|gambá|cervo|alce|bisão|búfalo/i;

// Alimentos do dia a dia ricos em proteína (com medida caseira), uma entrada por alimento.
async function leanIdeas() {
  const foods = await FoodItem.aggregate([
    { $match: { source: "TACO", calories: { $gt: 0, $lte: 200 }, protein: { $gte: 10 }, measures: { $exists: true } } },
    { $addFields: { _density: { $divide: ["$protein", "$calories"] } } },
    { $sort: { _density: -1 } },
    { $limit: 25 },
  ]);
  const seen = new Set();
  return foods
    .filter((food) => !EXOTIC.test(food.name))
    .filter((food) => {
      const key = normalizeText(food.name).replace(/\b(cru|cozido|grelhado|assado|frito|refogado|empanado|milanesa|brasa|churrasco|light|a)\b/g, "").replace(/\s+/g, " ").trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5)
    .map((food) => {
      const grams = Math.round((25 / food.protein) * 100);
      return { food_id: String(food._id), name: food.name, grams_for_25g_protein: grams, kcal: Math.round((food.calories * grams) / 100) };
    });
}

// --- plan_event_meal -----------------------------------------------------

const EVENT_TIPS = [
  "Não pule refeições antes do evento: chegar com muita fome costuma aumentar o exagero.",
  "Comece pela proteína e pelas saladas/legumes; deixe o prato de maior energia para depois.",
  "Prefira escolher 1 ou 2 itens que você mais gosta em vez de provar tudo.",
  "Bebidas calóricas (refrigerante, álcool, sucos) somam rápido: alterne com água.",
  "Se tiver sobremesa, divida ou pegue uma porção pequena.",
];

async function planEventMeal(ctx, args) {
  const context = await loadTreatContext(ctx.userId, args.date);
  const date = args.event_date || (context.week.position === "current" ? context.todayDate : null);
  if (!date) throw new ToolError("Semana futura: informe event_date (o dia do evento).");
  const dayIndex = context.week.weekDates.indexOf(date);
  if (dayIndex < 0 || dayIndex < context.todayIndex) throw new ToolError("O evento precisa ser hoje ou um dia futuro, na semana de `date`.");

  const day = context.days[dayIndex];
  const model = modelFor(context, day.logged && dayIndex > context.todayIndex ? [date] : []);
  const meal = args.meal || "lunch";
  const { doneMeals, doneKcal } = mealsDone(context.entry(date), meal);
  const base = { date, meal, doneKcal, doneMeals };
  const maxMeal = maxMealKcal(model, base);
  const summaryFacts = facts(context, model);

  const describe = (mealKcal, label) => {
    const evaluation = evaluateMeal(model, { ...base, mealKcal });
    return { label, fits_in_weekly_target: evaluation.leftover_kcal <= 0, ...evaluation };
  };

  const response = {
    status: "ready",
    event: { date: dayLabel(date, context.todayDate), meal: MEAL_LABEL[meal] },
    context: summaryFacts,
    planned_meal_kcal: round0(model.normal * MEAL_SHARE[meal]),
    max_meal_kcal_without_exceeding_week: maxMeal,
    tips: args.tips === false ? [] : EVENT_TIPS,
  };

  const drinks = args.drinks?.length ? drinksSummary(args.drinks) : null;
  if (drinks) {
    // Bebida + quantidade: o servidor converte em kcal e gramas de álcool (kcal do álcool já estão no total).
    response.drinks = drinks;
  }
  if (typeof args.expected_kcal === "number" || drinks) {
    const mealKcal = (args.expected_kcal || 0) + (drinks?.kcal || 0);
    const label = drinks
      ? `${typeof args.expected_kcal === "number" ? `Comida ≈ ${round0(args.expected_kcal)} kcal + ` : ""}bebidas ≈ ${round0(drinks.kcal)} kcal (${drinks.alcohol_g} g de álcool, ${round0(drinks.alcohol_kcal)} kcal só do álcool)`
      : `Como você pretende comer (≈ ${round0(mealKcal)} kcal)`;
    response.plan = describe(mealKcal, label);
  } else {
    response.status = "needs_input";
    response.questions = [
      {
        id: "expected_kcal",
        question: "Quanto você pretende comer no evento? Se não souber, escolha um nível.",
        options: MEAL_TIERS.map((tier) => ({ value: tier.kcal, label: `${tier.label} (≈ ${tier.kcal} kcal)` })),
      },
    ];
    response.levels = MEAL_TIERS.map((tier) => ({ level: tier.id, ...describe(tier.kcal, `${tier.label} (≈ ${tier.kcal} kcal)`) }));
    response.instructions = "Mostre os 3 níveis e pergunte quanto a pessoa pretende comer; depois chame plan_event_meal de novo com expected_kcal.";
  }

  // Refeições seguintes: ideias ricas em proteína do banco, com a porção de ~25 g de proteína.
  response.next_meals_ideas = await leanIdeas();
  response.notes = [
    "O que sobrar do excesso é dividido por igual entre as refeições restantes do dia e os outros dias que ainda podem mudar, sem baixar de " + `${model.floor} kcal/dia.`,
    ...(model.slots.length === 1 ? ["É o último dia que pode mudar: a compensação só pode acontecer nas refeições restantes dele."] : []),
  ];
  return response;
}

module.exports = {
  planTreat,
  planEventMeal,
  // para testes
  buildModel,
  evaluateDay,
  evaluateMeal,
  maxMealKcal,
  maxDayKcal,
  distribute,
  safetyFloor,
  MEAL_SHARE,
};
