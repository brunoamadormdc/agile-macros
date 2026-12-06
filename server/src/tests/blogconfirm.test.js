// set_post_image em artigo publicado: confirmação em dois passos com referências de arquivo do ChatGPT
// (download_url assinado que muda a cada chamada), em requisições MCP independentes.
// Sobe o app de verdade em uma porta efêmera. Precisa de um mongod local descartável.

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const mongoose = require("mongoose");

const URI = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27018/mw_test_blogconfirm";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URI)) {
  throw new Error("Os testes só rodam em um MongoDB local (MONGODB_URI_TEST).");
}

const ADMIN_EMAIL = "admin-blog@teste.local";
Object.assign(process.env, {
  JWT_SECRET: "segredo-de-teste-com-mais-de-32-bytes-0123456789",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "1",
  ADMIN_EMAILS: ADMIN_EMAIL,
  PUBLIC_API_URL: "http://127.0.0.1",
  PUBLIC_APP_URL: "http://app.teste.local",
  PUBLIC_SITE_URL: "https://site.teste.local",
  RATE_LIMIT_MAX: "100000",
});

const app = require("../app");
const env = require("../config/env");
const OAuthToken = require("../models/OAuthToken");
const OAuthRequest = require("../models/OAuthRequest");
const OAuthClient = require("../models/OAuthClient");
const BlogPost = require("../models/BlogPost");
const User = require("../models/User");
const { signAuthToken } = require("../middlewares/auth");
const { LEGAL_VERSION } = require("../config/legal");
const { auditPost } = require("../blog/audit");
const { blogTools } = require("../mcp/blog");
const https = require("node:https");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const sharp = require("sharp");
const BlogMedia = require("../models/BlogMedia");
const media = require("../blog/media");

let server;
let base;
const pw = "Senha@1234";
const sha = (value) => crypto.createHash("sha256").update(value).digest("hex");

async function http_(method, path, { token, body, headers = {} } = {}) {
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
}

async function register(email) {
  const created = await http_("POST", "/api/auth/register", { body: { email, password: pw, acceptTerms: true } });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  return { email, token: created.data.token, id: created.data.user?.id || String((await User.findOne({ email }))._id) };
}

// Token OAuth emitido direto no banco (o fluxo de consentimento é testado à parte).
async function grant(userId, resource) {
  const access = crypto.randomBytes(24).toString("base64url");
  await OAuthToken.create({
    userId,
    clientId: "c-teste",
    resource,
    accessHash: sha(access),
    refreshHash: sha(`${access}-r`),
    accessExpiresAt: new Date(Date.now() + 3600e3),
    refreshExpiresAt: new Date(Date.now() + 86400e3),
  });
  return access;
}

const BLOG = () => `${env.publicApiUrl}/mcp/blog`;
const DIARY = () => `${env.publicApiUrl}/mcp`;

async function rpc(path, token, method, params, id = 1) {
  return http_("POST", path, { token, body: { jsonrpc: "2.0", id, method, params } });
}
async function call(token, name, args = {}) {
  const res = await rpc("/mcp/blog", token, "tools/call", { name, arguments: args });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return JSON.parse(res.data.result.content[0].text);
}

const FILLER =
  "Contar calorias fica mais simples quando você olha para a semana inteira em vez de cada dia isolado. Um dia acima da meta pode ser compensado nos outros, e o MacroWeek mostra esse saldo para você. ";
