// Perfil físico: set_profile (MCP), POST /api/targets/profile (calculadora) e get_account.
process.env.MCP_MIN_REVIEW_MS = "0";
Object.assign(process.env, {
  JWT_SECRET: "segredo-de-teste-com-mais-de-32-bytes-0123456789",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "1",
  ADMIN_EMAILS: "admin-nao-cadastrado@teste.local",
  PUBLIC_API_URL: "http://127.0.0.1",
  PUBLIC_APP_URL: "http://app.teste.local",
  RATE_LIMIT_MAX: "100000",
});

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const mongoose = require("mongoose");

const URI = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27018/mw_test_profile";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URI)) {
  throw new Error("Os testes só rodam em um MongoDB local (MONGODB_URI_TEST).");
}

const app = require("../app");
const { callTool } = require("../assistant/tools");
const User = require("../models/User");
const UserSettings = require("../models/UserSettings");
const WeightEntry = require("../models/WeightEntry");

let server;
let base;
const mk = async (email) => (await User.create({ email, passwordHash: "x", consent: { version: "2026-12-06", acceptedAt: new Date() } }))._id.toString();
const ctx = (userId) => ({ userId, channel: "mcp" });
const profileArgs = { goal_intent: "maintain", gender: "male", age: 34, weight_kg: 82, height_cm: 180, activity: "moderate" };

test.before(async () => {
  await mongoose.connect(URI, { serverSelectionTimeoutMS: 3000 });
  await mongoose.connection.dropDatabase();
  server = http.createServer(app).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("meta manual não tem perfil: get_account avisa; set_profile salva só o perfil em dois passos e sugere (não grava) o peso", async () => {
  const user = await mk("prof1@teste.local");
  await UserSettings.create({ userId: user, weeklyTargetKcal: 18830 });

  const before = await callTool("get_account", {}, ctx(user));
  assert.ok(before.missing.includes("profile"));
  assert.equal(before.target.profile_saved, false);
  assert.match(before.profile_note, /set_profile/);

  const direct = await callTool("set_profile", { ...profileArgs, confirm: true }, ctx(user));
  assert.match(direct.error, /prévia/);
  const preview = await callTool("set_profile", profileArgs, ctx(user));
  assert.equal(preview.status, "needs_confirmation");
  assert.equal(preview.will_save.target_unchanged, true);
  assert.equal((await UserSettings.findOne({ userId: user })).profile?.goal, undefined);

  const changed = await callTool("set_profile", { ...profileArgs, age: 35, confirm: true, confirm_token: preview.confirm_token }, ctx(user));
  assert.match(changed.error, /prévia/);

  const saved = await callTool("set_profile", { ...profileArgs, confirm: true, confirm_token: preview.confirm_token }, ctx(user));
  assert.equal(saved.status, "saved", JSON.stringify(saved));
  assert.equal(saved.suggestion.kg, 82);
  const settings = await UserSettings.findOne({ userId: user }).lean();
  assert.equal(settings.weeklyTargetKcal, 18830); // meta intacta
  assert.equal(settings.profile.activity, 1.55);
  assert.equal(await WeightEntry.countDocuments({ userId: user }), 0); // só sugere

  const after = await callTool("get_account", {}, ctx(user));
  assert.ok(!after.missing.includes("profile"));
  assert.equal(after.profile.height_cm, 180);
  assert.equal(after.target.profile_saved, true);
  assert.equal(after.weight.suggestion_from_profile.kg, 82);
});

test("set_profile: atualização parcial mantém o resto; exige meta; recusa menor de 18", async () => {
  const user = await mk("prof2@teste.local");
  const noTarget = await callTool("set_profile", profileArgs, ctx(user));
  assert.match(noTarget.error, /meta/);

  await UserSettings.create({ userId: user, weeklyTargetKcal: 14000, profile: { goal: "maintain", gender: "male", age: 34, weight: 82, height: 180, activity: 1.55 } });
  const p = await callTool("set_profile", { weight_kg: 80 }, ctx(user));
  const done = await callTool("set_profile", { weight_kg: 80, confirm: true, confirm_token: p.confirm_token }, ctx(user));
  assert.equal(done.profile.weight_kg, 80);
  assert.equal(done.profile.age, 34);
  assert.equal(done.profile.height_cm, 180);

  const minor = await callTool("set_profile", { age: 16 }, ctx(user));
  assert.match(minor.error, /18/);
  const incomplete = await mk("prof3@teste.local");
  await UserSettings.create({ userId: incomplete, weeklyTargetKcal: 14000 });
  assert.match((await callTool("set_profile", { gender: "male" }, ctx(incomplete))).error, /Faltam dados/);
});

test("REST: calculadora salva só o perfil sem mudar a meta; sem meta é 409; idade < 18 é 400", async () => {
  const email = "prof4@teste.local";
  const user = await mk(email);
  const jwt = require("../middlewares/auth").signAuthToken(await User.findById(user));
  const call = async (body) => {
    const res = await fetch(`${base}/api/targets/profile`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` }, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json() };
  };
  const profile = { goal: "maintain", gender: "female", age: 30, weight: 62, height: 165, activity: 1.375 };
  assert.equal((await call({ profile })).status, 409);

  await UserSettings.create({ userId: user, weeklyTargetKcal: 12000 });
  const ok = await call({ profile });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const settings = await UserSettings.findOne({ userId: user }).lean();
  assert.equal(settings.weeklyTargetKcal, 12000);
  assert.equal(settings.profile.height, 165);
  assert.equal((await call({ profile: { ...profile, age: 16 } })).status, 400);
});
