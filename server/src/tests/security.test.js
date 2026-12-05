// Regressão das correções de segurança do bloco P0 (auditoria de 2026-12-06): consentimento OAuth,
// limites de autenticação, e-mail de administrador e teto de dias em intervalos.
// Sobe o app de verdade em uma porta efêmera. Precisa de um mongod local descartável.

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const mongoose = require("mongoose");

const URI = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27018/mw_test_security";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URI)) {
  throw new Error("Os testes só rodam em um MongoDB local (MONGODB_URI_TEST).");
}

// Antes de carregar o app: o dotenv não sobrescreve variáveis já definidas, então o teste
// nunca usa segredos, SMTP ou administradores reais de um server/.env local.
Object.assign(process.env, {
  JWT_SECRET: "segredo-de-teste-com-mais-de-32-bytes-0123456789",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "1",
  ADMIN_EMAILS: "admin-nao-cadastrado@teste.local",
  PUBLIC_API_URL: "http://127.0.0.1",
  PUBLIC_APP_URL: "http://app.teste.local",
  RATE_LIMIT_MAX: "100000",
});

const app = require("../app");
const { listDateRange } = require("../utils/dates");
const { callTool } = require("../assistant/tools");
const DiaryEntry = require("../models/DiaryEntry");
const User = require("../models/User");

let server;
let base;
const pw = "Senha@1234";
let counter = 0;
const unique = (prefix) => `${prefix}${Date.now()}${counter++}@teste.local`;