function section(title, repeat = 4) {
  return `## ${title}\n\n${FILLER.repeat(repeat)}\n\n`;
}
function goodBody() {
  return (
    `Se você quer entender o déficit calórico sem culpa, a resposta curta é: depende do seu gasto e do seu ritmo. ${FILLER}\n\n` +
    section("Como funciona o déficit calórico") +
    section("Quanto cortar por dia") +
    section("Como usar a calculadora") +
    section("Exemplo com alimentos brasileiros") +
    "Veja a [calculadora de TMB e GET](/calculadora-tmb-get), consulte a [tabela TACO](/tabela-taco) e leia mais sobre [arroz integral cozido](/tabela-taco/arroz-integral-cozido).\n\n" +
    "Quer acompanhar tudo pela semana? [Crie sua conta grátis no MacroWeek](https://app.macroweek.com.br/register).\n\n" +
    "Este conteúdo é informativo e não substitui a orientação de um nutricionista ou médico.\n"
  );
}
const goodPost = (over = {}) => ({
  title: "Déficit calórico: quanto cortar sem perder massa",
  description: "Entenda o déficit calórico, quanto cortar por dia e como usar a meta semanal para emagrecer sem culpa, com exemplos brasileiros.",
  body_markdown: goodBody(),
  keywords: ["déficit calórico", "meta semanal"],
  category: "metas-e-metabolismo",
  faq: [
    { q: "O que é déficit calórico?", a: "É comer menos calorias do que o corpo gasta ao longo do tempo, de forma moderada e sustentável." },
    { q: "Posso cortar muitas calorias?", a: "Não: cortes grandes aumentam o risco de perder massa magra. Respeite o piso de segurança de calorias." },
    { q: "A meta semanal funciona?", a: "Sim, porque um dia acima da meta pode ser compensado nos demais dias da semana." },
  ],
  ...over,
});

let admin;
let normal;
let adminBlog;

test.before(async () => {
  await mongoose.connect(URI, { serverSelectionTimeoutMS: 3000 });
  await mongoose.connection.dropDatabase();
  server = http.createServer(app).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  // Contas de administrador não se cadastram pela API: já precisam existir.
  const adminUser = await User.create({ email: ADMIN_EMAIL, passwordHash: "x".repeat(60), consent: { version: LEGAL_VERSION, acceptedAt: new Date() } });
  admin = { email: ADMIN_EMAIL, token: signAuthToken(adminUser), id: String(adminUser._id) };
  normal = await register("usuario-comum-blog@teste.local");
  adminBlog = await grant(admin.id, BLOG());
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

// ---------------------------------------------------------------- utilitários

// Imagem de teste: degradê com um pouco de ruído (comprime como uma foto simples).
async function testImage({ width = 1600, height = 900, format = "png", noise = 6, exif = false } = {}) {
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 3;
      const n = noise ? Math.floor(Math.random() * noise) : 0;
      raw[i] = ((x / width) * 255 + n) & 255;
      raw[i + 1] = ((y / height) * 255 + n) & 255;
      raw[i + 2] = (((x + y) / (width + height)) * 255 + n) & 255;
    }
  }
  let img = sharp(raw, { raw: { width, height, channels: 3 } });
  if (format === "jpeg") img = img.jpeg({ quality: 92 });
  else if (format === "webp") img = img.webp();
  else img = img.png();
  if (exif) img = img.withExif({ IFD0: { Copyright: "Segredo do fotógrafo" } });
  return img.toBuffer();
}

const PROMPT_OK = "Fotografia realista, luz natural, mulher adulta fictícia sorrindo em uma cozinha brasileira com arroz, feijão e salada, sem texto, sem letras, sem rótulos, sem logos.";
const DECL = { ai_generated: true, fictional_people_only: true, no_text_or_labels: true };
const imgArgs = (id, over = {}) => ({ id, url: "https://imagens.exemplo.com/capa.png", alt: "Mulher sorrindo na cozinha com prato de arroz e feijão", prompt: PROMPT_OK, declarations: DECL, ...over });

let realFetch;
test.beforeEach(() => {
  realFetch = media.remote.fetch;
});
test.afterEach(() => {
  media.remote.fetch = realFetch;
});
const serve = (buffer) => {
  const calls = [];
  media.remote.fetch = async (url) => {
    calls.push(url);
    return buffer;
  };
  return calls;
};
const newPost = async (title, keyword) => (await call(adminBlog, "create_post", goodPost({ title, keywords: [keyword] }))).id;

