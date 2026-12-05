// Gera cases.json: relatos de refeições brasileiras com a referência nutricional
// calculada a partir do banco.
//
//   MONGODB_URI=mongodb://127.0.0.1:27018/mw_dev node src/assistant/evals/buildCases.js
//
// Determinístico (semente fixa). Três tipos:
//  - complete:  relato com quantidades; deve virar rascunho sem perguntas
//  - ambiguous: relato sem quantidades; deve perguntar, e depois do detalhamento
//               (followup) chegar ao mesmo número
//  - day:       duas refeições em um relato só; mede a divisão por refeição
//  - correction: o diário já tem itens (`setup`) e a pessoa corrige a quantidade
//               de um deles; mede o total do dia depois do rascunho

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const FoodItem = require("../../models/FoodItem");
const components = require("./components");

const SEED = 20260105;
const COUNTS = { complete: 60, ambiguous: 30, day: 10, correction: 12 };

function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MEAL_INTRO = {
  breakfast: "No café da manhã comi",
  lunch: "No almoço comi",
  snack: "No lanche da tarde comi",
  dinner: "No jantar comi",
};

const round1 = (v) => Math.round(v * 10) / 10;

function join(parts) {
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}`;
}

function build() {
  const rand = mulberry32(SEED);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const shuffle = (list) => {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  // Escolhe 1..max componentes distintos compatíveis com a refeição.
  const meal = (mealId, size) =>
    shuffle(components.filter((c) => c.meals.includes(mealId)))
      .slice(0, size)
      .map((component) => ({ component, count: pick(component.counts), meal: mealId }));

  const phrase = ({ component: c, count }) => `${count} ${count === 1 ? c.one : c.many}`;
  const bare = ({ component: c }) => c.bare;

  const cases = [];
  const mealOrder = ["breakfast", "lunch", "snack", "dinner"];

  for (let i = 0; i < COUNTS.complete; i += 1) {
    const mealId = mealOrder[i % 4];
    const picks = meal(mealId, 1 + Math.floor(rand() * 4));
    cases.push({
      kind: "complete",
      picks,
      text: `${MEAL_INTRO[mealId]} ${join(picks.map(phrase))}.`,
    });
  }

  for (let i = 0; i < COUNTS.ambiguous; i += 1) {
    const mealId = mealOrder[i % 4];
    const picks = meal(mealId, 2 + Math.floor(rand() * 2));
    cases.push({
      kind: "ambiguous",
      picks,
      text: `${MEAL_INTRO[mealId]} ${join(picks.map(bare))}.`,
      followups: [`Foram ${join(picks.map(phrase))}.`],
    });
  }

  for (let i = 0; i < COUNTS.day; i += 1) {
    const first = meal("breakfast", 1 + Math.floor(rand() * 2));
    const second = meal(i % 2 ? "dinner" : "lunch", 2 + Math.floor(rand() * 2));
    const secondIntro = i % 2 ? "No jantar" : "No almoço";
    cases.push({
      kind: "day",
      picks: [...first, ...second],
      text: `Hoje de manhã comi ${join(first.map(phrase))}. ${secondIntro} foram ${join(second.map(phrase))}.`,
    });
  }

  for (let i = 0; i < COUNTS.correction; i += 1) {
    const mealId = mealOrder[i % 4];
    const picks = meal(mealId, 2 + Math.floor(rand() * 2));
    const target = picks[Math.floor(rand() * picks.length)];
    const wrong = target.count;
    const right = pick(target.component.counts.filter((count) => count !== wrong).concat(wrong + 1));
    const corrected = picks.map((p) => (p === target ? { ...p, count: right } : p));
    cases.push({
      kind: "correction",
      picks: corrected,
      setup: picks,
      text: `Na verdade foram ${right} ${right === 1 ? target.component.one : target.component.many}, não ${wrong}.`,
      context: `${MEAL_INTRO[mealId]} ${join(picks.map(phrase))}.`,
    });
  }

  return cases;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Defina MONGODB_URI.");
  await mongoose.connect(uri);

  const names = [...new Set(components.map((c) => c.food))];
  const foods = await FoodItem.find({ name: { $in: names }, source: "TACO" }).lean();
  const byName = new Map(foods.map((food) => [food.name, food]));
  const missing = names.filter((name) => !byName.has(name));
  if (missing.length) throw new Error(`Alimentos ausentes no banco: ${missing.join("; ")}`);

  const cases = build().map((item, index) => {
    const reference = ({ component: c, count, meal: mealId }) => {
      const food = byName.get(c.food);
      let amount = count * (c.gramsPerUnit || 0);
      if (c.measure) {
        const measure = food.measures.find((m) => m.label === c.measure);
        if (!measure) throw new Error(`${c.food} não tem a medida ${c.measure}`);
        amount = count * measure.amount;
      }
      const factor = amount / (food.portion || 100);
      return {
        meal: mealId,
        food: c.food,
        amount: round1(amount),
        kcal: round1(food.calories * factor),
        protein_g: round1(food.protein * factor),
        carbs_g: round1(food.carbs * factor),
        fat_g: round1(food.fat * factor),
      };
    };
    const { picks, setup, ...rest } = item;
    return {
      id: `${item.kind}-${String(index + 1).padStart(3, "0")}`,
      ...rest,
      // Itens já no diário antes do relato (só nas correções).
      ...(setup ? { setup: setup.map(reference) } : {}),
      expected: picks.map(reference),
    };
  });

  const file = path.join(__dirname, "cases.json");
  fs.writeFileSync(file, `${JSON.stringify(cases, null, 1)}\n`);
  console.log(`${cases.length} casos em ${file}`);
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
