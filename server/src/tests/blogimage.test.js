// Imagem de capa do blog: download seguro, compressão, regras de conteúdo, dois passos em artigo no ar,
// serviço público com cache imutável e auditoria.
// Sobe o app de verdade em uma porta efêmera. Precisa de um mongod local descartável.

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const mongoose = require("mongoose");

const URI = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27018/mw_test_blogimage";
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

// ---------------------------------------------------------------- anti-SSRF

test("isPrivateAddress bloqueia redes privadas, loopback, link-local, metadados de nuvem e IPv6 embrulhado", () => {
  for (const ip of ["127.0.0.1", "10.0.0.5", "192.168.1.10", "172.16.0.1", "172.31.255.255", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "fd00::1", "fe80::1", "64:ff9b::7f00:1", "não-é-ip"]) {
    assert.equal(media.isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"]) assert.equal(media.isPrivateAddress(ip), false, ip);
});

test("download recusa http, porta fora da 443, usuário/senha e IP interno antes de qualquer conexão", async () => {
  const fetchRemote = realFetch;
  for (const url of ["http://exemplo.com/a.png", "https://exemplo.com:8443/a.png", "https://usuario:senha@exemplo.com/a.png", "https://127.0.0.1/a.png", "https://169.254.169.254/latest/meta-data", "https://[::1]/a.png", "ftp://exemplo.com/a.png", "isso não é url"]) {
    await assert.rejects(() => fetchRemote(url), (error) => error.constructor.name === "ToolError", url);
  }
  // localhost resolve para loopback: o DNS é conferido na conexão.
  await assert.rejects(() => fetchRemote("https://localhost/a.png"), /não permitido|baixar/i);
});

// ---------------------------------------------------------------- imagem de capa

test("set_post_image: comprime, recorta em 1200x630, remove metadados e serve com cache imutável", async () => {
  const id = await newPost("Cardápio semanal simples: como montar sem estresse", "cardápio semanal");
  const source = await testImage({ format: "jpeg", exif: true });
  assert.ok((await sharp(source).metadata()).exif, "a imagem de teste deveria ter EXIF");
  const calls = serve(source);

  const done = await call(adminBlog, "set_post_image", imgArgs(id));
  assert.ok(done.image, JSON.stringify(done));
  assert.deepEqual(calls, ["https://imagens.exemplo.com/capa.png"]);
  assert.match(done.image.url, /^https:\/\/site\.teste\.local\/media\/[a-f\d]{32}\/1200\.webp$/);
  assert.match(done.image.disclaimer_on_page, /inteligência artificial/);
  assert.equal(done.cover.alt, imgArgs(id).alt);
  assert.ok(done.image.compressed_kb.w1200 <= 110 && done.image.compressed_kb.w800 <= 65 && done.image.compressed_kb.w480 <= 30 && done.image.compressed_kb.og_jpeg <= 140, JSON.stringify(done.image.compressed_kb));

  const post = await BlogPost.findById(id);
  assert.equal(post.image.alt, imgArgs(id).alt);
  const key = post.image.key;
  for (const [file, type, w, h] of [["480.webp", "image/webp", 480, 252], ["800.webp", "image/webp", 800, 420], ["1200.webp", "image/webp", 1200, 630], ["og.jpg", "image/jpeg", 1200, 630]]) {
    const res = await fetch(`${base}/api/blog/media/${key}/${file}`);
    assert.equal(res.status, 200, file);
    assert.equal(res.headers.get("content-type"), type);
    assert.match(res.headers.get("cache-control"), /immutable/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    const bytes = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(bytes).metadata();
    assert.deepEqual([meta.width, meta.height], [w, h], file);
    assert.equal(meta.exif, undefined, `${file} não pode carregar EXIF`);
  }
  // Chave/arquivo inválidos e chave desconhecida: 404.
  assert.equal((await fetch(`${base}/api/blog/media/${key}/outro.png`)).status, 404);
  assert.equal((await fetch(`${base}/api/blog/media/${"0".repeat(32)}/1200.webp`)).status, 404);
  assert.equal((await fetch(`${base}/api/blog/media/xyz/1200.webp`)).status, 404);
});

test("imagem ruidosa (difícil de comprimir) ainda sai bem menor que a original", async () => {
  const id = await newPost("Marmita da semana: quanto de arroz e feijão colocar", "marmita");
  const noisy = await testImage({ width: 2000, height: 1050, noise: 255 });
  serve(noisy);
  const done = await call(adminBlog, "set_post_image", imgArgs(id));
  assert.ok(done.image, JSON.stringify(done));
  assert.ok(done.image.compressed_kb.w1200 * 1024 < noisy.length / 4, `${done.image.compressed_kb.w1200} KB vs ${noisy.length} bytes`);
});

test("trocar a imagem apaga a anterior: só existe uma imagem por artigo", async () => {
  const id = await newPost("Café da manhã com proteína: ideias rápidas e baratas", "café da manhã");
  serve(await testImage());
  await call(adminBlog, "set_post_image", imgArgs(id));
  const first = (await BlogPost.findById(id)).image.key;
  serve(await testImage({ format: "webp" }));
  await call(adminBlog, "set_post_image", imgArgs(id, { alt: "Mesa de café da manhã com frutas, ovos e pão integral" }));
  const second = (await BlogPost.findById(id)).image.key;
  assert.notEqual(first, second);
  assert.equal(await BlogMedia.countDocuments({ postId: id }), 1);
  assert.equal((await fetch(`${base}/api/blog/media/${first}/1200.webp`)).status, 404);
  assert.equal((await fetch(`${base}/api/blog/media/${second}/1200.webp`)).status, 200);
});

test("regras de conteúdo: declarações, prompt com pessoa real ou texto, e uma única fonte", async () => {
  const id = await newPost("Hidratação e alimentação: quanta água beber por dia", "hidratação");
  const calls = serve(await testImage());
  assert.match((await call(adminBlog, "set_post_image", imgArgs(id, { declarations: { ...DECL, no_text_or_labels: false } }))).error, /no_text_or_labels/);
  assert.match((await call(adminBlog, "set_post_image", imgArgs(id, { declarations: { ai_generated: true } }))).error, /declarations/);
  assert.match((await call(adminBlog, "set_post_image", imgArgs(id, { prompt: "Foto realista de uma mulher parecida com a atriz famosa sorrindo na cozinha, sem texto." }))).error, /pessoa real/);
  assert.match((await call(adminBlog, "set_post_image", imgArgs(id, { prompt: "Fotografia realista de uma pessoa fictícia segurando um rótulo nutricional com a frase saudável na cozinha." }))).error, /texto/);
  assert.match((await call(adminBlog, "set_post_image", imgArgs(id, { prompt: "Fotografia realista de pessoa fictícia na cozinha, sem texto, com logotipo de uma marca de iogurte ao fundo." }))).error, /texto|marca/i);
  assert.match((await call(adminBlog, "set_post_image", imgArgs(id, { url: undefined, file: undefined }))).error, /exatamente um/);
  assert.match((await call(adminBlog, "set_post_image", imgArgs(id, { file: { download_url: "https://files.exemplo.com/x.png" } }))).error, /exatamente um/);
  assert.match((await call(adminBlog, "set_post_image", imgArgs(id, { prompt: "curto" }))).error, /prompt/);
  assert.equal(calls.length, 0, "nada pode ser baixado antes de passar nas regras");
  // Negação não bloqueia, e o arquivo de `file` funciona.
  const ok = await call(adminBlog, "set_post_image", imgArgs(id, { url: undefined, file: { download_url: "https://files.exemplo.com/gerada.png", file_id: "file_1" } }));
  assert.ok(ok.image, JSON.stringify(ok));
  assert.deepEqual(calls, ["https://files.exemplo.com/gerada.png"]);
});

test("arquivos inválidos: pequeno demais, não imagem, SVG e formato desconhecido são recusados", async () => {
  const id = await newPost("Frutas da estação: o que comer e quanto cada uma rende", "frutas");
  serve(await testImage({ width: 400, height: 200 }));
  assert.match((await call(adminBlog, "set_post_image", imgArgs(id))).error, /pequena demais/);
  serve(Buffer.from("isto não é uma imagem"));
  assert.match((await call(adminBlog, "set_post_image", imgArgs(id))).error, /inválido/);
  serve(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900"/></svg>'));
  assert.match((await call(adminBlog, "set_post_image", imgArgs(id))).error, /Formato não aceito|inválido/);
  assert.equal((await BlogPost.findById(id)).image, undefined);
});

test("artigo no ar: trocar ou remover a imagem exige confirm_token; o site recebe a capa na API pública", async () => {
  const id = await newPost("Planejar a semana de refeições em 30 minutos no domingo", "planejar refeições");
  serve(await testImage());
  await call(adminBlog, "set_post_image", imgArgs(id));
  const p = await call(adminBlog, "publish_post", { id });
  const published = await call(adminBlog, "publish_post", { id, confirm_token: p.confirm_token });
  const slug = published.slug;

  const page = await http_("GET", `/api/blog/posts/${slug}`);
  assert.equal(page.data.post.image.alt, imgArgs(id).alt);
  assert.match(page.data.post.image.key, /^[a-f\d]{32}$/);
  assert.equal(page.data.post.image.width, 1200);
  const list = await http_("GET", "/api/blog/posts");
  assert.ok(list.data.posts.find((x) => x.slug === slug).image.key);

  const before = (await BlogPost.findById(id)).image.key;
  const gate = await call(adminBlog, "set_post_image", imgArgs(id, { alt: "Outra descrição da mesma imagem de capa do artigo" }));
  assert.equal(gate.status, "needs_confirmation");
  assert.equal((await BlogPost.findById(id)).image.key, before);
  const applied = await call(adminBlog, "set_post_image", imgArgs(id, { alt: "Outra descrição da mesma imagem de capa do artigo", confirm_token: gate.confirm_token }));
  assert.match(applied.message, /já público/);
  assert.notEqual((await BlogPost.findById(id)).image.key, before);

  const rm = await call(adminBlog, "remove_post_image", { id });
  assert.equal(rm.status, "needs_confirmation");
  const removed = await call(adminBlog, "remove_post_image", { id, confirm_token: rm.confirm_token });
  assert.equal(removed.cover, null);
  assert.equal(await BlogMedia.countDocuments({ postId: id }), 0);
  assert.match((await call(adminBlog, "remove_post_image", { id })).error, /não tem imagem/);
});

test("auditoria: imagem no corpo é erro, falta de capa é aviso; só admin usa a ferramenta", async () => {
  const withBodyImage = await call(adminBlog, "create_post", goodPost({ title: "Imagens no texto não são permitidas neste blog de nutrição", keywords: ["imagens"], body_markdown: `${goodBody()}\n![Prato de arroz e feijão](https://exemplo.com/x.png)\n` }));
  assert.ok(withBodyImage.seo.errors.some((e) => e.code === "body_images"), JSON.stringify(withBodyImage.seo));
  assert.equal(withBodyImage.seo.can_publish, false);

  const id = await newPost("Sem capa ainda: aviso de imagem ausente no SEO audit", "sem capa");
  const noCover = await call(adminBlog, "seo_audit", { id });
  assert.ok(noCover.warnings.some((w) => w.code === "no_cover"));
  assert.equal(noCover.can_publish, true);
  serve(await testImage());
  await call(adminBlog, "set_post_image", imgArgs(id));
  const withCover = await call(adminBlog, "seo_audit", { id });
  assert.ok(!withCover.warnings.some((w) => w.code === "no_cover"));
  assert.equal(withCover.stats.has_cover, true);

  const normalToken = await grant(normal.id, BLOG());
  const res = await rpc("/mcp/blog", normalToken, "tools/call", { name: "set_post_image", arguments: imgArgs(id) });
  assert.equal(res.status, 403);
});

test("a ferramenta declara o parâmetro de arquivo do ChatGPT e o guia traz as regras de imagem", async () => {
  const listed = await rpc("/mcp/blog", adminBlog, "tools/list");
  const tool = listed.data.result.tools.find((t) => t.name === "set_post_image");
  assert.deepEqual(tool._meta["openai/fileParams"], ["file"]);
  assert.ok(blogTools.some((t) => t.name === "remove_post_image"));
  const guide = await call(adminBlog, "get_editorial_guide", { section: "images" });
  assert.match(guide.text, /UMA imagem por artigo/);
  assert.match(guide.text, /FICTÍCIAS/);
  assert.match(guide.text, /NENHUM texto/);
  assert.match(guide.text, /GERADA POR IA/);
});