// ---------------------------------------------------------------- reprodução

// O ChatGPT resolve o parâmetro `file` a cada chamada: o file_id é o mesmo, mas o download_url é uma
// URL assinada nova (e pode vir com campos extras). Cada chamada abaixo usa um token OAuth distinto.
let signedCounter = 0;
const fileRef = (fileId = "file_abc123") => ({
  file_id: fileId,
  download_url: `https://files.oaiusercontent.example/${fileId}?sig=${crypto.randomBytes(8).toString("hex")}&n=${(signedCounter += 1)}`,
  mime_type: "image/png",
  name: "capa.png",
});
const fileArgs = (id, over = {}) => ({ id, file: fileRef(), alt: "Mulher sorrindo na cozinha com prato de arroz e feijão", prompt: PROMPT_OK, declarations: DECL, ...over });

let FIXED;
test.before(async () => {
  FIXED = await testImage({ noise: 0 });
});

async function liveSession() {
  const id = await newPost(`Artigo publicado ${crypto.randomBytes(3).toString("hex")} para trocar a imagem de capa com segurança`, "capa");
  const p = await call(adminBlog, "publish_post", { id });
  await call(adminBlog, "publish_post", { id, confirm_token: p.confirm_token });
  return id;
}

async function captureLogs(fn) {
  const lines = [];
  const original = console.log;
  console.log = (...args) => {
    lines.push(args.join(" "));
  };
  try {
    return { result: await fn(), logs: lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) };
  } finally {
    console.log = original;
  }
}

test("REPRODUÇÃO: download_url assinado diferente entre as duas chamadas não pode invalidar o confirm_token", async () => {
  const id = await liveSession();
  const bytes = await testImage();
  const fetched = [];
  media.remote.fetch = async (url) => {
    fetched.push(url);
    return bytes;
  };
  const tokenA = await grant(admin.id, BLOG());
  const tokenB = await grant(admin.id, BLOG()); // outra sessão/conexão do mesmo administrador

  const first = fileArgs(id);
  const preview = await call(tokenA, "set_post_image", first);
  assert.equal(preview.status, "needs_confirmation", JSON.stringify(preview));
  assert.ok(preview.confirm_token);
  const keyBefore = (await BlogPost.findById(id)).image;
  assert.equal(keyBefore, undefined, "a prévia não pode gravar nada");

  // Segunda requisição: mesmos dados, mas o ChatGPT devolve um download_url novo para o mesmo arquivo.
  const second = { ...first, file: fileRef("file_abc123"), confirm_token: preview.confirm_token };
  assert.notEqual(second.file.download_url, first.file.download_url);
  const done = await call(tokenB, "set_post_image", second);
  assert.ok(done.image, JSON.stringify(done));
  assert.match(done.message, /já público/);
  assert.ok((await BlogPost.findById(id)).image.key);
  assert.equal(await BlogMedia.countDocuments({ postId: id }), 1);
  assert.equal(fetched.length, 2, "uma leitura na prévia (validação) e outra na confirmação");
});

// ---------------------------------------------------------------- servidor HTTPS local (transferência real de bytes)

// O ChatGPT entrega um download_url HTTPS. Aqui um servidor local faz esse papel (certificado de teste); o
// transporte do download é trocado só nos testes (em produção: DNS conferido, só 443, TLS validado).
let fileServer;
let serverPort;
let served = { body: null, type: "image/png", hits: [], redirectTo: null, declaredLength: null };
let tlsAvailable = true;
const original = { lookup: media.transport.lookup, allowedPorts: media.transport.allowedPorts, tlsOptions: media.transport.tlsOptions };

