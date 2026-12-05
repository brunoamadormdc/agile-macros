// Testes da confirmação de rascunhos (lote, idempotência, conflito, rollback, desfazer).
// Precisam de um MongoDB local descartável: `MONGODB_URI_TEST` (padrão 127.0.0.1:27018/mw_test_drafts).
// Recusam rodar fora de localhost para nunca tocar em produção.
//
//   npm --prefix server test

// O intervalo mínimo entre criar e confirmar um rascunho (MCP) é testado em protection.test.js.
process.env.MCP_MIN_REVIEW_MS = "0";

const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const URI = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27018/mw_test_drafts";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URI)) {
  throw new Error("Os testes só rodam em um MongoDB local (MONGODB_URI_TEST).");
}

const DiaryEntry = require("../models/DiaryEntry");
const WeightEntry = require("../models/WeightEntry");
const AssistantDraft = require("../models/AssistantDraft");
const { createDraft, createMultiDayDraft, createCopyDraft, confirmDraft, undoDraft, discardDraft } = require("../assistant/drafts");
const { callTool } = require("../assistant/tools");
const { loadEntriesWithIds } = require("../utils/itemIds");
const { calcTotals } = require("../utils/totals");

const A = "user-a";
const B = "user-b";
const D1 = "2026-03-02";
const D2 = "2026-03-03";

const estimate = (label, kcal, quantity = 100, extra = {}) => ({
  meal: "lunch",
  label,
  quantity,
  unit: "g",
  kcal,
  protein_g: kcal * 0.1 / 4,
  carbs_g: kcal * 0.6 / 4,
  fat_g: kcal * 0.3 / 9,
  ...extra,
});

const stored = (label, kcal, qty = 100, meal = "lunch") => ({
  label,
  qty,
  unit: "g",
  meal,
  kcal,
  protein_g: kcal * 0.025,
  carbs_g: kcal * 0.15,
  fat_g: kcal * 0.033,
  source: "manual",
});

async function seedDay(userId, date, items) {
  await DiaryEntry.create({ userId, date, items, totals: calcTotals(items) });
}
const day = (userId, date) => DiaryEntry.findOne({ userId, date }).lean();
const ctx = (userId = A) => ({ userId, channel: "mcp" });

test.before(async () => {
  await mongoose.connect(URI, { serverSelectionTimeoutMS: 3000 });
});
test.after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
test.beforeEach(async () => {
  await Promise.all([DiaryEntry.deleteMany({}), WeightEntry.deleteMany({}), AssistantDraft.deleteMany({})]);
});

// Estado comum: D1 com arroz+feijão, D2 com frango.
async function seed() {
  await seedDay(A, D1, [stored("Arroz", 130), stored("Feijão", 76)]);
  await seedDay(A, D2, [stored("Frango", 160)]);
  const entries = await loadEntriesWithIds(A, [D1, D2]);
  return {
    arroz: entries.get(D1).items[0].iid,
    feijao: entries.get(D1).items[1].iid,
    frango: entries.get(D2).items[0].iid,
  };
}

test("itens antigos ganham id estável na primeira leitura", async () => {
  await seedDay(A, D1, [stored("Arroz", 130), stored("Feijão", 76)]);
  const first = (await loadEntriesWithIds(A, [D1])).get(D1).items.map((item) => item.iid);
  assert.ok(first.every((id) => /^[a-f\d]{8}$/.test(id)));
  assert.equal(new Set(first).size, 2);
  const second = (await loadEntriesWithIds(A, [D1])).get(D1).items.map((item) => item.iid);
  assert.deepEqual(second, first);
});

