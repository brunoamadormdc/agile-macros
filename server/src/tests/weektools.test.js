// Melhorias do MCP: saldo semanal em rascunhos, target_explanation, bebidas/álcool,
// semanas futuras, plan_compensation, scale_items e busca (match_quality, source, medidas de bebida).
process.env.MCP_MIN_REVIEW_MS = "0";

const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const URI = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27018/mw_test_weektools";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URI)) {
  throw new Error("Os testes só rodam em um MongoDB local (MONGODB_URI_TEST).");
}

const DiaryEntry = require("../models/DiaryEntry");
const FoodItem = require("../models/FoodItem");
const UserSettings = require("../models/UserSettings");
const { callTool } = require("../assistant/tools");
const { calcTotals } = require("../utils/totals");
const { getWeekStart, listWeekDates, shiftISODate } = require("../utils/dates");
const { drinksSummary } = require("../utils/drinks");
const { planCuts } = require("../assistant/compensation");

const ctxFor = (userId) => ({ userId, channel: "mcp" });
const today = new Date().toISOString().slice(0, 10);
const nextWeek = listWeekDates(getWeekStart(shiftISODate(today, 7)));
const [MON, TUE, WED, THU, FRI, SAT, SUN] = nextWeek;

// Itens com macros coerentes; a soma do dia é `kcal`.
const item = (label, kcal, { p = 0, c = 0, f = 0, qty = 100, unit = "g", meal = "lunch" } = {}) => ({
  iid: `i${Math.random().toString(36).slice(2, 10)}`,
  label, qty, unit, kcal, protein_g: p, carbs_g: c, fat_g: f, meal, source: "manual",
});
const plannedDay = (extra = 0) => [
  item("Arroz", 600, { p: 12, c: 130, f: 2, qty: 400 }),
  item("Pão", 700, { p: 22, c: 130, f: 10, qty: 250 }),
  item("Frango grelhado", 600, { p: 120, c: 0, f: 12, qty: 300 }),
  item("Queijo", 500, { p: 30, c: 2, f: 40, qty: 150 }),
  item("Doce", 300 + extra, { p: 3, c: 60, f: 6, qty: 100, meal: "snack" }),
];
async function setDay(userId, date, items) {
  await DiaryEntry.create({ userId, date, items, totals: calcTotals(items) });
}
async function setTarget(userId, kcal, extra = {}) {
  await UserSettings.create({ userId, weeklyTargetKcal: kcal, profile: { gender: "male", goal: "maintain", age: 30, weight: 80, height: 180, activity: 1.4 }, ...extra });
}

test.before(async () => {
  await mongoose.connect(URI, { serverSelectionTimeoutMS: 3000 });
  await mongoose.connection.dropDatabase();
});
test.after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("rascunho e confirmação trazem saldo semanal antes/depois e avisam o excesso; get_day também", async () => {
  const user = "wk-balance";
  await setTarget(user, 14000);
  await setDay(user, MON, plannedDay()); // 2.700 kcal → saldo 11.300

  const small = await callTool("create_draft", { date: TUE, items: [{ meal: "lunch", label: "Prato", quantity: 1, unit: "porção", kcal: 600, protein_g: 30, carbs_g: 60, fat_g: 20 }] }, ctxFor(user));
  assert.equal(small.week_balance_before, 11300);
  assert.equal(small.week_balance_after, 10700);
  assert.ok(!small.week_over_target);

  const big = await callTool("create_days_draft", { days: [{ date: WED, items: [{ meal: "dinner", label: "Banquete", quantity: 1, unit: "porção", kcal: 12000, protein_g: 300, carbs_g: 1000, fat_g: 500 }] }] }, ctxFor(user));
  assert.ok(big.error?.includes("irreal") || big.error, "item acima de 5000 kcal é recusado");

  const items = [0, 1, 2].map((i) => ({ meal: "dinner", label: `Festa ${i}`, quantity: 1, unit: "porção", kcal: 4000, protein_g: 100, carbs_g: 400, fat_g: 150 }));
  const over = await callTool("create_days_draft", { days: [{ date: WED, items }] }, ctxFor(user));
  assert.equal(over.week_balance_before, 11300);
  assert.equal(over.week_balance_after, -700);
  assert.equal(over.week_over_target, true);
  assert.match(over.warnings.join(" "), /acima da meta/);

  const confirmed = await callTool("confirm_draft", { draft_id: over.draft_id }, ctxFor(user));
  assert.equal(confirmed.week_balance_after, -700);
  assert.equal(confirmed.week_balance_before, 11300);
  assert.equal(confirmed.week_over_target, true);

  const day = await callTool("get_day", { date: MON }, ctxFor(user));
  assert.equal(day.week_over_target, true);
  assert.match(day.week_warning, /700 kcal acima/);
});