test.before(async () => {
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-tls-"));
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", `${dir}/k.pem`, "-out", `${dir}/c.pem`, "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
    fileServer = https.createServer({ key: fs.readFileSync(`${dir}/k.pem`), cert: fs.readFileSync(`${dir}/c.pem`) }, (req, res) => {
      served.hits.push(req.url);
      if (served.redirectTo && req.url.startsWith("/redir")) {
        res.writeHead(302, { Location: served.redirectTo });
        return res.end();
      }
      const headers = { "Content-Type": served.type };
      if (served.declaredLength !== null) headers["Content-Length"] = String(served.declaredLength);
      res.writeHead(200, headers);
      res.end(served.body);
    });
    await new Promise((resolve) => fileServer.listen(0, "127.0.0.1", resolve));
    serverPort = fileServer.address().port;
    media.transport.lookup = require("node:dns").lookup;
    media.transport.allowedPorts = new Set(["", "443", String(serverPort)]);
    media.transport.tlsOptions = { rejectUnauthorized: false };
  } catch {
    tlsAvailable = false; // sem openssl: os testes de transferência real são ignorados
  }
});
test.after(async () => {
  Object.assign(media.transport, original);
  if (fileServer) await new Promise((resolve) => fileServer.close(resolve));
});
const fileUrl = (name = "f") => `https://127.0.0.1:${serverPort}/${name}?sig=${crypto.randomBytes(8).toString("hex")}`;
const serveBytes = (body, type = "image/png") => {
  served = { body, type, hits: [], redirectTo: null, declaredLength: null };
};
const realRefs = (id, fileId = "file_real_1", over = {}) => ({ id, file: { file_id: fileId, download_url: fileUrl(), mime_type: "image/png", name: "capa.png" }, alt: "Mulher sorrindo na cozinha com prato de arroz e feijão", prompt: PROMPT_OK, declarations: DECL, ...over });

// ---------------------------------------------------------------- fluxo completo com bytes reais

test("duas requisições MCP independentes, download_url diferente a cada chamada e bytes reais por HTTPS: confirma e associa ao artigo", async (t) => {
  if (!tlsAvailable) return t.skip("openssl indisponível");
  const id = await liveSession();
  const source = await testImage({ format: "jpeg", exif: true });
  serveBytes(source, "image/jpeg");
  const tokenA = await grant(admin.id, BLOG());
  const tokenB = await grant(admin.id, BLOG());
  media.remote.fetch = realFetch; // transporte real (HTTPS local)

  const a = realRefs(id);
  const preview = await call(tokenA, "set_post_image", a);
  assert.equal(preview.status, "needs_confirmation", JSON.stringify(preview));
  assert.equal(preview.image_preview.sha256_prefix, crypto.createHash("sha256").update(source).digest("hex").slice(0, 12));
  assert.equal(preview.image_preview.replaces_current_cover, false);
  assert.equal((await BlogPost.findById(id)).image, undefined);
  assert.equal(await BlogMedia.countDocuments({ postId: id }), 0);

  const b = { ...realRefs(id), confirm_token: preview.confirm_token }; // outra URL assinada, mesmo arquivo
  assert.notEqual(b.file.download_url, a.file.download_url);
  const done = await call(tokenB, "set_post_image", b);
  assert.ok(done.image, JSON.stringify(done));
  assert.equal(served.hits.length, 2);

  // Associação: a imagem pertence a ESTE artigo, com a chave publicada, o hash dos bytes enviados e o alt informado.
  const post = await BlogPost.findById(id);
  const stored = await BlogMedia.findOne({ postId: id }).select("+w1200 +og");
  assert.ok(stored);
  assert.equal(stored.key, post.image.key);
  assert.equal(stored.sha256, crypto.createHash("sha256").update(source).digest("hex"));
  assert.equal(stored.alt, a.alt);
  assert.equal(String(stored.postId), String(id));
  assert.equal(await BlogMedia.countDocuments({ postId: { $ne: id }, key: stored.key }), 0);
  const served1200 = Buffer.from(await (await fetch(`${base}/api/blog/media/${stored.key}/1200.webp`)).arrayBuffer());
  assert.ok(served1200.equals(Buffer.from(stored.w1200)));
  // Processamento: WebP 1200x630 e JPEG de compartilhamento, sem EXIF, bem menores que a origem.
  const webp = await sharp(stored.w1200).metadata();
  const jpeg = await sharp(stored.og).metadata();
  assert.deepEqual([webp.format, webp.width, webp.height], ["webp", 1200, 630]);
  assert.deepEqual([jpeg.format, jpeg.width, jpeg.height], ["jpeg", 1200, 630]);
  assert.equal(webp.exif, undefined);
  assert.ok(stored.w1200.length < source.length / 3);
});