test("lote: adicionar, remover e alterar em duas datas, confirmados de uma vez", async () => {
  const ids = await seed();
  const draft = await createMultiDayDraft(ctx(), {
    days: [{ date: D2, items: [estimate("Salada", 50, 100)] }],
    removeItems: [{ date: D1, item_id: ids.feijao }],
    updateItems: [{ date: D1, item_id: ids.arroz, quantity: 200 }, { date: D2, item_id: ids.frango, meal: "dinner" }],
  });
  const byDate = Object.fromEntries(draft.days.map((entry) => [entry.date, entry]));
  assert.equal(byDate[D1].day_kcal_before, 206);
  assert.equal(byDate[D1].day_kcal_after, 260); // arroz 130→260, feijão sai
  assert.equal(byDate[D2].day_kcal_after, 210);

  const result = await confirmDraft(A, draft.draft_id);
  assert.equal(result.added, 1);
  assert.equal(result.removed, 1);
  assert.equal(result.updated, 2);

  const d1 = await day(A, D1);
  assert.deepEqual(d1.items.map((item) => [item.label, item.qty, item.kcal]), [["Arroz", 200, 260]]);
  assert.equal(d1.totals.kcal, 260);
  const d2 = await day(A, D2);
  assert.equal(d2.items.find((item) => item.label === "Frango").meal, "dinner");
  assert.equal(d2.totals.kcal, 210);
  assert.ok(d2.items.every((item) => item.iid));
});

test("update_items escala macros proporcionalmente e arredonda no servidor", async () => {
  const ids = await seed();
  const draft = await createDraft(ctx(), { date: D1, update_items: [{ date: D1, item_id: ids.arroz, quantity: 150 }] });
  const update = draft.updates[0];
  assert.equal(update.quantity_after, 150);
  assert.equal(update.kcal_after, 195);
  assert.equal(update.protein_g_after, 4.9); // 3.25 * 1.5 = 4.875
  assert.equal(draft.day_kcal_after, 271);
});

test("update_items recusa quantidade inválida, item inexistente e item repetido", async () => {
  const ids = await seed();
  await assert.rejects(createDraft(ctx(), { date: D1, update_items: [{ date: D1, item_id: ids.arroz, quantity: 0 }] }), /maior que zero/);
  await assert.rejects(createDraft(ctx(), { date: D1, update_items: [{ date: D1, item_id: "zzzzzzzz", quantity: 5 }] }), /Não há item/);
  await assert.rejects(
    createDraft(ctx(), { date: D1, remove_items: [{ date: D1, item_id: ids.arroz }], update_items: [{ date: D1, item_id: ids.arroz, quantity: 5 }] }),
    /repetem o mesmo item/,
  );
  await assert.rejects(createDraft(ctx(), { date: D1, update_items: [{ date: D1, item_id: ids.arroz, quantity: 9999 }] }), /Quantidade acima/);
});

test("índice (compatibilidade) é convertido para o id persistente", async () => {
  const ids = await seed();
  const draft = await createDraft(ctx(), { date: D1, remove_items: [{ date: D1, index: 1 }] });
  assert.equal(draft.removals[0].item_id, ids.feijao);
  await confirmDraft(A, draft.draft_id);
  assert.deepEqual((await day(A, D1)).items.map((item) => item.label), ["Arroz"]);
});

test("confirmar duas vezes devolve o mesmo resultado e não duplica", async () => {
  await seed();
  const draft = await createDraft(ctx(), { date: D1, items: [estimate("Banana", 90)] });
  const first = await confirmDraft(A, draft.draft_id);
  const second = await confirmDraft(A, draft.draft_id);
  assert.equal(second.already_confirmed, true);
  assert.equal(second.added, first.added);
  assert.equal((await day(A, D1)).items.filter((item) => item.label === "Banana").length, 1);
});

test("confirmações simultâneas gravam uma vez só", async () => {
  await seed();
  const draft = await createDraft(ctx(), { date: D1, items: [estimate("Banana", 90)], weight_kg: 70 });
  const results = await Promise.all([confirmDraft(A, draft.draft_id), confirmDraft(A, draft.draft_id), confirmDraft(A, draft.draft_id)]);
  assert.equal(results.filter((r) => !r.already_confirmed).length, 1);
  assert.equal((await day(A, D1)).items.filter((item) => item.label === "Banana").length, 1);
  assert.equal(await WeightEntry.countDocuments({ userId: A }), 1);
});

