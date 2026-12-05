// Testes das refeições salvas (MCP): salvar, listar, editar, excluir e lançar por rascunho.
// Mesmo requisito de drafts.test.js: mongod local descartável.

// O intervalo mínimo entre criar e confirmar um rascunho (MCP) é testado em protection.test.js.
process.env.MCP_MIN_REVIEW_MS = "0";

const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const URI = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27018/mw_test_meals";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URI)) {
  throw new Error("Os testes só rodam em um MongoDB local (MONGODB_URI_TEST).");
}

const DiaryEntry = require("../models/DiaryEntry");
const SavedMeal = require("../models/SavedMeal");
const AssistantDraft = require("../models/AssistantDraft");
const { callTool } = require("../assistant/tools");
const { calcTotals } = require("../utils/totals");

const A = { userId: "meal-user-a", channel: "mcp" };
const B = { userId: "meal-user-b", channel: "mcp" };
const D1 = "2026-04-06";
const D2 = "2026-04-07";

const stored = (label, kcal, qty, meal = "breakfast", source = "manual") => ({
  label,
  qty,
  unit: "g",
  meal,
  kcal,
  protein_g: kcal * 0.025,
  carbs_g: kcal * 0.15,
  fat_g: kcal * 0.033,
  source,
});
const estimate = (label, kcal, quantity = 100, meal = "breakfast") => ({
  meal,
  label,
  quantity,
  unit: "g",
  kcal,
  protein_g: (kcal * 0.1) / 4,
  carbs_g: (kcal * 0.6) / 4,
  fat_g: (kcal * 0.3) / 9,
});
const call = (name, args, ctx = A) => callTool(name, args, ctx);

test.before(async () => {
  await mongoose.connect(URI, { serverSelectionTimeoutMS: 3000 });
});
test.after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
test.beforeEach(async () => {
  await Promise.all([DiaryEntry.deleteMany({}), SavedMeal.deleteMany({}), AssistantDraft.deleteMany({})]);
  const items = [stored("Ovo mexido", 150, 100), stored("Pão francês", 140, 50), stored("Almoço", 600, 300, "lunch")];
  await DiaryEntry.create({ userId: A.userId, date: D1, items, totals: calcTotals(items) });
});

test("salvar a partir de um dia, filtrando por refeição, e listar", async () => {
  const saved = await call("save_meal", { name: "Café de sempre", source_date: D1, meals: ["breakfast"] });
  assert.equal(saved.saved, true);
  assert.equal(saved.meal.item_count, 2);
  assert.equal(saved.meal.totals.kcal, 290);

  const list = await call("list_meals", {});
  assert.equal(list.count, 1);
  assert.equal(list.meals[0].name, "Café de sempre");
  assert.equal(list.meals[0].items_preview.length, 2);

  const one = await call("list_meals", { name: "cafe de sempre" }); // sem acento e caixa
  assert.equal(one.meal.items.length, 2);
});

test("salvar de itens estimados calcula no servidor e recusa macros incoerentes", async () => {
  const ok = await call("save_meal", { name: "Lanche", items: [estimate("Barra", 200, 40, "snack")] });
  assert.equal(ok.meal.totals.kcal, 200);
  const bad = await call("save_meal", {
    name: "Ruim",
    items: [{ meal: "snack", label: "X", quantity: 40, unit: "g", kcal: 900, protein_g: 1, carbs_g: 1, fat_g: 1 }],
  });
  assert.match(bad.error, /não bate com os macros/);
});