test("target_explanation: fórmula, limite aplicado e identidade com a meta semanal", async () => {
  const user = "wk-explain";
  await setTarget(user, 18830); // base 2.690
  await setDay(user, MON, plannedDay(2000)); // 4.700: estoura a segunda
  const balance = await callTool("get_week_balance", { date: TUE }, ctxFor(user));
  const t = balance.target_explanation;
  assert.match(t.rule, /75%/);
  assert.equal(t.base_daily_kcal, 2690);
  assert.equal(t.consumed_before_kcal, 4700);
  assert.equal(t.days_to_distribute, 6);
  // (18830 − 4700) / 6 = 2.355 está dentro de 75%–125%: sem limite.
  assert.equal(t.limit, null);
  assert.ok(Math.abs(t.consumed_before_kcal + t.applied_target_kcal * t.days_to_distribute - (t.week_target_kcal + t.difference_if_followed_kcal)) < 1);

  // Piso: depois de 3 dias muito acima, a conta fica abaixo de 75% e o limite vale.
  await setDay(user, TUE, plannedDay(2000));
  await setDay(user, WED, plannedDay(2000));
  const floored = (await callTool("get_week_balance", { date: THU }, ctxFor(user))).target_explanation;
  assert.equal(floored.limit, "floor");
  assert.equal(floored.applied_target_kcal, 2017.5);
  assert.ok(floored.difference_if_followed_kcal > 0);
  assert.match(floored.summary, /piso/);
  assert.ok(Math.abs(floored.consumed_before_kcal + floored.applied_target_kcal * floored.days_to_distribute - (floored.week_target_kcal + floored.difference_if_followed_kcal)) < 1);
});

test("bebidas: 8 latas de 350 ml a 3,5% viram ≈739 kcal e gramas de álcool; plan_event_meal aceita semana futura", async () => {
  const summary = drinksSummary([{ label: "Amstel Ultra", quantity: 8, volume_ml: 350, abv_pct: 3.5, carbs_g_per_100ml: 1.77 }]);
  assert.ok(Math.abs(summary.kcal - 739) < 3, String(summary.kcal));
  assert.ok(Math.abs(summary.alcohol_g - 77.3) < 0.2);
  assert.ok(Math.abs(summary.alcohol_kcal - 541.2) < 0.5);

  const user = "wk-event";
  await setTarget(user, 18830);
  const res = await callTool("plan_event_meal", { date: FRI, event_date: FRI, meal: "dinner", drinks: [{ label: "Amstel Ultra", quantity: 8, volume_ml: 350, abv_pct: 3.5, carbs_g_per_100ml: 1.77 }] }, ctxFor(user));
  assert.equal(res.status, "ready", JSON.stringify(res));
  assert.ok(Math.abs(res.drinks.kcal - 739) < 3);
  assert.ok(res.plan.label.includes("77.3"));
  assert.ok(res.plan.fits_in_weekly_target);

  const noDay = await callTool("plan_event_meal", { date: FRI, expected_kcal: 800 }, ctxFor(user));
  assert.match(noDay.error, /event_date/);
  const past = await callTool("plan_treat", { date: shiftISODate(today, -14) }, ctxFor(user));
  assert.match(past.error, /já terminou/);
  const future = await callTool("plan_treat", { date: FRI }, ctxFor(user));
  assert.equal(future.status, "needs_input");
});