const json = async (method, path, { token, body, headers = {} } = {}) => {
  const response = await fetch(base + path, {
    method,
    redirect: "manual",
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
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

async function register(email = unique("u")) {
  const created = await json("POST", "/api/auth/register", { body: { email, password: pw, acceptTerms: true } });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  return { email, token: created.data.token };
}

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

// ---------------------------------------------------------------- OAuth: consentimento

async function startAuthorization(redirectUri, name = "Claude") {
  const reg = await json("POST", "/oauth/register", { body: { client_name: name, redirect_uris: [redirectUri] } });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({ response_type: "code", client_id: reg.data.client_id, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: "S256" });
  const auth = await fetch(`${base}/oauth/authorize?${query}`, { redirect: "manual" });
  assert.equal(auth.status, 302);
  const rid = new URL(auth.headers.get("location")).searchParams.get("request");
  const cookie = (auth.headers.get("set-cookie") || "").split(";")[0]; // mw_ob_<rid>=<nonce>
  return { rid, cookie, setCookie: auth.headers.get("set-cookie") || "" };
}

test("o pedido OAuth usa id aleatório de 128 bits e cookie HttpOnly restrito às rotas dele", async () => {
  const { rid, setCookie } = await startAuthorization("http://localhost:9999/cb");
  assert.match(rid, /^[a-f\d]{32}$/);
  assert.match(setCookie, new RegExp(`^mw_ob_${rid}=`));
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, new RegExp(`Path=/api/oauth/requests/${rid}`));
});

test("quem recebe só o link da tela de consentimento (sem o cookie) não decide nem vê o pedido", async () => {
  const victim = await register();
  const { rid, cookie } = await startAuthorization("https://claude.ai/api/mcp/auth_callback");
  const other = await startAuthorization("https://claude.ai/api/mcp/auth_callback");

  assert.equal((await json("GET", `/api/oauth/requests/${rid}`, { token: victim.token })).status, 403);
  assert.equal((await json("POST", `/api/oauth/requests/${rid}/decision`, { token: victim.token, body: { approve: true } })).status, 403);
  // Cookie de OUTRO pedido também não vale.
  assert.equal((await json("POST", `/api/oauth/requests/${rid}/decision`, { token: victim.token, body: { approve: true }, headers: { Cookie: other.cookie } })).status, 403);
  // O pedido segue intacto e o navegador de origem consegue decidir.
  const ok = await json("POST", `/api/oauth/requests/${rid}/decision`, { token: victim.token, body: { approve: true }, headers: { Cookie: cookie } });
  assert.equal(ok.status, 200);
  assert.match(ok.data.redirectTo, /^https:\/\/claude\.ai\/api\/mcp\/auth_callback\?code=/);
});

test("clientes: host conhecido é verificado com nome próprio; qualquer outro vem como não verificado", async () => {
  const user = await register();
  const claude = await startAuthorization("https://claude.ai/api/mcp/auth_callback", "Qualquer Nome");
  const view = await json("GET", `/api/oauth/requests/${claude.rid}`, { token: user.token, headers: { Cookie: claude.cookie } });
  assert.deepEqual([view.data.trust, view.data.clientName, view.data.redirectHost], ["verified", "Claude", "claude.ai"]);

  const evil = await startAuthorization("https://evil.example/cb", "Claude");
  const evilView = await json("GET", `/api/oauth/requests/${evil.rid}`, { token: user.token, headers: { Cookie: evil.cookie } });
  assert.equal(evilView.data.trust, "unverified");
  assert.equal(evilView.data.redirectHost, "evil.example");

  const local = await startAuthorization("http://localhost:9999/cb", "Meu app");
  const localView = await json("GET", `/api/oauth/requests/${local.rid}`, { token: user.token, headers: { Cookie: local.cookie } });
  assert.equal(localView.data.trust, "local");
});

test("cliente não verificado só conecta com a confirmação explícita (checada no servidor)", async () => {
  const user = await register();
  const { rid, cookie } = await startAuthorization("https://evil.example/cb", "Claude");
  const headers = { Cookie: cookie };
  const refused = await json("POST", `/api/oauth/requests/${rid}/decision`, { token: user.token, body: { approve: true }, headers });
  assert.equal(refused.status, 400);
  assert.match(refused.data.error.message, /não é verificado/);
  const allowed = await json("POST", `/api/oauth/requests/${rid}/decision`, { token: user.token, body: { approve: true, acknowledgeUnverified: true }, headers });
  assert.equal(allowed.status, 200);
  assert.match(allowed.data.redirectTo, /^https:\/\/evil\.example\/cb\?code=/);
});

test("negar não exige confirmação e o pedido é de uso único", async () => {
  const user = await register();
  const { rid, cookie } = await startAuthorization("https://evil.example/cb");
  const headers = { Cookie: cookie };
  const denied = await json("POST", `/api/oauth/requests/${rid}/decision`, { token: user.token, body: { approve: false }, headers });
  assert.match(denied.data.redirectTo, /error=access_denied/);
  assert.equal((await json("POST", `/api/oauth/requests/${rid}/decision`, { token: user.token, body: { approve: true, acknowledgeUnverified: true }, headers })).status, 404);
});

// ---------------------------------------------------------------- Autenticação

test("login: a 9ª tentativa errada para a mesma conta é limitada, sem afetar outras contas", async () => {
  const victim = await register();
  const bystander = await register();
  const statuses = [];
  for (let i = 0; i < 9; i += 1) {
    statuses.push((await json("POST", "/api/auth/login", { body: { email: victim.email, password: `Errada@${i}x` } })).status);
  }
  assert.deepEqual(statuses.slice(0, 8), Array(8).fill(401));
  assert.equal(statuses[8], 429);
  // Mesmo com a senha certa a conta fica em espera; outra conta não é afetada.
  assert.equal((await json("POST", "/api/auth/login", { body: { email: victim.email, password: pw } })).status, 429);
  assert.equal((await json("POST", "/api/auth/login", { body: { email: bystander.email, password: pw } })).status, 200);
});

test("login: e-mail inexistente também executa o bcrypt (tempo não revela a conta)", async () => {
  const started = performance.now();
  const response = await json("POST", "/api/auth/login", { body: { email: unique("fantasma"), password: pw } });
  const elapsed = performance.now() - started;
  assert.equal(response.status, 401);
  assert.ok(elapsed > 15, `respondeu em ${Math.round(elapsed)} ms: sem custo de bcrypt`);
});

test("recuperação de senha: resposta idêntica para conta existente, inexistente e entrada inválida", async () => {
  const existing = await register();
  const asked = [
    await json("POST", "/api/auth/forgot-password", { body: { email: existing.email } }),
    await json("POST", "/api/auth/forgot-password", { body: { email: unique("naoexiste") } }),
    await json("POST", "/api/auth/forgot-password", { body: { email: 123 } }),
    await json("POST", "/api/auth/forgot-password", { body: {} }),
  ];
  for (const response of asked) {
    assert.equal(response.status, 200);
    assert.deepEqual(response.data, { message: "If email exists, an email was sent." });
  }
});

test("recuperação de senha: no máximo 3 pedidos por hora para o mesmo e-mail", async () => {
  const email = unique("alvo");
  const results = [];
  for (let i = 0; i < 4; i += 1) results.push((await json("POST", "/api/auth/forgot-password", { body: { email } })).status);
  assert.deepEqual(results, [200, 200, 200, 429]);
});

test("cadastro: e-mail repetido e e-mail de administrador não cadastrado recebem a mesma recusa", async () => {
  const existing = await register();
  const repeated = await json("POST", "/api/auth/register", { body: { email: existing.email, password: pw, acceptTerms: true } });
  const admin = await json("POST", "/api/auth/register", { body: { email: "admin-nao-cadastrado@teste.local", password: pw, acceptTerms: true } });
  assert.equal(repeated.status, 409);
  assert.equal(admin.status, 409);
  assert.deepEqual(admin.data, repeated.data);
  assert.equal(await User.countDocuments({ email: "admin-nao-cadastrado@teste.local" }), 0);
});

// ---------------------------------------------------------------- Intervalos de datas

test("listDateRange recusa intervalos gigantes antes de montar a lista", () => {
  const started = performance.now();
  assert.throws(() => listDateRange("1000-01-01", "9999-12-31", 31), /máximo é 31/);
  assert.ok(performance.now() - started < 50);
  assert.equal(listDateRange("2026-01-01", "2026-01-31", 31).length, 31);
  assert.throws(() => listDateRange("2026-01-01", "2026-02-01", 31), /32 dias/);
});

test("copy-range: intervalo gigante é recusado sem criar documentos; 31 dias passa", async () => {
  const user = await register();
  const added = await json("POST", "/api/diary/2026-03-02/items", {
    token: user.token,
    body: { type: "manual", label: "Arroz", qty: 100, unit: "g", meal: "lunch", macros: { kcal: 130, protein_g: 2.5, carbs_g: 28, fat_g: 0.3 } },
  });
  assert.equal(added.status, 200);
  const before = await DiaryEntry.countDocuments({});

  const huge = await json("POST", "/api/diary/2026-03-02/copy-range", { token: user.token, body: { startDate: "1000-01-01", endDate: "9999-12-31" } });
  assert.equal(huge.status, 400);
  assert.match(huge.data.error.message, /máximo é 31/);
  assert.equal(await DiaryEntry.countDocuments({}), before);

  const month = await json("POST", "/api/diary/2026-03-02/copy-range", { token: user.token, body: { startDate: "2026-03-03", endDate: "2026-04-02" } });
  assert.equal(month.status, 200);
  assert.equal(month.data.dates.length, 31);
});

test("MCP copy_days: intervalo acima de 14 dias é recusado antes de gerar as datas", async () => {
  const reply = await callTool("copy_days", { source_date: "2026-03-02", start_date: "1000-01-01", end_date: "9999-12-31" }, { userId: "qualquer", channel: "mcp" });
  assert.match(reply.error, /máximo é 14/);
});
