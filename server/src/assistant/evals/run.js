// Avalia o assistente contra evals/cases.json.
//
//   MONGODB_URI=mongodb://127.0.0.1:27018/mw_dev \
//     npm run eval-assistant -- [--limit 20] [--kind complete] [--model gpt-4.1-mini] [--concurrency 4]
//
// Chama a OpenAI de verdade (custo ≈ US$ 0,003 por caso) e usa o banco de
// alimentos do MONGODB_URI. Cada caso é uma conversa simulada: o "usuário"
// responde com o `followup` do caso e, se o assistente perguntar de novo, com
// uma resposta genérica. Nada é confirmado no diário; os dados do eval são
// removidos ao final.

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const AssistantConversation = require("../../models/AssistantConversation");
const AssistantDraft = require("../../models/AssistantDraft");
const DiaryEntry = require("../../models/DiaryEntry");
const env = require("../../config/env");
const { runTurn } = require("../agent");

const TODAY = "2026-01-14"; // quarta-feira
const MAX_TURNS = 4;
const GENERIC_ANSWER = "Pode assumir o mais comum, não sei dizer com mais precisão.";

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

function sum(items, field) {
  return items.reduce((total, item) => total + (item[field] || 0), 0);
}

function byMeal(items) {
  const map = {};
  for (const item of items) map[item.meal] = (map[item.meal] || 0) + item.kcal;
  return map;
}

// Erro de kcal que também penaliza refeição trocada: soma, por refeição, a
// diferença absoluta e divide pelo total esperado.
function mealKcalError(expected, drafted) {
  const want = byMeal(expected);
  const got = byMeal(drafted);
  const meals = new Set([...Object.keys(want), ...Object.keys(got)]);
  let diff = 0;
  for (const meal of meals) diff += Math.abs((want[meal] || 0) - (got[meal] || 0));
  return diff / sum(expected, "kcal");
}

async function runCase(testCase, runId, model) {
  const userId = `eval-${runId}-${testCase.id}`;
  const followups = [...(testCase.followups || []), GENERIC_ANSWER, GENERIC_ANSWER, GENERIC_ANSWER];
  const turns = [];
  let conversationId;
  let text = testCase.text;
  let draft = null;
  const totals = { promptTokens: 0, completionTokens: 0, costUsd: 0, toolCalls: 0, latencyMs: 0 };

  // Correções partem de um diário que já tem os itens do relato anterior.
  if (testCase.setup) {
    await DiaryEntry.create({
      userId,
      date: TODAY,
      items: testCase.setup.map((item) => ({
        label: item.food,
        qty: item.amount,
        unit: "g",
        meal: item.meal,
        kcal: item.kcal,
        protein_g: item.protein_g,
        carbs_g: item.carbs_g,
        fat_g: item.fat_g,
        source: "manual",
      })),
      totals: {
        kcal: sum(testCase.setup, "kcal"),
        protein_g: sum(testCase.setup, "protein_g"),
        carbs_g: sum(testCase.setup, "carbs_g"),
        fat_g: sum(testCase.setup, "fat_g"),
      },
    });
  }

  for (let turn = 0; turn < MAX_TURNS && !draft; turn += 1) {
    const result = await runTurn({ userId, conversationId, text, today: TODAY, model });
    conversationId = result.conversationId;
    turns.push({ user: text, assistant: result.reply.message, asked: result.reply.needsInput });
    for (const key of Object.keys(totals)) totals[key] += result.usage[key] || 0;
    draft = result.draft;
    text = followups.shift();
  }

  const drafted = draft?.items || [];
  const expectedKcal = sum(testCase.expected, "kcal");
  // Correção: vale o total do dia depois de aplicar o rascunho (remove + adiciona).
  const isCorrection = testCase.kind === "correction";
  const draftedKcal = isCorrection ? draft?.day_kcal_after : sum(drafted, "kcal");
  const kcalError = !draft
    ? null
    : isCorrection
      ? Math.abs(draftedKcal - expectedKcal) / expectedKcal
      : mealKcalError(testCase.expected, drafted);
  return {
    id: testCase.id,
    kind: testCase.kind,
    drafted: Boolean(draft),
    turns: turns.length,
    // complete/day: ideal é rascunho direto; ambiguous: ideal é perguntar antes.
    askedFirst: turns[0].asked,
    kcalExpected: Math.round(expectedKcal),
    kcalDrafted: draft ? Math.round(draftedKcal) : null,
    kcalErrorPct: kcalError === null ? null : Math.round(kcalError * 1000) / 10,
    proteinErrorG: draft && !isCorrection
      ? Math.round(Math.abs(sum(drafted, "protein_g") - sum(testCase.expected, "protein_g")) * 10) / 10
      : null,
    removals: draft?.removals?.length || 0,
    estimatedItems: drafted.filter((item) => item.estimated).length,
    items: drafted.length,
    expectedItems: testCase.expected.length,
    ...totals,
    costUsd: Math.round(totals.costUsd * 1e6) / 1e6,
    transcript: turns,
  };
}