test("a confirmação continua amarrada aos dados: bytes diferentes, alt, prompt, declarações ou artigo diferentes são recusados", async (t) => {
  if (!tlsAvailable) return t.skip("openssl indisponível");
  const id = await liveSession();
  const other = await liveSession();
  media.remote.fetch = realFetch;
  const before = await BlogMedia.countDocuments({});

  // testImage tem ruído aleatório: "mesmos bytes" exige reutilizar um buffer fixo.
  const fixed = await testImage();
  serveBytes(fixed);
  const p2 = await call(adminBlog, "set_post_image", realRefs(id));
  const t2 = p2.confirm_token;

  serveBytes(await testImage({ noise: 40 }));
  let r = await call(adminBlog, "set_post_image", realRefs(id, "file_real_1", { confirm_token: t2 }));
  assert.equal(r.code, "confirm_mismatch", `bytes diferentes: ${JSON.stringify(r)}`);

  serveBytes(fixed);
  r = await call(adminBlog, "set_post_image", realRefs(id, "file_real_1", { alt: "Outra descrição qualquer da imagem de capa", confirm_token: t2 }));
  assert.equal(r.code, "confirm_mismatch", "alt diferente");
  r = await call(adminBlog, "set_post_image", realRefs(id, "file_real_1", { prompt: `${PROMPT_OK} Com mais luz natural.`, confirm_token: t2 }));
  assert.equal(r.code, "confirm_mismatch", "prompt diferente");
  r = await call(adminBlog, "set_post_image", realRefs(id, "file_real_1", { declarations: { ...DECL, ai_generated: true, fictional_people_only: true, no_text_or_labels: true }, confirm_token: t2 }));
  assert.ok(r.image, "declarações iguais (mesma ordem de chaves ou não) continuam valendo: " + JSON.stringify(r));
  // artigo diferente com o token do primeiro
  const p3 = await call(adminBlog, "set_post_image", realRefs(id));
  r = await call(adminBlog, "set_post_image", realRefs(other, "file_real_1", { confirm_token: p3.confirm_token }));
  assert.equal(r.code, "confirm_mismatch", "token de outro artigo");
  assert.equal(await BlogMedia.countDocuments({ postId: other }), 0);
  assert.equal(await BlogMedia.countDocuments({}), before + 1, "só a confirmação válida grava");
});

