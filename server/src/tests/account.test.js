// Exportação e exclusão de conta (LGPD). Precisa de um mongod local descartável.

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const URI = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27018/mw_test_account";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URI)) {
  throw new Error("Os testes só rodam em um MongoDB local (MONGODB_URI_TEST).");
}

// Antes de carregar código do app: nunca usar segredos reais de um server/.env local.
Object.assign(process.env, {
  JWT_SECRET: "segredo-de-teste-com-mais-de-32-bytes-0123456789",
  MONGODB_URI: URI,
});

const { requireAuth } = require("../middlewares/auth");
const { errorHandler } = require("../middlewares/error");
const accountRoutes = require("../routes/account");
const { exportAccountData, deleteAccountData } = require("../utils/accountData");
const User = require("../models/User");
const UserSettings = require("../models/UserSettings");
const DiaryEntry = require("../models/DiaryEntry");
const WeightEntry = require("../models/WeightEntry");
const BodyFatEntry = require("../models/BodyFatEntry");
const SavedMeal = require("../models/SavedMeal");
const FoodPreset = require("../models/FoodPreset");
const FoodItem = require("../models/FoodItem");
const WeeklyReview = require("../models/WeeklyReview");
const AssistantConversation = require("../models/AssistantConversation");
const AssistantJob = require("../models/AssistantJob");
const AssistantDraft = require("../models/AssistantDraft");
const OAuthToken = require("../models/OAuthToken");
const OAuthClient = require("../models/OAuthClient");
const OAuthCode = require("../models/OAuthCode");
const Event = require("../models/Event");
const Lead = require("../models/Lead");

const PW = "Senha@1234";
let server;
let base;
let counter = 0;