test("cenário real: dia do lixo de 4.245 kcal + 8 cervejas (739 kcal) na sexta, compensando só seg, ter e qua", async () => {
  const user = "wk-real";
  await setTarget(user, 18830);
  for (const date of [MON, TUE, WED, THU, SUN]) await setDay(user, date, plannedDay());
  await setDay(user, FRI, [item("Arroz", 600, { p: 12, c: 130, f: 2 }), item("Frango", 600, { p: 120, f: 12 }), item("Pão", 800, { p: 25, c: 150, f: 12 })]);
  await setDay(user, SAT, [item("Pizza e sobremesas (dia do lixo)", 4245, { p: 120, c: 450, f: 200 })]);
  // total planejado 19.745 → 915 acima da meta

  const beers = [{ label: "Amstel Ultra", quantity: 8, volume_ml: 350, abv_pct: 3.5, carbs_g_per_100ml: 1.77 }];
  const res = await callTool("plan_compensation", { date: FRI, event: { date: FRI, meal: "dinner", drinks: beers }, allowed_days: [MON, TUE, WED], blocked_days: [SAT] }, ctxFor(user));
  assert.equal(res.status, "ready", JSON.stringify(res));
  assert.equal(res.week.balance_before_kcal, -915);
  assert.ok(Math.abs(res.event.kcal - 739) < 3);
  assert.ok(Math.abs(res.week.need_to_compensate_kcal - 1654) < 4);
  assert.deepEqual(res.days.map((d) => d.date), [MON, TUE, WED]);
  for (const day of res.days) {
    assert.ok(day.day_kcal_after >= day.safety_floor_kcal);
    assert.ok(day.cut_kcal > 0 && day.cut_kcal <= 700);
    for (const it of day.items) assert.ok(it.quantity_after < it.quantity_before && it.quantity_after >= it.quantity_before * 0.5);
  }
  assert.ok(res.week.uncovered_kcal < 80, JSON.stringify(res.week));
  assert.ok(res.week.balance_after_cuts_kcal > -80);
  // Sábado (bloqueado) e quinta/domingo (fora de allowed_days) ficam intactos.
  assert.ok(!res.days.some((d) => [THU, SAT, SUN].includes(d.date)));

  // O rascunho traz os cortes + as cervejas na sexta e o saldo da semana depois.
  assert.ok(res.draft.draft_id);
  assert.equal(res.draft.updates.length, res.days.reduce((n, d) => n + d.items.length, 0));
  assert.equal(res.draft.items.length, 1);
  assert.equal(res.draft.items[0].date, FRI);
  assert.ok(res.draft.items[0].alcohol_g > 77);
  assert.ok(Math.abs(res.draft.week_balance_after - res.week.balance_after_cuts_kcal) < 2);

  const confirmed = await callTool("confirm_draft", { draft_id: res.draft.draft_id }, ctxFor(user));
  assert.ok(!confirmed.error, JSON.stringify(confirmed));
  assert.ok(Math.abs(confirmed.week_balance_after - res.week.balance_after_cuts_kcal) < 2);
  const fri = await DiaryEntry.findOne({ userId: user, date: FRI });
  assert.equal(fri.totals.alcohol_g > 77, true);
  assert.equal(fri.totals.carbs_g < 400 + 60, true); // álcool não virou carboidrato
});

