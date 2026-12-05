// Identificador persistente dos itens do diário (`iid`). Itens antigos não têm: ganham um
// na primeira leitura feita pelo assistente/MCP. A SPA continua usando índices.

const crypto = require("crypto");
const DiaryEntry = require("../models/DiaryEntry");

const newItemId = () => crypto.randomBytes(4).toString("hex");

// "Versão" do dia: muda se qualquer item for criado, removido ou alterado.
function dayRev(items = []) {
  const text = JSON.stringify(
    items.map((item) => [item.iid || null, item.label, item.qty, item.unit, item.meal || "other", item.kcal]),
  );
  return crypto.createHash("sha1").update(text).digest("hex").slice(0, 12);
}

// Carrega os dias (Map date → entrada ou null) garantindo `iid` em todos os itens.
async function loadEntriesWithIds(userId, dates) {
  const unique = [...new Set(dates)];
  const read = () => DiaryEntry.find({ userId, date: { $in: unique } }).lean();
  let entries = await read();
  let patched = false;
  for (const entry of entries) {
    for (let index = 0; index < entry.items.length; index += 1) {
      if (entry.items[index].iid) continue;
      // Só preenche se o item ainda não tem id (corrida com a SPA não sobrescreve).
      await DiaryEntry.updateOne(
        { _id: entry._id, [`items.${index}.iid`]: { $exists: false } },
        { $set: { [`items.${index}.iid`]: newItemId() } },
        { timestamps: false },
      );
      patched = true;
    }
  }
  if (patched) entries = await read();
  const byDate = new Map(unique.map((date) => [date, null]));
  for (const entry of entries) byDate.set(entry.date, entry);
  return byDate;
}

module.exports = { newItemId, dayRev, loadEntriesWithIds };