test("fonte ambígua, dia vazio, nome repetido e limite", async () => {
  assert.match((await call("save_meal", { name: "X" })).error, /OU items/);
  assert.match((await call("save_meal", { name: "X", source_date: D1, items: [estimate("A", 100)] })).error, /OU items/);
  assert.match((await call("save_meal", { name: "X", source_date: "2026-01-01" })).error, /não tem itens/);

  await call("save_meal", { name: "Café", source_date: D1, meals: ["breakfast"] });
  assert.match((await call("save_meal", { name: "cafe", source_date: D1 })).error, /Já existe/);
  // Substituir passa pela prévia (confirm_token) e só vale com os mesmos dados.
  const preview = await call("save_meal", { name: "Café", source_date: D1, replace: true });
  assert.equal(preview.status, "needs_confirmation");
  assert.equal(await SavedMeal.countDocuments({ userId: A.userId, "items.2": { $exists: true } }), 0);
  assert.match((await call("save_meal", { name: "Café", source_date: D1, replace: true, confirm_token: "x.y" })).error, /prévia/);
  const replaced = await call("save_meal", { name: "Café", source_date: D1, replace: true, confirm_token: preview.confirm_token });
  assert.equal(replaced.replaced, true);
  assert.equal(replaced.meal.item_count, 3);
  assert.equal(await SavedMeal.countDocuments({ userId: A.userId }), 1);

  await SavedMeal.insertMany(
    Array.from({ length: 49 }, (_, i) => ({ userId: A.userId, name: `M${i}`, nameKey: `m${i}`, items: [stored("a", 1, 10)] })),
  );
  assert.match((await call("save_meal", { name: "Mais uma", source_date: D1 })).error, /Limite de 50/);
});

test("log_meal gera rascunho com porção e refeição do dia, e confirmar grava", async () => {
  await call("save_meal", { name: "Café de sempre", source_date: D1, meals: ["breakfast"] });
  const draft = await call("log_meal", { name: "café", date: D2, portions: 0.5, meal: "snack" });
  assert.equal(draft.saved_meal.name, "Café de sempre");
  assert.equal(draft.items.length, 2);
  assert.ok(draft.items.every((item) => item.meal === "snack"));
  assert.equal(draft.totals.kcal, 145); // (150 + 140) × 0,5
  assert.equal(draft.items[0].quantity, 50);
  assert.equal(draft.day_kcal_before, 0);
  assert.equal(await DiaryEntry.countDocuments({ userId: A.userId, date: D2 }), 0); // nada gravado ainda

  const done = await call("confirm_draft", { draft_id: draft.draft_id });
  assert.equal(done.added, 2);
  const day = await DiaryEntry.findOne({ userId: A.userId, date: D2 }).lean();
  assert.equal(day.totals.kcal, 145);
  assert.equal(day.items[0].source, "manual"); // origem preservada
});

test("log_meal em várias datas e validações de porção/data", async () => {
  await call("save_meal", { name: "Marmita", source_date: D1, meals: ["lunch"] });
  const multi = await call("log_meal", { name: "Marmita", dates: [D2, "2026-04-08"] });
  assert.equal(multi.days.length, 2);
  assert.equal(multi.totals.kcal, 1200);
  assert.match((await call("log_meal", { name: "Marmita" })).error, /Informe date/);
  assert.match((await call("log_meal", { name: "Marmita", date: D2, portions: 20 })).error, /portions/);
  assert.match((await call("log_meal", { name: "Marmita", date: "04/07" })).error, /Argumento inválido/);
});

test("nome por parte única, ambíguo e inexistente", async () => {
  await call("save_meal", { name: "Café simples", items: [estimate("Café", 50)] });
  await call("save_meal", { name: "Café reforçado", items: [estimate("Café", 400)] });
  await call("save_meal", { name: "Jantar leve", items: [estimate("Sopa", 200, 300, "dinner")] });
  assert.equal((await call("list_meals", { name: "jantar" })).meal.name, "Jantar leve");
  const ambiguous = await call("list_meals", { name: "café" });
  assert.match(ambiguous.error, /mais de uma/);
  assert.match(ambiguous.error, /Café simples/);
  assert.match((await call("log_meal", { name: "feijoada", date: D2 })).error, /As suas:/);
  assert.match((await call("list_meals", { meal_id: "zzz" })).error, /meal_id inválido/);
});