test("plan_compensation: não passa do piso, avisa o que ficou sem compensar e preserva proteína", async () => {
  const user = "wk-limits";
  await setTarget(user, 18830, { targetStrategy: "daily_macros", weeklyTargetProtein_g: 840 });
  for (const date of [MON, TUE, WED, THU, SUN]) await setDay(user, date, plannedDay());
  await setDay(user, FRI, [item("Arroz", 600, { p: 12, c: 130, f: 2 })]);
  await setDay(user, SAT, [item("Pizza", 4245, { p: 120, c: 450, f: 200 })]);

  // Só a segunda pode ser cortada: capacidade limitada a 50% por item (e pelo piso).
  const tight = await callTool("plan_compensation", { date: FRI, event: { date: FRI, kcal: 3000 }, allowed_days: [MON], cut_preference: "carbs" }, ctxFor(user));
  assert.equal(tight.week.fully_compensated, false);
  assert.ok(tight.week.uncovered_kcal > 500);
  assert.match(tight.notes.join(" "), /sem compensar/);
  const monday = tight.days[0];
  assert.ok(monday.day_kcal_after >= monday.safety_floor_kcal);
  assert.ok(!monday.items.some((i) => i.label === "Frango grelhado"), "proteína preservada");
  assert.ok(monday.protein_g_after >= monday.protein_g_before - 45);
  assert.equal(tight.draft.items.length, 0); // evento só em kcal: o rascunho tem só os cortes
  assert.match(tight.notes.join(" "), /Registre o evento/);

  const none = await callTool("plan_compensation", { date: FRI, event: { date: FRI, kcal: 300 }, allowed_days: [MON], create_draft: false }, ctxFor(user));
  assert.equal(none.draft, null);
  const noDays = await callTool("plan_compensation", { date: FRI, event: { date: FRI, kcal: 300 }, allowed_days: [FRI] }, ctxFor(user));
  assert.match(noDays.error, /Nenhum dia/);
  const past = await callTool("plan_compensation", { date: shiftISODate(today, -14), event: { date: shiftISODate(today, -14), kcal: 300 } }, ctxFor(user));
  assert.match(past.error, /já terminou/);
});

test("planCuts: preferência por carboidrato corta onde há carboidrato; arredonda para não cortar demais", () => {
  const days = [{ date: MON, items: plannedDay() }];
  const plan = planCuts({ days, need: 300, floor: 1500, preference: "carbs", preserveProtein: true });
  const cut = plan.days[0].cuts.map((c) => c.item.label);
  assert.ok(!cut.includes("Frango grelhado"));
  assert.ok(cut.includes("Pão") || cut.includes("Arroz"));
  assert.ok(plan.total <= 300 + 0.01);
  assert.ok(plan.total > 250);
  // No piso: sem capacidade, nada é cortado.
  const atFloor = planCuts({ days: [{ date: MON, items: [item("Arroz", 1500, { c: 300 })] }], need: 500, floor: 1500 });
  assert.equal(atFloor.total, 0);
  assert.equal(atFloor.uncovered, 500);
});

test("scale_items reduz um grupo de itens em %, só os que casam, e entra no mesmo rascunho", async () => {
  const user = "wk-scale";
  await setTarget(user, 18830);
  for (const date of [MON, TUE, WED, THU]) await setDay(user, date, plannedDay());
  const res = await callTool("create_days_draft", { scale_items: [{ dates: [MON, TUE, WED], percent: 20, macro_focus: "carbs" }] }, ctxFor(user));
  assert.ok(!res.error, JSON.stringify(res));
  const labels = new Set(res.updates.map((u) => u.label));
  assert.ok(labels.has("Arroz") && labels.has("Pão") && labels.has("Doce"));
  assert.ok(!labels.has("Frango grelhado") && !labels.has("Queijo"));
  assert.ok(res.updates.every((u) => u.date !== THU));
  const arroz = res.updates.find((u) => u.label === "Arroz");
  assert.equal(arroz.quantity_after, 320); // 400 g − 20%
  assert.ok(res.week_balance_after > res.week_balance_before);

  const none = await callTool("create_draft", { date: MON, scale_items: [{ dates: [MON], percent: 20, label_contains: "inexistente" }] }, ctxFor(user));
  assert.match(none.error, /nenhum item/);
});

