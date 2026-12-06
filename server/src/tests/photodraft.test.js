// create_photo_draft: itens estimados de uma foto resolvidos no banco, faixa de kcal e selo no diário.
process.env.MCP_MIN_REVIEW_MS = "0";

const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const URI = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27018/mw_test_photodraft";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URI)) {
  throw new Error("Os testes só rodam em um MongoDB local (MONGODB_URI_TEST).");
}

const AssistantDraft = require("../models/AssistantDraft");
const DiaryEntry = require("../models/DiaryEntry");
const FoodItem = require("../models/FoodItem");
const UserSettings = require("../models/UserSettings");
const { callTool } = require("../assistant/tools");

const ctx = { userId: "photo-user", channel: "mcp" };
const D = "2026-05-18";
const food = (name, calories, protein, carbs, fat) => FoodItem.create({ name, calories, protein, carbs, fat, unit: "g", source: "TACO" });

test.before(async () => {
  await mongoose.connect(URI, { serverSelectionTimeoutMS: 3000 });
  await mongoose.connection.dropDatabase();
  await food("Arroz, branco, cozido", 128, 2.5, 28.1, 0.2);
  await food("Feijão, carioca, cozido", 76, 4.8, 13.6, 0.5);
  await food("Frango, peito, grelhado", 159, 32, 0, 2.5);
  await food("Frango, coxa, assada", 215, 27, 0, 11);
  await UserSettings.create({ userId: ctx.userId, weeklyTargetKcal: 14000 });
});
test.after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("foto: itens resolvidos no banco viram um rascunho com faixa de kcal; confirmar grava com o selo", async () => {
  const res = await callTool(
    "create_photo_draft",
    {
      date: D,
      meal: "lunch",
      items: [
        { name: "arroz branco cozido", grams: 150, confidence: "medium" },
        { name: "feijão carioca cozido", grams: 100, grams_low: 80, grams_high: 140, confidence: "high" },
        { name: "peito de frango grelhado", query: "frango peito grelhado", grams: 120, confidence: "low" },
      ],
    },
    ctx,
  );
  assert.ok(res.draft_id, JSON.stringify(res));
  assert.equal(res.items.length, 3);
  assert.ok(res.items.every((item) => item.photo_estimate === true));
  const arroz = res.photo_estimate.items[0];
  assert.equal(arroz.how, "banco de alimentos");
  assert.ok(Math.abs(arroz.kcal - 192) < 1); // 128 kcal/100 g × 150 g
  assert.deepEqual(arroz.grams_range, [113, 188]); // ±25% (confiança média)
  const feijao = res.photo_estimate.items[1];
  assert.deepEqual(feijao.grams_range, [80, 140]); // faixa informada vale
  assert.ok(Math.abs(feijao.kcal_range[1] - 106) < 1 && Math.abs(feijao.kcal_range[0] - 61) < 1);
  const [low, high] = res.photo_estimate.total_kcal_range;
  assert.ok(low < res.photo_estimate.total_kcal && res.photo_estimate.total_kcal < high);
  assert.match(res.photo_estimate.disclaimer, /20% a 40%/);
  assert.equal(typeof res.week_balance_after, "number");

  const confirmed = await callTool("confirm_draft", { draft_id: res.draft_id }, ctx);
  assert.ok(!confirmed.error, JSON.stringify(confirmed));
  const entry = await DiaryEntry.findOne({ userId: ctx.userId, date: D }).lean();
  assert.equal(entry.items.length, 3);
  assert.ok(entry.items.every((item) => item.photoEstimate === true && item.meal === "lunch"));
});

test("foto: item ambíguo ou ausente devolve needs_input sem criar rascunho; estimate resolve o ausente", async () => {
  const before = await AssistantDraft.countDocuments({ userId: ctx.userId });
  const ambiguous = await callTool("create_photo_draft", { date: D, meal: "dinner", items: [{ name: "frango", grams: 120 }, { name: "arroz branco cozido", grams: 100 }] }, ctx);
  assert.equal(ambiguous.status, "needs_input");
  assert.equal(ambiguous.unresolved.length, 1);
  assert.equal(ambiguous.unresolved[0].reason, "ambiguous");
  assert.equal(ambiguous.unresolved[0].index, 0);
  assert.ok(ambiguous.unresolved[0].candidates.length >= 2);
  assert.equal(ambiguous.resolved[0].how, "banco");
  assert.equal(await AssistantDraft.countDocuments({ userId: ctx.userId }), before);

  const missing = await callTool("create_photo_draft", { date: D, meal: "dinner", items: [{ name: "farofa de banana da vovó", grams: 40 }] }, ctx);
  assert.equal(missing.status, "needs_input");
  assert.equal(missing.unresolved[0].reason, "not_found");
  assert.match(missing.unresolved[0].how_to_fix, /estimate/);
  assert.match(missing.unresolved[0].how_to_fix, /propose_food/);

  const picked = ambiguous.unresolved[0].candidates.find((c) => /peito/.test(c.name));
  const done = await callTool(
    "create_photo_draft",
    {
      date: D,
      meal: "dinner",
      items: [
        { name: "frango", grams: 120, food_id: picked.food_id },
        { name: "farofa de banana", grams: 40, estimate: { kcal: 150, protein_g: 1.5, carbs_g: 25, fat_g: 5 }, confidence: "low" },
      ],
    },
    ctx,
  );
  assert.ok(done.draft_id, JSON.stringify(done));
  assert.equal(done.photo_estimate.items[0].how, "banco de alimentos");
  assert.equal(done.photo_estimate.items[1].how, "estimativa enviada");
  assert.equal(done.photo_estimate.items[1].kcal, 150);
  assert.deepEqual(done.photo_estimate.items[1].grams_range, [24, 56]); // ±40% (confiança baixa)
});

test("foto: validações (porção mínima, kcal incoerente na estimativa) e o rascunho segue exigindo confirmação", async () => {
  assert.match((await callTool("create_photo_draft", { date: D, meal: "lunch", items: [{ name: "sal", grams: 2 }] }, ctx)).error, /grams/);
  const bad = await callTool("create_photo_draft", { date: D, meal: "lunch", items: [{ name: "coisa inexistente xyz", grams: 100, estimate: { kcal: 900, protein_g: 1, carbs_g: 1, fat_g: 1 } }] }, ctx);
  assert.match(bad.error, /não bate/);
  const before = await DiaryEntry.countDocuments({ userId: ctx.userId });
  const ok = await callTool("create_photo_draft", { date: "2026-05-19", meal: "snack", items: [{ name: "arroz branco cozido", grams: 80 }] }, ctx);
  assert.ok(ok.draft_id);
  assert.equal(await DiaryEntry.countDocuments({ userId: ctx.userId }), before); // nada gravado
});