test("update_meal renomeia, adiciona e remove itens; não deixa vazia nem repetir nome", async () => {
  await call("save_meal", { name: "Café", source_date: D1, meals: ["breakfast"] });
  await call("save_meal", { name: "Jantar", items: [estimate("Sopa", 200, 300, "dinner")] });

  const updated = await call("update_meal", {
    name: "Café",
    new_name: "Café completo",
    add_items: [estimate("Banana", 90, 100)],
    remove_indices: [1],
  });
  assert.equal(updated.meal.name, "Café completo");
  assert.deepEqual(updated.meal.items.map((item) => item.label), ["Ovo mexido", "Banana"]);
  assert.equal(updated.meal.totals.kcal, 240);

  assert.match((await call("update_meal", { name: "Café completo" })).error, /Informe new_name/);
  assert.match((await call("update_meal", { name: "Café completo", new_name: "jantar" })).error, /Já existe/);
  assert.match((await call("update_meal", { name: "Café completo", remove_indices: [0, 1] })).error, /sem itens/);
  assert.match((await call("update_meal", { name: "Café completo", remove_indices: [9] })).error, /índice 9/);
});

test("delete_meal exclui só a refeição salva, sem tocar no diário", async () => {
  await call("save_meal", { name: "Café", source_date: D1, meals: ["breakfast"] });
  const before = await DiaryEntry.findOne({ userId: A.userId, date: D1 }).lean();
  const ask = await call("delete_meal", { name: "Café" });
  assert.equal(ask.status, "needs_confirmation");
  assert.equal((await call("list_meals", {})).count, 1); // a prévia não apaga
  const result = await call("delete_meal", { name: "Café", confirm_token: ask.confirm_token });
  assert.deepEqual([result.deleted, result.name], [true, "Café"]);
  assert.equal((await call("list_meals", {})).count, 0);
  assert.deepEqual((await DiaryEntry.findOne({ userId: A.userId, date: D1 }).lean()).items, before.items);
  assert.match((await call("delete_meal", { name: "Café" })).error, /nome exato/);
});

test("delete_meal não aceita parte do nome nem token de outra refeição ou de outro usuário", async () => {
  await call("save_meal", { name: "Marmita", items: [estimate("Prato", 300)] });
  await call("save_meal", { name: "Jantar", items: [estimate("Sopa", 200, 300, "dinner")] });
  // "Minha marmita gigante" CONTÉM "marmita": para apagar, só o nome exato.
  assert.match((await call("delete_meal", { name: "Minha marmita gigante de domingo" })).error, /nome exato/);
  assert.equal((await call("list_meals", {})).count, 2);

  const askMarmita = await call("delete_meal", { name: "Marmita" });
  // O token vale só para a refeição pedida.
  assert.match((await call("delete_meal", { name: "Jantar", confirm_token: askMarmita.confirm_token })).error, /prévia/);
  // E só para o usuário que pediu.
  const mine = await SavedMeal.findOne({ userId: A.userId, nameKey: "marmita" });
  assert.match((await call("delete_meal", { meal_id: String(mine._id), confirm_token: askMarmita.confirm_token }, B)).error, /não encontrada/);
  assert.equal((await call("list_meals", {})).count, 2);
});

test("isolamento: cada usuário só vê e usa as próprias refeições", async () => {
  await call("save_meal", { name: "Segredo", items: [estimate("Prato", 300)] });
  const mine = await SavedMeal.findOne({ userId: A.userId });
  assert.equal((await call("list_meals", {}, B)).count, 0);
  assert.match((await call("list_meals", { meal_id: String(mine._id) }, B)).error, /não encontrada/);
  assert.match((await call("log_meal", { meal_id: String(mine._id), date: D2 }, B)).error, /não encontrada/);
  assert.match((await call("delete_meal", { meal_id: String(mine._id) }, B)).error, /não encontrada/);
  assert.match((await call("update_meal", { meal_id: String(mine._id), new_name: "X" }, B)).error, /não encontrada/);
  // Mesmo nome em outro usuário é permitido.
  assert.equal((await call("save_meal", { name: "Segredo", items: [estimate("Outro", 100)] }, B)).saved, true);
  assert.equal(await SavedMeal.countDocuments({}), 2);
});