test("dia alterado depois do rascunho: conflito estruturado e nada é gravado", async () => {
  const ids = await seed();
  const draft = await createDraft(ctx(), { date: D1, update_items: [{ date: D1, item_id: ids.arroz, quantity: 300 }] });
  // O usuário apaga o arroz pela SPA (por índice) antes da confirmação.
  await DiaryEntry.updateOne({ userId: A, date: D1 }, { $pull: { items: { iid: ids.arroz } } });
  const before = await day(A, D1);

  const reply = await callTool("confirm_draft", { draft_id: draft.draft_id }, ctx());
  assert.equal(reply.code, "conflict");
  assert.equal(reply.conflicts[0].date, D1);
  assert.deepEqual(reply.conflicts[0].items, [{ item_id: ids.arroz, label: "Arroz", status: "missing" }]);
  assert.match(reply.next, /get_day/);
  assert.deepEqual(await day(A, D1), before);
});

test("outro item adicionado no dia também é conflito (sobrescrita silenciosa impedida)", async () => {
  const ids = await seed();
  const draft = await createDraft(ctx(), { date: D1, remove_items: [{ date: D1, item_id: ids.feijao }] });
  await DiaryEntry.updateOne({ userId: A, date: D1 }, { $push: { items: stored("Suco", 80) } });
  await assert.rejects(confirmDraft(A, draft.draft_id), (error) => error.status === 409 && error.payload.code === "conflict");
  assert.equal((await day(A, D1)).items.length, 3);
});

test("falha no meio da gravação desfaz o que já foi gravado e permite tentar de novo", async () => {
  const ids = await seed();
  const draft = await createMultiDayDraft(ctx(), {
    days: [],
    removeItems: [{ date: D1, item_id: ids.arroz }, { date: D2, item_id: ids.frango }],
  });
  const before = [await day(A, D1), await day(A, D2)];

  const original = DiaryEntry.updateOne;
  let calls = 0;
  DiaryEntry.updateOne = function patched(...args) {
    calls += 1;
    if (calls === 2) return Promise.reject(new Error("falha simulada"));
    return original.apply(this, args);
  };
  const quiet = console.error;
  console.error = () => {};
  try {
    await assert.rejects(confirmDraft(A, draft.draft_id), (error) => error.status === 500 && /desfeita/.test(error.message));
  } finally {
    DiaryEntry.updateOne = original;
    console.error = quiet;
  }

  const content = (entry) => ({ items: entry.items, totals: entry.totals });
  assert.deepEqual([await day(A, D1), await day(A, D2)].map(content), before.map(content));
  assert.equal((await AssistantDraft.findById(draft.draft_id)).status, "pending");

  const result = await confirmDraft(A, draft.draft_id); // nova tentativa funciona
  assert.equal(result.removed, 2);
  assert.equal((await day(A, D1)).items.length, 1);
  assert.equal((await day(A, D2)).items.length, 0);
});

test("confirmação interrompida (processo morreu) é revertida na próxima chamada", async () => {
  const ids = await seed();
  const draft = await createDraft(ctx(), { date: D1, remove_items: [{ date: D1, item_id: ids.arroz }] });
  const before = await day(A, D1);

  // Simula: snapshot salvo, dia gravado, processo morre antes de concluir.
  const doc = await AssistantDraft.findById(draft.draft_id);
  await AssistantDraft.updateOne(
    { _id: doc._id },
    {
      $set: {
        status: "confirming",
        confirmingAt: new Date(Date.now() - 5 * 60 * 1000),
        snapshot: { days: [{ date: D1, existed: true, items: before.items }] },
        appliedDates: [D1],
      },
    },
  );
  await DiaryEntry.updateOne({ userId: A, date: D1 }, { $set: { items: [before.items[1]] } });

  await assert.rejects(confirmDraft(A, draft.draft_id), /interrompida e desfeita/);
  assert.deepEqual((await day(A, D1)).items, before.items);
  assert.equal((await AssistantDraft.findById(draft.draft_id)).status, "failed");
});

