// Aplica as medidas caseiras do IBGE aos alimentos da TACO já no catálogo.
//
//   npm run import-ibge-measures [-- --dry-run] [-- --allow-remote]
//
// Casa pelo nome (ver utils/ibgeMeasures.js) e grava FoodItem.measures. Só toca
// itens com source TACO; idempotente. Dados: IBGE, POF 2008-2009 (ver
// datasets/ibge-measures.json).

const mongoose = require("mongoose");
const FoodItem = require("../models/FoodItem");
const env = require("../config/env");
const data = require("../datasets/ibge-measures.json");
const { buildIndex, measuresFor } = require("../utils/ibgeMeasures");

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  if (!env.mongoUri) throw new Error("MONGODB_URI não definido");
  const host = env.mongoUri.replace(/^mongodb(\+srv)?:\/\/(.*@)?/, "").split(/[/?]/)[0];
  const isLocal = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  console.log(`Destino: ${host}`);
  if (!dryRun && !isLocal && !process.argv.includes("--allow-remote")) {
    throw new Error("Destino não é local; confirme com --allow-remote");
  }

  await mongoose.connect(env.mongoUri);
  const index = buildIndex(data);
  const operations = [];
  let total = 0;

  for await (const food of FoodItem.find({ source: "TACO" }).select("name").lean().cursor()) {
    total += 1;
    const measures = measuresFor(food.name, index);
    if (measures) {
      operations.push({ updateOne: { filter: { _id: food._id }, update: { $set: { measures } } } });
    }
  }

  console.log(`Itens TACO: ${total} | com medidas do IBGE: ${operations.length}`);
  if (!dryRun && operations.length) {
    for (let i = 0; i < operations.length; i += 1000) {
      await FoodItem.bulkWrite(operations.slice(i, i + 1000), { ordered: false });
    }
    console.log("Medidas gravadas.");
  }
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error("Import falhou:", error.message);
  process.exit(1);
});