test("token de outra ação, de outro administrador, malformado, expirado ou ausente: cada um é recusado com o motivo certo", async () => {
  const id = await liveSession();
  media.remote.fetch = async () => FIXED;
  const preview = await call(adminBlog, "set_post_image", fileArgs(id));
  assert.equal(preview.status, "needs_confirmation");
  const args = (token) => fileArgs(id, { confirm_token: token });

  // ausente
  assert.equal((await call(adminBlog, "set_post_image", fileArgs(id))).status, "needs_confirmation");
  // malformado / expirado
  assert.equal((await call(adminBlog, "set_post_image", args("lixo"))).code, "confirm_malformed");
  assert.equal((await call(adminBlog, "set_post_image", args("a.b.c"))).code, "confirm_malformed");
  const expired = (await call(adminBlog, "set_post_image", args(`${Date.now() - 1000}.${preview.confirm_token.split(".")[1]}`)));
  assert.equal(expired.code, "confirm_expired");
  assert.match(expired.error, /expirou/);
  // assinatura adulterada
  const forged = `${preview.confirm_token.split(".")[0]}.${"A".repeat(preview.confirm_token.split(".")[1].length)}`;
  assert.equal((await call(adminBlog, "set_post_image", args(forged))).code, "confirm_mismatch");
  // token de outra ação do MESMO artigo (publicar/remover imagem) não vale para trocar a imagem
  const rm = await call(adminBlog, "unpublish_post", { id });
  assert.equal((await call(adminBlog, "set_post_image", args(rm.confirm_token))).code, "confirm_mismatch");
  // outro administrador
  const second = await User.create({ email: "segundo-admin-blog@teste.local", passwordHash: "x".repeat(60), consent: { version: LEGAL_VERSION, acceptedAt: new Date() } });
  env.adminEmails.push("segundo-admin-blog@teste.local");
  try {
    const otherToken = await grant(String(second._id), BLOG());
    assert.equal((await call(otherToken, "set_post_image", args(preview.confirm_token))).code, "confirm_mismatch");
  } finally {
    env.adminEmails.pop();
  }
  assert.equal(await BlogMedia.countDocuments({ postId: id }), 0, "nada foi gravado");
  // e o token legítimo ainda funciona depois de todas as tentativas
  assert.ok((await call(adminBlog, "set_post_image", args(preview.confirm_token))).image);
});

// ---------------------------------------------------------------- logs, estado e TTL

test("logs estruturados dizem a causa e qual campo mudou, sem expor token, URL assinada, prompt ou texto", async () => {
  const id = await liveSession();
  media.remote.fetch = async () => FIXED;
  const first = fileArgs(id);
  const { result: preview, logs: issuedLogs } = await captureLogs(() => call(adminBlog, "set_post_image", first));
  const issued = issuedLogs.find((l) => l.evt === "confirm_token_issued");
  assert.ok(issued, JSON.stringify(issuedLogs));
  assert.equal(issued.tool, "set_post_image");
  assert.ok(issued.cid);
  assert.deepEqual(Object.keys(issued.fields).sort(), ["alt", "declarations", "id", "image_sha256", "prompt"]);

  // mesma imagem (mesmo hash), mas o alt mudou: o log tem de apontar exatamente o campo alt
  const changed = { ...first, file: fileRef(), alt: "Descrição alterada entre a prévia e a confirmação", confirm_token: preview.confirm_token };
  const { result, logs } = await captureLogs(() => call(adminBlog, "set_post_image", changed));
  assert.equal(result.code, "confirm_mismatch");
  const rejected = logs.find((l) => l.evt === "confirm_token_rejected");
  assert.ok(rejected, JSON.stringify(logs));
  assert.equal(rejected.reason, "confirm_mismatch");
  assert.ok(rejected.token_ttl_left_s > 0 && rejected.token_ttl_left_s <= 900);
  const differing = Object.keys(issued.fields).filter((k) => issued.fields[k] !== rejected.fields[k]);
  assert.deepEqual(differing, ["alt"], "o único campo diferente deve ser alt (a URL assinada nem entra no token)");
  const text = JSON.stringify(logs);
  for (const secret of [preview.confirm_token, preview.confirm_token.split(".")[1], first.file.download_url, "sig=", first.prompt, first.alt, changed.alt]) {
    assert.ok(!text.includes(secret), `o log não pode conter: ${String(secret).slice(0, 30)}`);
  }
  const rejectedCall = logs.find((l) => l.evt === "mcp_blog_call");
  assert.equal(rejectedCall.ok, false);
});