test("desfazer restaura os dias e o peso, e repetir é inofensivo", async () => {
  const ids = await seed();
  await WeightEntry.create({ userId: A, date: D1, weightKg: 71 });
  const before = [await day(A, D1), await day(A, D2)];
  const draft = await createMultiDayDraft(ctx(), {
    days: [{ date: D2, items: [estimate("Salada", 50)] }],
    removeItems: [{ date: D1, item_id: ids.feijao }],
  });
  const drafted = await createDraft(ctx(), { date: D1, weight_kg: 70 });
  await confirmDraft(A, draft.draft_id);
  await confirmDraft(A, drafted.draft_id);

  const undoWeight = await undoDraft(A); // último confirmado = o do peso
  assert.equal(undoWeight.undone, true);
  assert.equal((await WeightEntry.findOne({ userId: A, date: D1 })).weightKg, 71);

  const undone = await undoDraft(A, draft.draft_id);
  assert.equal(undone.restored_days.length, 2);
  assert.deepEqual([await day(A, D1), await day(A, D2)].map((entry) => entry.items), before.map((entry) => entry.items));
  assert.equal((await undoDraft(A, draft.draft_id)).already_undone, true);
  assert.equal((await AssistantDraft.findById(draft.draft_id)).status, "undone"); // histórico preservado
});

test("desfazer recusa quando o dia mudou depois, sem apagar o registro novo", async () => {
  await seed();
  const draft = await createDraft(ctx(), { date: D1, items: [estimate("Banana", 90)] });
  await confirmDraft(A, draft.draft_id);
  await DiaryEntry.updateOne({ userId: A, date: D1 }, { $push: { items: stored("Suco", 80) } });
  await assert.rejects(undoDraft(A, draft.draft_id), (error) => error.payload?.code === "conflict");
  assert.equal((await day(A, D1)).items.length, 4);
  assert.equal((await AssistantDraft.findById(draft.draft_id)).status, "confirmed");
});

test("desfazer um dia criado pelo rascunho remove o dia", async () => {
  const draft = await createDraft(ctx(), { date: D2, items: [estimate("Banana", 90)] });
  await confirmDraft(A, draft.draft_id);
  assert.ok(await day(A, D2));
  await undoDraft(A, draft.draft_id);
  assert.equal(await day(A, D2), null);
});

test("isolamento: outro usuário não confirma, desfaz nem vê o rascunho", async () => {
  await seed();
  const draft = await createDraft(ctx(), { date: D1, items: [estimate("Banana", 90)] });
  await assert.rejects(confirmDraft(B, draft.draft_id), (error) => error.status === 404);
  await assert.rejects(discardDraft(B, draft.draft_id), (error) => error.status === 404);
  await confirmDraft(A, draft.draft_id);
  await assert.rejects(undoDraft(B, draft.draft_id), (error) => error.status === 404);
  assert.equal(await DiaryEntry.countDocuments({ userId: B }), 0);

  // Item de outro usuário não pode ser referenciado.
  await seedDay(B, D1, [stored("Segredo", 10)]);
  const foreign = (await loadEntriesWithIds(B, [D1])).get(D1).items[0].iid;
  await assert.rejects(createDraft(ctx(), { date: D1, remove_items: [{ date: D1, item_id: foreign }] }), /Não há item/);
});

test("rascunho expirado e rascunho já descartado não confirmam", async () => {
  await seed();
  const expired = await createDraft(ctx(), { date: D1, items: [estimate("Banana", 90)] });
  await AssistantDraft.updateOne({ _id: expired.draft_id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(confirmDraft(A, expired.draft_id), /expirado/);

  const discarded = await createDraft(ctx(), { date: D1, items: [estimate("Maçã", 60)] });
  await discardDraft(A, discarded.draft_id);
  await assert.rejects(confirmDraft(A, discarded.draft_id), /descartado/);
  assert.equal((await day(A, D1)).items.some((item) => ["Banana", "Maçã"].includes(item.label)), false);
});

test("copy_days com replace usa ids e entra no mesmo fluxo de conflito", async () => {
  await seed();
  const draft = await createCopyDraft(ctx(), { sourceDate: D1, targetDates: [D2], replace: true });
  assert.equal(draft.removals.length, 1);
  assert.ok(draft.removals[0].item_id);
  await DiaryEntry.updateOne({ userId: A, date: D2 }, { $push: { items: stored("Suco", 80) } });
  await assert.rejects(confirmDraft(A, draft.draft_id), (error) => error.payload?.code === "conflict");
});

test("id inválido de rascunho vira erro de 404, não falha interna", async () => {
  const reply = await callTool("confirm_draft", { draft_id: "não-é-id" }, ctx());
  assert.match(reply.error, /não encontrado/);
  const undo = await callTool("undo_draft", {}, ctx());
  assert.match(undo.error, /Não há alteração confirmada/);
});