function mean(values) {
  const list = values.filter((v) => v !== null && v !== undefined);
  return list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
}

function median(values) {
  const list = values.filter((v) => v !== null).sort((a, b) => a - b);
  return list.length ? list[Math.floor(list.length / 2)] : null;
}

const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);

function summarize(results) {
  const scored = results.filter((r) => r.drafted);
  const ambiguous = results.filter((r) => r.kind === "ambiguous");
  const direct = results.filter((r) => r.kind !== "ambiguous");
  return {
    cases: results.length,
    drafted_pct: pct(scored.length, results.length),
    // Relato completo não deveria gerar pergunta; relato vago deveria.
    unneeded_question_pct: pct(direct.filter((r) => r.askedFirst).length, direct.length),
    asked_when_vague_pct: pct(ambiguous.filter((r) => r.askedFirst).length, ambiguous.length),
    kcal_error_pct_mean: mean(scored.map((r) => r.kcalErrorPct)),
    kcal_error_pct_median: median(scored.map((r) => r.kcalErrorPct)),
    within_15pct: pct(scored.filter((r) => r.kcalErrorPct <= 15).length, results.length),
    protein_error_g_mean: mean(scored.map((r) => r.proteinErrorG)),
    estimated_items_pct: pct(
      scored.reduce((n, r) => n + r.estimatedItems, 0),
      scored.reduce((n, r) => n + r.items, 0),
    ),
    turns_mean: mean(results.map((r) => r.turns)),
    tool_calls_mean: mean(results.map((r) => r.toolCalls)),
    latency_ms_mean: Math.round(mean(results.map((r) => r.latencyMs))),
    prompt_tokens_mean: Math.round(mean(results.map((r) => r.promptTokens))),
    cost_usd_per_case: Math.round(mean(results.map((r) => r.costUsd)) * 1e5) / 1e5,
    cost_usd_total: Math.round(results.reduce((n, r) => n + r.costUsd, 0) * 1e4) / 1e4,
  };
}

async function main() {
  const uri = env.mongoUri;
  if (!uri) throw new Error("Defina MONGODB_URI.");
  const host = uri.replace(/^mongodb(\+srv)?:\/\/(.*@)?/, "").split(/[/?]/)[0];
  if (!/^(localhost|127\.0\.0\.1)(:|$)/.test(host) && !process.argv.includes("--allow-remote")) {
    throw new Error("O eval grava conversas no banco; use um Mongo local ou confirme com --allow-remote.");
  }

  const model = arg("model", env.assistantModel);
  const concurrency = Number(arg("concurrency", 4));
  const kind = arg("kind");
  const limit = Number(arg("limit", 0));
  let cases = JSON.parse(fs.readFileSync(path.join(__dirname, "cases.json"), "utf8"));
  if (kind) cases = cases.filter((c) => c.kind === kind);
  if (limit) {
    // Amostra espaçada, para cobrir refeições e tipos diferentes.
    const step = cases.length / limit;
    cases = Array.from({ length: Math.min(limit, cases.length) }, (_, i) => cases[Math.floor(i * step)]);
  }

  await mongoose.connect(uri);
  const runId = Date.now().toString(36);
  console.log(`Eval: ${cases.length} casos, modelo ${model}, destino ${host}`);

  const results = [];
  let next = 0;
  async function worker() {
    while (next < cases.length) {
      const testCase = cases[next];
      next += 1;
      try {
        const result = await runCase(testCase, runId, model);
        results.push(result);
        process.stdout.write(
          `${result.id.padEnd(15)} ${String(result.kcalExpected).padStart(5)} → ${String(result.kcalDrafted ?? "-").padStart(5)} kcal  erro ${result.kcalErrorPct ?? "-"}%  turnos ${result.turns}\n`,
        );
      } catch (error) {
        console.error(`${testCase.id} falhou: ${error.message}`);
        results.push({ id: testCase.id, kind: testCase.kind, drafted: false, error: error.message, turns: 0, askedFirst: false, toolCalls: 0, latencyMs: 0, promptTokens: 0, costUsd: 0, items: 0, estimatedItems: 0, kcalErrorPct: null, proteinErrorG: null });
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));

  results.sort((a, b) => a.id.localeCompare(b.id));
  const summary = summarize(results);
  console.log("\n", JSON.stringify(summary, null, 2));

  const dir = path.join(__dirname, "reports");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}-${model}.json`);
  fs.writeFileSync(file, `${JSON.stringify({ model, summary, results }, null, 1)}\n`);
  console.log(`Relatório: ${path.relative(process.cwd(), file)}`);

  await AssistantConversation.deleteMany({ userId: new RegExp(`^eval-${runId}-`) });
  await AssistantDraft.deleteMany({ userId: new RegExp(`^eval-${runId}-`) });
  await DiaryEntry.deleteMany({ userId: new RegExp(`^eval-${runId}-`) });
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