test.before(async () => {
  await mongoose.connect(URI, { serverSelectionTimeoutMS: 3000 });
  await mongoose.connection.dropDatabase();
  const app = express();
  app.use(express.json());
  app.use("/api/account", requireAuth, accountRoutes);
  app.use(errorHandler);
  server = http.createServer(app).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const tokenFor = (user) => jwt.sign({ sub: String(user._id), email: user.email }, process.env.JWT_SECRET);

const call = async (method, path, { user, body } = {}) => {
  const response = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(user ? { Authorization: `Bearer ${tokenFor(user)}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: response.status, data, headers: response.headers };
};

const item = { label: "Arroz", qty: 100, unit: "g", kcal: 130, protein_g: 2.5, carbs_g: 28, fat_g: 0.3, source: "manual" };

// Cria um usuário com dados em todas as coleções que guardam dados da conta.
async function seedUser(tag, userOverrides = {}) {
  const n = counter++;
  const user = await User.create({
    email: `${tag}${n}@teste.local`,
    passwordHash: await bcrypt.hash(PW, 4),
    plan: "plus",
    stripeCustomerId: `cus_${tag}${n}`,
    resetPasswordToken: `reset-${tag}${n}`,
    goalWeightKg: 70,
    consent: { version: "2026-01", acceptedAt: new Date() },
    ...userOverrides,
  });
  const id = String(user._id);
  await UserSettings.create({ userId: id, weeklyTargetKcal: 14000, profile: { goal: "lose", age: 30 } });
  await DiaryEntry.create({ userId: id, date: "2026-12-01", items: [item], totals: { kcal: 130, protein_g: 2.5, carbs_g: 28, fat_g: 0.3 } });
  await WeightEntry.create({ userId: id, date: "2026-12-01", weightKg: 80 });
  await BodyFatEntry.create({ userId: id, date: "2026-12-01", pct: 20, source: "manual" });
  await SavedMeal.create({ userId: id, name: `Café ${tag}`, nameKey: `cafe ${tag}`, items: [item] });
  await FoodPreset.create({ userId: id, name: "Pão", serving: { label: "fatia", qty: 1, unit: "un" }, macros: { kcal: 70, protein_g: 2, carbs_g: 12, fat_g: 1 } });
  await WeeklyReview.create({ userId: user._id, weekStartDate: "2026-11-30", analysis: `análise ${tag}` });
  await AssistantConversation.create({ userId: id, messages: [{ role: "user", content: `oi ${tag}` }], view: [] });
  await AssistantJob.create({ userId: id });
  await AssistantDraft.create({ userId: id, date: "2026-12-01", expiresAt: new Date(Date.now() + 3600e3) });
  const clientId = `client-${tag}${n}`;
  await OAuthClient.create({ clientId, name: `Claude ${tag}`, redirectUris: ["https://claude.ai/cb"] });
  await OAuthToken.create({
    userId: id,
    clientId,
    accessHash: crypto.randomBytes(16).toString("hex"),
    refreshHash: crypto.randomBytes(16).toString("hex"),
    accessExpiresAt: new Date(Date.now() + 3600e3),
    refreshExpiresAt: new Date(Date.now() + 86400e3),
  });
  await OAuthCode.create({ codeHash: crypto.randomBytes(16).toString("hex"), userId: id, clientId, redirectUri: "https://claude.ai/cb", codeChallenge: "x" });
  await Event.create([{ name: "login", userId: id }, { name: "login", userId: id }, { name: "item_added", userId: id }]);
  await Lead.create({ userId: user._id, name: "Fulano", email: user.email, phone: "11999999999", planOfInterest: "plus" });
  return user;
}

const COLLECTIONS = [DiaryEntry, WeightEntry, BodyFatEntry, SavedMeal, UserSettings, FoodPreset, WeeklyReview, AssistantConversation, AssistantJob, AssistantDraft, OAuthToken, OAuthCode, Event, Lead];
const countFor = async (user) => {
  const id = String(user._id);
  const filter = { $in: [id, user._id] };
  const rows = await Promise.all(COLLECTIONS.map((M) => M.collection.countDocuments({ userId: filter })));
  return { rows, user: await User.collection.countDocuments({ _id: user._id }) };
};

test("exportação reúne os dados do usuário e nunca vaza segredos nem dados de outra conta", async () => {
  const a = await seedUser("exp-a");
  const b = await seedUser("exp-b");
  const data = await exportAccountData(a._id);

  assert.equal(data.version, 1);
  assert.ok(Date.parse(data.exported_at));
  assert.equal(data.account.email, a.email);
  assert.equal(data.account.plan, "plus");
  assert.equal(data.account.goalWeightKg, 70);
  assert.equal(data.account.consent.version, "2026-01");
  assert.equal(data.settings.weeklyTargetKcal, 14000);
  assert.equal(data.settings.profile.age, 30);
  assert.equal(data.diary.length, 1);
  assert.equal(data.diary[0].date, "2026-12-01");
  assert.equal(data.diary[0].items[0].label, "Arroz");
  assert.equal(data.diary[0].totals.kcal, 130);
  assert.equal(data.weights[0].weightKg, 80);
  assert.equal(data.bodyFat[0].pct, 20);
  assert.equal(data.savedMeals[0].name, "Café exp-a");
  assert.equal(data.presets[0].name, "Pão");
  assert.equal(data.weeklyReviews[0].analysis, "análise exp-a");
  assert.equal(data.assistantConversations[0].messages[0].content, "oi exp-a");
  assert.deepEqual(Object.keys(data.connections[0]).sort(), ["client", "connectedAt", "lastUsedAt", "revoked"]);
  assert.equal(data.connections[0].client, "Claude exp-a");
  assert.equal(data.leads[0].name, "Fulano");
  assert.deepEqual(data.eventCounts, { item_added: 1, login: 2 });

  const text = JSON.stringify(data);
  const token = await OAuthToken.findOne({ userId: String(a._id) }).lean();
  for (const secret of ["passwordHash", a.passwordHash, "resetPasswordToken", `reset-exp-a`, "stripeCustomerId", `cus_exp-a`, "accessHash", "refreshHash", token.accessHash, token.refreshHash, "__v"]) {
    assert.ok(!text.includes(secret), `a exportação não pode conter ${secret}`);
  }
  assert.ok(!text.includes(b.email) && !text.includes("exp-b") && !text.includes(String(b._id)), "dados de outra conta vazaram");
});

test("exclusão apaga tudo do usuário, preserva o outro, anonimiza o catálogo e é idempotente", async () => {
  const a = await seedUser("del-a");
  const b = await seedUser("del-b");
  const idA = String(a._id);
  const idB = String(b._id);

  await FoodItem.collection.insertMany([
    { name: "Proposto por A", proposedBy: idA, source: "ai_mcp", per100g: {}, createdAt: new Date() },
    { name: "Criado por A", createdBy: idA, source: "user", createdAt: new Date() },
    { name: "Proposto por B", proposedBy: idB, source: "ai_mcp", createdAt: new Date() },
  ]);

  const beforeB = await countFor(b);
  assert.ok(beforeB.rows.every((n) => n > 0) && beforeB.user === 1);

  const counts = await deleteAccountData(a._id);
  assert.equal(counts.user, 1);
  for (const key of ["diaryEntries", "weights", "bodyFat", "savedMeals", "settings", "presets", "weeklyReviews", "assistantConversations", "assistantJobs", "assistantDrafts", "oauthTokens", "oauthCodes", "leads"]) {
    assert.equal(counts[key], 1, key);
  }
  assert.equal(counts.events, 3);
  assert.equal(counts.foodItemsAnonymised, 2);
  assert.ok(Object.values(counts).every((v) => typeof v === "number"));

  const afterA = await countFor(a);
  assert.ok(afterA.rows.every((n) => n === 0) && afterA.user === 0);
  assert.deepEqual(await countFor(b), beforeB);

  const foods = await FoodItem.collection.find({ name: { $in: ["Proposto por A", "Criado por A"] } }).toArray();
  assert.equal(foods.length, 2);
  for (const food of foods) {
    assert.ok(!("proposedBy" in food) && !("createdBy" in food));
  }
  assert.equal(await FoodItem.collection.countDocuments({ proposedBy: idB }), 1);

  const again = await deleteAccountData(a._id);
  assert.ok(Object.values(again).every((v) => v === 0), JSON.stringify(again));
  await assert.rejects(exportAccountData(a._id), { status: 404 });
});

test("HTTP: senha errada responde 401 e não apaga nada; sem confirmação responde 400", async () => {
  const user = await seedUser("http-wrong");
  const before = await countFor(user);

  const wrong = await call("DELETE", "/api/account", { user, body: { password: "errada", confirm: "EXCLUIR" } });
  assert.equal(wrong.status, 401);
  assert.equal(typeof wrong.data.error.message, "string");

  const noConfirm = await call("DELETE", "/api/account", { user, body: { password: PW, confirm: "sim" } });
  assert.equal(noConfirm.status, 400);

  assert.equal((await call("DELETE", "/api/account", { body: { password: PW, confirm: "EXCLUIR" } })).status, 401);
  assert.deepEqual(await countFor(user), before);
});

test("HTTP: assinatura paga ativa bloqueia a exclusão com 409", async () => {
  const user = await seedUser("http-sub", { stripeSubscriptionId: "sub_123", subscriptionStatus: "active" });
  const res = await call("DELETE", "/api/account", { user, body: { password: PW, confirm: "EXCLUIR" } });
  assert.equal(res.status, 409);
  assert.equal(await User.countDocuments({ _id: user._id }), 1);

  await User.updateOne({ _id: user._id }, { subscriptionStatus: "canceled" });
  assert.equal((await call("DELETE", "/api/account", { user, body: { password: PW, confirm: "EXCLUIR" } })).status, 200);
});

test("HTTP: exportação como anexo sem cache e exclusão com a senha correta", async () => {
  const user = await seedUser("http-ok");
  const exported = await call("GET", "/api/account/export", { user });
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get("content-disposition"), /^attachment; filename="macroweek-dados-\d{4}-\d{2}-\d{2}\.json"$/);
  assert.equal(exported.headers.get("cache-control"), "no-store");
  assert.equal(exported.data.account.email, user.email);
  assert.equal((await call("GET", "/api/account/export")).status, 401);

  const deleted = await call("DELETE", "/api/account", { user, body: { password: PW, confirm: "EXCLUIR" } });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.data.deleted, true);
  assert.equal(deleted.data.counts.user, 1);
  const after = await countFor(user);
  assert.ok(after.rows.every((n) => n === 0) && after.user === 0);
});

test("HTTP: após 5 senhas erradas a exclusão é limitada com 429", async () => {
  const user = await seedUser("http-limit");
  for (let i = 0; i < 5; i++) {
    assert.equal((await call("DELETE", "/api/account", { user, body: { password: "errada", confirm: "EXCLUIR" } })).status, 401);
  }
  const blocked = await call("DELETE", "/api/account", { user, body: { password: PW, confirm: "EXCLUIR" } });
  assert.equal(blocked.status, 429);
  assert.equal(await User.countDocuments({ _id: user._id }), 1);
});