test("busca: match_quality, filtro source, medidas padrão de bebida, selo de revisado e dica do propose_food", async () => {
  const user = "wk-search";
  await FoodItem.create({ name: "Cerveja, pilsen", calories: 41, protein: 0.6, carbs: 3.3, fat: 0, alcohol: 3.5, unit: "g", source: "TACO" });
  await FoodItem.create({ name: "Cerveja artesanal da casa", calories: 60, protein: 0.5, carbs: 5, fat: 0, alcohol: 4.5, unit: "ml", source: "ai_mcp", review: "approved", proposedBy: user });
  await FoodItem.create({ name: "Cerveja Pilsen Lata", brand: "Teste", calories: 40, protein: 0.4, carbs: 3, fat: 0, unit: "ml", source: "off" });

  const all = await callTool("search_food", { query: "cerveja" }, ctxFor(user));
  assert.ok(all.results.every((r) => ["exact", "prefix", "partial"].includes(r.match_quality)));
  const exact = await callTool("search_food", { query: "cerveja pilsen" }, ctxFor(user));
  assert.equal(exact.results[0].match_quality, "exact");

  const onlyTaco = await callTool("search_food", { query: "cerveja", source: "TACO" }, ctxFor(user));
  assert.deepEqual(onlyTaco.results.map((r) => r.source), ["TACO"]);
  const taco = onlyTaco.results[0];
  assert.deepEqual(taco.measures.map((m) => m.unit), ["copo", "lata", "long neck", "garrafa"]);
  assert.ok(taco.measures.every((m) => m.default === true));
  assert.equal(taco.measures.find((m) => m.unit === "lata").grams, 350);
  assert.equal(taco.per_100.alcohol_g, 3.5);

  const reviewed = (await callTool("search_food", { query: "cerveja artesanal" }, ctxFor(user))).results[0];
  assert.equal(reviewed.reviewed, true);
  assert.equal(reviewed.estimated_by_ai, false);

  // A medida padrão funciona de verdade num rascunho: 1 lata = 350 g → 12,25 g de álcool.
  const draft = await callTool("create_draft", { date: MON, items: [{ meal: "dinner", food_id: taco.food_id, quantity: 2, unit: "lata" }] }, ctxFor(user));
  assert.ok(draft.draft_id, JSON.stringify(draft));
  assert.ok(Math.abs(draft.items[0].alcohol_g - 24.5) < 0.1);

  const miss = await callTool("search_food", { query: "zzzxyz" }, ctxFor(user));
  assert.equal(miss.results.length, 0);
  assert.ok(miss.propose_food_fields.required.some((f) => f.startsWith("per_100")));
  const wrongSource = await callTool("search_food", { query: "zzzxyz", source: "off" }, ctxFor(user));
  assert.match(wrongSource.hint, /source=off/);

  // Duas casas decimais: o rótulo não é distorcido.
  const proposed = await callTool("propose_food", { name: "Cerveja Zero Teste", unit: "ml", per_100: { kcal: 9.4, protein_g: 0.25, carbs_g: 1.75, fat_g: 0 }, measures: [{ unit: "lata", grams: 350 }], basis: "rotulo" }, ctxFor(user));
  assert.equal(proposed.food.per_100.carbs_g, 1.75);
  assert.equal(proposed.food.per_100.protein_g, 0.25);
});

test("totais de álcool na semana: get_week_balance, get_week_stats e get_day", async () => {
  const user = "wk-alcohol";
  await setTarget(user, 14000);
  const beer = item("Cerveja", 92, { c: 6, p: 1, qty: 350, unit: "ml", meal: "dinner" });
  await setDay(user, MON, [{ ...beer, alcohol_g: 9.7 }, { ...beer, iid: "i2", alcohol_g: 9.7 }]);
  const balance = await callTool("get_week_balance", { date: MON }, ctxFor(user));
  assert.equal(balance.week_alcohol.alcohol_g, 19.4);
  assert.equal(balance.week_alcohol.alcohol_kcal, 135.8);
  assert.equal(balance.days[0].alcohol_g, 19.4);
  const stats = await callTool("get_week_stats", { date: MON }, ctxFor(user));
  assert.equal(stats.total_alcohol_g, 19.4);
  assert.equal(stats.total_alcohol_kcal, 135.8);
  const day = await callTool("get_day", { date: MON }, ctxFor(user));
  assert.equal(day.alcohol.alcohol_kcal, 135.8);
});