test("o token é sem estado: vale em outra instância do servidor (módulo recarregado), recusa outro segredo e respeita o TTL de 15 min", () => {
  const modPath = require.resolve("../assistant/confirmToken");
  const a = require(modPath);
  const token = a.issueConfirmToken("u1", "blog:x:1", { id: "1", image_sha256: "abc" });
  delete require.cache[modPath];
  const b = require(modPath); // "outra instância": nenhum estado em memória compartilhado
  assert.notEqual(a, b);
  assert.doesNotThrow(() => b.requireConfirmToken("u1", "blog:x:1", { id: "1", image_sha256: "abc", confirm_token: token }, token));
  assert.throws(() => b.requireConfirmToken("u2", "blog:x:1", { id: "1", image_sha256: "abc" }, token), (e) => e.payload.code === "confirm_mismatch");
  assert.throws(() => b.requireConfirmToken("u1", "blog:x:2", { id: "1", image_sha256: "abc" }, token), (e) => e.payload.code === "confirm_mismatch");
  const saved = env.jwtSecret;
  env.jwtSecret = "outro-segredo-completamente-diferente-0123456789";
  try {
    assert.throws(() => b.requireConfirmToken("u1", "blog:x:1", { id: "1", image_sha256: "abc" }, token), (e) => e.payload.code === "confirm_mismatch");
  } finally {
    env.jwtSecret = saved;
  }
  // TTL: exp no futuro próximo vale; o prazo emitido é de 15 minutos
  const [exp] = token.split(".");
  const left = (Number(exp) - Date.now()) / 1000;
  assert.ok(left > 14 * 60 && left <= 15 * 60, `TTL = ${left}s`);
  const realNow = Date.now;
  Date.now = () => realNow() + 16 * 60 * 1000;
  try {
    assert.throws(() => b.requireConfirmToken("u1", "blog:x:1", { id: "1", image_sha256: "abc" }, token), (e) => e.payload.code === "confirm_expired");
  } finally {
    Date.now = realNow;
  }
});

// ---------------------------------------------------------------- schema do parâmetro file

test("schema de `file`: objeto do ChatGPT (download_url + file_id + extras) é aceito; string solta, objeto sem URL e URL http são recusados com clareza", async () => {
  const listed = await rpc("/mcp/blog", adminBlog, "tools/list");
  const tool = listed.data.result.tools.find((t) => t.name === "set_post_image");
  assert.equal(tool.inputSchema.properties.file.type, "object");
  assert.deepEqual(Object.keys(tool.inputSchema.properties.file.properties).sort(), ["download_url", "file_id"]);
  assert.deepEqual(tool.inputSchema.properties.file.required, ["download_url"]);
  assert.deepEqual(tool._meta["openai/fileParams"], ["file"]);

  const id = await newPost(`Schema do parâmetro de arquivo ${crypto.randomBytes(3).toString("hex")}: aceita objetos do ChatGPT`, "schema");
  media.remote.fetch = async () => FIXED;
  // extras (mime_type, name, size) + url:null + url:"" não atrapalham
  const ok = await call(adminBlog, "set_post_image", { ...fileArgs(id), url: null });
  assert.ok(ok.image, JSON.stringify(ok));
  assert.ok((await call(adminBlog, "set_post_image", { ...fileArgs(id), url: "" })).image);
  // string solta (só o identificador) NÃO é um arquivo utilizável
  assert.match((await call(adminBlog, "set_post_image", { ...fileArgs(id), file: "file_abc123" })).error, /file/);
  assert.match((await call(adminBlog, "set_post_image", { ...fileArgs(id), file: { file_id: "file_abc123" } })).error, /download_url/);
  assert.match((await call(adminBlog, "set_post_image", { ...fileArgs(id), file: { download_url: "http://x.exemplo.com/a.png" } })).error, /https/i);
  assert.match((await call(adminBlog, "set_post_image", { ...fileArgs(id), file: null, url: null })).error, /exatamente um/);
});

// ---------------------------------------------------------------- transferência, processamento e associação, em separado

