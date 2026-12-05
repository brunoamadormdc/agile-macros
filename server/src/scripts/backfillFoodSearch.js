// Preenche searchKey/searchTokens nos FoodItem que ainda não os têm (catálogo
// anterior à busca normalizada) e garante os índices do modelo.
//
//   npm run backfill-food-search
//
// Idempotente: só toca documentos sem searchTokens.

const mongoose = require("mongoose");
const FoodItem = require("../models/FoodItem");
const env = require("../config/env");
const { buildSearchFields } = require("../utils/foodSearch");

const BATCH_SIZE = 1000;

async function main() {
  if (!env.mongoUri) throw new Error("MONGODB_URI não definido");
  const host = env.mongoUri.replace(/^mongodb(\+srv)?:\/\/(.*@)?/, "").split(/[/?]/)[0];
  console.log(`Destino: ${host}`);
  await mongoose.connect(env.mongoUri);
  await FoodItem.syncIndexes();

  const cursor = FoodItem.find({ searchTokens: { $exists: false } })
    .select("name brand")
    .lean()
    .cursor();

  let batch = [];
  let updated = 0;
  const flush = async () => {
    if (!batch.length) return;
    await FoodItem.bulkWrite(batch, { ordered: false });
    updated += batch.length;
    batch = [];
  };

  for await (const food of cursor) {
    batch.push({
      updateOne: {
        filter: { _id: food._id },
        update: { $set: buildSearchFields(food) },
      },
    });
    if (batch.length >= BATCH_SIZE) await flush();
  }
  await flush();

  console.log(`Alimentos atualizados: ${updated}`);
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error("Backfill falhou:", error.message);
  process.exit(1);
});
