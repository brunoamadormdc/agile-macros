// Importa produtos brasileiros do Open Food Facts para a coleção FoodItem.
//
// Fluxo recomendado (o filtro do dump é pesado; a carga final é leve):
//   1. node src/scripts/importOpenFoodFacts.js --file dump.jsonl.gz --export off-br.ndjson
//   2. npm run import-off -- --ndjson off-br.ndjson        (na máquina de destino)
//
// Fontes de produtos:
//   --file <dump>    dump oficial JSONL (.jsonl ou .jsonl.gz), lido em streaming e
//                    filtrado por país = Brasil. Dump:
//                    https://static.openfoodfacts.org/data/openfoodfacts-products.jsonl.gz
//   --api            busca paginada da API (mais escaneados primeiro); o OFF limita a
//                    10 buscas/min e responde 503 com frequência, então é lenta.
//   --ndjson <file>  documentos já convertidos por --export (sem filtro nem rede).
// Saída: banco (padrão), --export <file> (NDJSON, sem tocar no banco) ou --dry-run.
// O import é idempotente (upsert por código de barras). Dados: Open Food Facts,
// licença ODbL; a atribuição é exibida no app.

const fs = require("fs");
const zlib = require("zlib");
const readline = require("readline");
const mongoose = require("mongoose");
const FoodItem = require("../models/FoodItem");
const env = require("../config/env");
const { mapProduct } = require("../utils/openFoodFacts");

const USER_AGENT = "MacroWeek/1.0 (contato@macroweek.com.br)";
const API_URL = "https://world.openfoodfacts.org/api/v2/search";
const API_FIELDS =
  "code,product_name,product_name_pt,brands,nutriments,quantity,product_quantity_unit,unique_scans_n,serving_size,serving_quantity";
const PAGE_SIZE = 100;
const PAGE_DELAY_MS = 6500;
const BATCH_SIZE = 500;

function parseArgs(argv) {
  const args = {
    dryRun: false,
    api: false,
    file: null,
    ndjson: null,
    exportPath: null,
    maxPages: Infinity,
    startPage: 1,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--api") args.api = true;
    else if (arg === "--allow-remote") args.allowRemote = true;
    else if (arg === "--file") args.file = argv[++i];
    else if (arg === "--ndjson") args.ndjson = argv[++i];
    else if (arg === "--export") args.exportPath = argv[++i];
    else if (arg === "--max-pages") args.maxPages = Number(argv[++i]);
    else if (arg === "--start-page") args.startPage = Number(argv[++i]);
    else throw new Error(`Argumento desconhecido: ${arg}`);
  }
  if ([args.api, args.file, args.ndjson].filter(Boolean).length !== 1) {
    throw new Error("Informe exatamente um entre --api, --file <dump> e --ndjson <arquivo>");
  }
  if (args.ndjson && args.exportPath) throw new Error("--export não se aplica a --ndjson");
  return args;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function* apiProducts({ startPage, maxPages }) {
  let page = startPage;
  let total = Infinity;
  while ((page - startPage) < maxPages && (page - 1) * PAGE_SIZE < total) {
    const url =
      `${API_URL}?countries_tags_en=brazil&sort_by=unique_scans_n` +
      `&page_size=${PAGE_SIZE}&page=${page}&fields=${API_FIELDS}`;

    let data;
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
      if (response.ok) {
        data = await response.json();
        break;
      }
      if (attempt >= 5) throw new Error(`OFF respondeu ${response.status} na página ${page}`);
      await sleep(PAGE_DELAY_MS * attempt * 2);
    }

    total = data.count;
    console.log(`Página ${page}: ${data.products.length} produtos (total ${total})`);
    for (const product of data.products) yield product;
    page += 1;
    await sleep(PAGE_DELAY_MS);
  }
}

async function* fileProducts(filePath) {
  let input = fs.createReadStream(filePath);
  if (filePath.endsWith(".gz")) input = input.pipe(zlib.createGunzip());
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.includes("en:brazil")) continue;
    let product;
    try {
      product = JSON.parse(line);
    } catch {
      continue;
    }
    if (Array.isArray(product.countries_tags) && product.countries_tags.includes("en:brazil")) {
      yield product;
    }
  }
}

async function* ndjsonDocs(filePath) {
  const lines = readline.createInterface({
    input: fs.createReadStream(filePath),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    if (line.trim()) yield JSON.parse(line);
  }
}

function assertSafeTarget(args) {
  if (args.dryRun || args.exportPath) return;
  if (!env.mongoUri) throw new Error("MONGODB_URI não definido");
  const host = env.mongoUri.replace(/^mongodb(\+srv)?:\/\/(.*@)?/, "").split(/[/?]/)[0];
  const isLocal = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  console.log(`Destino: ${host}`);
  if (!isLocal && !args.allowRemote) {
    throw new Error("Destino não é local; confirme com --allow-remote");
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  assertSafeTarget(args);

  const stats = { lidos: 0, aceitos: 0, duplicados: 0, gravados: 0, rejeitados: {} };
  const seen = new Set();
  let batch = [];
  const writeToDb = !args.dryRun && !args.exportPath;
  const exportStream = args.exportPath ? fs.createWriteStream(args.exportPath) : null;

  if (writeToDb) await mongoose.connect(env.mongoUri);

  async function flush() {
    if (!batch.length || !writeToDb) {
      batch = [];
      return;
    }
    const result = await FoodItem.bulkWrite(batch, { ordered: false });
    stats.gravados += result.upsertedCount + result.modifiedCount;
    batch = [];
  }

  async function accept(doc) {
    stats.aceitos += 1;
    if (exportStream) {
      if (!exportStream.write(`${JSON.stringify(doc)}\n`)) {
        await new Promise((resolve) => exportStream.once("drain", resolve));
      }
    }
    batch.push({
      updateOne: { filter: { barcode: doc.barcode }, update: { $set: doc }, upsert: true },
    });
    if (batch.length >= BATCH_SIZE) await flush();
  }

  if (args.ndjson) {
    for await (const doc of ndjsonDocs(args.ndjson)) {
      stats.lidos += 1;
      await accept(doc);
    }
  } else {
    const products = args.api ? apiProducts(args) : fileProducts(args.file);
    for await (const product of products) {
      stats.lidos += 1;
      const { doc, reason } = mapProduct(product);
      if (!doc) {
        stats.rejeitados[reason] = (stats.rejeitados[reason] || 0) + 1;
        continue;
      }

      // Mesmo produto em embalagens/EANs diferentes: guarda só o primeiro.
      const key = [doc.searchKey, doc.brand || "", doc.calories, doc.protein, doc.carbs, doc.fat].join("|");
      if (seen.has(key)) {
        stats.duplicados += 1;
        continue;
      }
      seen.add(key);
      await accept(doc);
    }
  }
  await flush();
  if (exportStream) await new Promise((resolve) => exportStream.end(resolve));

  console.log(JSON.stringify(stats, null, 2));
  if (writeToDb) await mongoose.disconnect();
}

main().catch((error) => {
  console.error("Import falhou:", error.message);
  process.exit(1);
});