test("TRANSFERÊNCIA: os bytes chegam íntegros por HTTPS, redirecionamento é seguido e respostas que não são imagem, SVG ou gigantes são recusadas", async (t) => {
  if (!tlsAvailable) return t.skip("openssl indisponível");
  const bytes = await testImage({ format: "webp" });
  serveBytes(bytes, "image/webp");
  const got = await media.download(fileUrl("direto"));
  assert.ok(got.equals(bytes), "bytes idênticos aos servidos");

  served.redirectTo = `https://127.0.0.1:${serverPort}/destino`;
  const viaRedirect = await media.download(`https://127.0.0.1:${serverPort}/redir`);
  assert.ok(viaRedirect.equals(bytes));
  served.redirectTo = null;

  serveBytes(Buffer.from("<html></html>"), "text/html");
  await assert.rejects(() => media.download(fileUrl()), /não devolveu uma imagem/);
  serveBytes(Buffer.from("<svg/>"), "image/svg+xml");
  await assert.rejects(() => media.download(fileUrl()), /não devolveu uma imagem/);
  serveBytes(Buffer.alloc(16), "image/png");
  served.declaredLength = 9 * 1024 * 1024;
  await assert.rejects(() => media.download(fileUrl()), /8 MB/);
  // sem o transporte de teste, o servidor local (porta não padrão, IP interno) é recusado
  Object.assign(media.transport, original);
  try {
    await assert.rejects(() => media.download(fileUrl()), /porta 443|não permitido/);
  } finally {
    media.transport.lookup = require("node:dns").lookup;
    media.transport.allowedPorts = new Set(["", "443", String(serverPort)]);
    media.transport.tlsOptions = { rejectUnauthorized: false };
  }
});

test("PROCESSAMENTO: de qualquer formato aceito saem WebP 480/800/1200 e JPEG OG no tamanho e no peso corretos", async () => {
  for (const format of ["png", "jpeg", "webp"]) {
    const out = await media.processImage(await testImage({ format }));
    const metas = await Promise.all([out.w480, out.w800, out.w1200, out.og].map((b) => sharp(b).metadata()));
    assert.deepEqual(metas.map((m) => m.format), ["webp", "webp", "webp", "jpeg"], format);
    assert.deepEqual(metas.map((m) => [m.width, m.height]), [[480, 252], [800, 420], [1200, 630], [1200, 630]], format);
    assert.ok(out.w480.length <= 30_000 && out.w800.length <= 65_000 && out.w1200.length <= 110_000 && out.og.length <= 140_000, `${format}: ${out.w480.length}/${out.w800.length}/${out.w1200.length}/${out.og.length}`);
  }
});

test("ASSOCIAÇÃO: trocar a capa de um artigo não toca na capa de outro", async () => {
  const [a, b] = [await newPost(`Primeiro artigo ${crypto.randomBytes(3).toString("hex")} com capa própria e independente`, "um"), await newPost(`Segundo artigo ${crypto.randomBytes(3).toString("hex")} com capa própria e independente`, "dois")];
  media.remote.fetch = async () => FIXED;
  await call(adminBlog, "set_post_image", fileArgs(a));
  await call(adminBlog, "set_post_image", fileArgs(b));
  const keyA = (await BlogPost.findById(a)).image.key;
  const keyB = (await BlogPost.findById(b)).image.key;
  assert.notEqual(keyA, keyB);
  await call(adminBlog, "set_post_image", fileArgs(a, { alt: "Nova descrição para a capa do primeiro artigo apenas" }));
  assert.equal((await BlogPost.findById(b)).image.key, keyB);
  assert.equal((await fetch(`${base}/api/blog/media/${keyB}/1200.webp`)).status, 200);
  assert.equal((await fetch(`${base}/api/blog/media/${keyA}/1200.webp`)).status, 404);
  assert.equal(await BlogMedia.countDocuments({ postId: { $in: [a, b] } }), 2);
});
