// Álcool (alcohol_g): 7 kcal/g, opcional, sem contar como carboidrato.
process.env.MCP_MIN_REVIEW_MS = "0";

const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const URI = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27018/mw_test_alcohol";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URI)) {
  throw new Error("Os testes só rodam em um MongoDB local (MONGODB_URI_TEST).");
}

const DiaryEntry = require("../models/DiaryEntry");
const FoodItem = require("../models/FoodItem");
const { callTool } = require("../assistant/tools");
const { checkMacros } = require("../utils/macroChecks");

const ctx = { userId: "alc-user", channel: "mcp" };
const D = "2026-05-11";
const beer = (extra = {}) => ({ meal: "dinner", label: "Cerveja lata", quantity: 8, unit: "lata", kcal: 90, protein_g: 0.7, carbs_g: 1, fat_g: 0, ...extra });

test.before(async () => {
  await mongoose.connect(URI, { serverSelectionTimeoutMS: 3000 });
  await mongoose.connection.dropDatabase();
});
test.after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("estimativa com álcool: sem alcohol_g a conta não fecha; com ele, fecha e não vira carboidrato", async () => {
  const rejected = await callTool("create_draft", { date: D, items: [beer()] }, ctx);
  assert.match(rejected.error, /não bate/);

  const draft = await callTool("create_draft", { date: D, items: [beer({ alcohol_g: 12 })] }, ctx);
  assert.ok(draft.draft_id, JSON.stringify(draft));
  assert.ok(!(await callTool("confirm_draft", { draft_id: draft.draft_id }, ctx)).error);

  const entry = await DiaryEntry.findOne({ userId: ctx.userId, date: D });
  assert.equal(entry.items[0].alcohol_g, 12);
  assert.equal(entry.totals.alcohol_g, 12);
  assert.equal(entry.totals.carbs_g, 1);
  assert.equal(entry.totals.kcal, 90);

  const day = await callTool("get_day", { date: D }, ctx);
  assert.equal(day.items[0].alcohol_g, 12);
  assert.equal(day.totals.alcohol_g, 12);
});

test("update_items escala o álcool junto; item sem álcool segue válido", async () => {
  const day = await callTool("get_day", { date: D }, ctx);
  const draft = await callTool("create_draft", { date: D, update_items: [{ date: D, item_id: day.items[0].item_id, quantity: 4 }] }, ctx);
  assert.ok(!(await callTool("confirm_draft", { draft_id: draft.draft_id }, ctx)).error, JSON.stringify(draft));
  const entry = await DiaryEntry.findOne({ userId: ctx.userId, date: D });
  assert.equal(entry.items[0].alcohol_g, 6);

  const plain = await callTool("create_draft", { date: "2026-05-12", items: [{ meal: "lunch", label: "Arroz", quantity: 100, unit: "g", kcal: 130, protein_g: 2.5, carbs_g: 28, fat_g: 0.3 }] }, ctx);
  assert.ok(plain.draft_id, JSON.stringify(plain));
});

test("alcohol_g inválido é recusado; propose_food aceita álcool por 100 ml", async () => {
  assert.match((await callTool("create_draft", { date: D, items: [beer({ alcohol_g: -3 })] }, ctx)).error || "", /./);
  assert.match((await callTool("create_draft", { date: D, items: [beer({ alcohol_g: 9999 })] }, ctx)).error || "", /./);

  assert.equal(checkMacros({ calories: 100, protein: 0, carbs: 0, fat: 0, alcohol: 40 }), "calorias_incoerentes");
  assert.equal(checkMacros({ calories: 33, protein: 0.4, carbs: 0.3, fat: 0, alcohol: 4.5 }), null);
  assert.equal(checkMacros({ calories: 33, protein: 0.4, carbs: 0.3, fat: 0, alcohol: 101 }), "valor_impossivel");

  const proposed = await callTool(
    "propose_food",
    { name: "Cerveja Lager Teste", unit: "ml", per_100: { kcal: 33, protein_g: 0.4, carbs_g: 0.3, fat_g: 0, alcohol_g: 4.5 }, measures: [{ unit: "lata", grams: 350 }], basis: "estimativa" },
    ctx,
  );
  assert.ok(proposed.food, JSON.stringify(proposed));
  assert.equal(proposed.food.per_100.alcohol_g, 4.5);
  const stored = await FoodItem.findById(proposed.food.food_id);
  assert.equal(stored.alcohol, 4.5);

  // Com food_id o álcool escala pela quantidade: 1 lata = 350 ml → 15,75 g.
  const draft = await callTool("create_draft", { date: "2026-05-13", items: [{ meal: "dinner", food_id: proposed.food.food_id, quantity: 1, unit: "lata" }] }, ctx);
  assert.ok(draft.draft_id, JSON.stringify(draft));
  assert.ok(!(await callTool("confirm_draft", { draft_id: draft.draft_id }, ctx)).error);
  const entry = await DiaryEntry.findOne({ userId: ctx.userId, date: "2026-05-13" });
  assert.ok(Math.abs(entry.items[0].alcohol_g - 15.75) < 0.01, String(entry.items[0].alcohol_g));
});
