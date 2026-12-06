// MCP de publicação do blog: separação do MCP do diário, acesso só de administradores, fluxo
// rascunho -> preview -> publicação em dois passos, auditoria de SEO e API pública.
// Sobe o app de verdade em uma porta efêmera. Precisa de um mongod local descartável.

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const mongoose = require("mongoose");

const URI = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27018/mw_test_blog";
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
const { tools } = require("../mcp/server");
const { blogTools } = require("../mcp/blog");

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

// ---------------------------------------------------------------- separação e acesso

test("o MCP do blog é apartado: ferramentas próprias e nenhuma ferramenta de blog no MCP do diário", () => {
  const diary = new Set(tools.map((t) => t.name));
  const blog = new Set(blogTools.map((t) => t.name));
  for (const name of blog) assert.ok(!diary.has(name), `${name} vazou para o MCP do diário`);
  for (const name of ["create_post", "publish_post", "seo_audit", "get_editorial_guide"]) assert.ok(blog.has(name));
  assert.ok(!blog.has("create_draft") && !blog.has("search_food"));
});

test("sem token: 401 apontando para os metadados do recurso do blog", async () => {
  const res = await http_("POST", "/mcp/blog", { body: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  assert.equal(res.status, 401);
  assert.match(res.headers.get("www-authenticate"), /oauth-protected-resource\/mcp\/blog/);
  const meta = await http_("GET", "/.well-known/oauth-protected-resource/mcp/blog");
  assert.equal(meta.data.resource, BLOG());
});

test("token do diário não abre o blog, e token do blog não abre o diário", async () => {
  const diaryToken = await grant(admin.id, DIARY());
  const legacy = await grant(admin.id, undefined); // tokens anteriores ao blog = diário
  assert.equal((await rpc("/mcp/blog", diaryToken, "tools/list")).status, 401);
  assert.equal((await rpc("/mcp/blog", legacy, "tools/list")).status, 401);
  assert.equal((await rpc("/mcp", adminBlog, "tools/list")).status, 401);
  assert.equal((await rpc("/mcp", diaryToken, "tools/list")).status, 200);
  assert.equal((await rpc("/mcp", legacy, "tools/list")).status, 200);
  assert.equal((await rpc("/mcp/blog", adminBlog, "tools/list")).status, 200);
});

test("usuário que não é admin recebe 403 mesmo com token do recurso do blog", async () => {
  const token = await grant(normal.id, BLOG());
  const res = await rpc("/mcp/blog", token, "tools/list");
  assert.equal(res.status, 403);
  assert.equal(res.data.error, "forbidden");
});

test("tirar o e-mail de ADMIN_EMAILS revoga o acesso na hora", async () => {
  const token = await grant(admin.id, BLOG());
  assert.equal((await rpc("/mcp/blog", token, "tools/list")).status, 200);
  const saved = [...env.adminEmails];
  env.adminEmails.length = 0;
  try {
    assert.equal((await rpc("/mcp/blog", token, "tools/list")).status, 403);
  } finally {
    env.adminEmails.push(...saved);
  }
  assert.equal((await rpc("/mcp/blog", token, "tools/list")).status, 200);
});

// ---------------------------------------------------------------- OAuth e consentimento

async function startBlogAuthorization(resource) {
  const reg = await http_("POST", "/oauth/register", { body: { client_name: "ChatGPT", redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"] } });
  const challenge = crypto.createHash("sha256").update("v".repeat(43)).digest("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: reg.data.client_id,
    redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect",
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(resource ? { resource } : {}),
  });
  const auth = await fetch(`${base}/oauth/authorize?${query}`, { redirect: "manual" });
  return auth;
}

test("OAuth: resource do blog é aceito, resource desconhecido é recusado e o padrão é o diário", async () => {
  const blogAuth = await startBlogAuthorization(BLOG());
  const rid = new URL(blogAuth.headers.get("location")).searchParams.get("request");
  assert.equal((await OAuthRequest.findOne({ rid })).resource, BLOG());

  const diaryAuth = await startBlogAuthorization(undefined);
  const rid2 = new URL(diaryAuth.headers.get("location")).searchParams.get("request");
  assert.equal((await OAuthRequest.findOne({ rid: rid2 })).resource, DIARY());

  const bad = await startBlogAuthorization("https://evil.example/mcp");
  assert.match(bad.headers.get("location"), /error=invalid_target/);
});

test("consentimento do blog: usuário comum não decide (403) e o administrador recebe o código", async () => {
  const blogAuth = await startBlogAuthorization(BLOG());
  const rid = new URL(blogAuth.headers.get("location")).searchParams.get("request");
  const cookie = (blogAuth.headers.get("set-cookie") || "").split(";")[0];

  const view = await http_("GET", `/api/oauth/requests/${rid}`, { token: normal.token, headers: { Cookie: cookie } });
  assert.equal(view.data.kind, "blog");
  assert.equal(view.data.allowed, false);
  const denied = await http_("POST", `/api/oauth/requests/${rid}/decision`, { token: normal.token, headers: { Cookie: cookie }, body: { approve: true } });
  assert.equal(denied.status, 403);
  assert.match(denied.data.error.message, /administradores/);

  const adminView = await http_("GET", `/api/oauth/requests/${rid}`, { token: admin.token, headers: { Cookie: cookie } });
  assert.equal(adminView.data.allowed, true);
  const ok = await http_("POST", `/api/oauth/requests/${rid}/decision`, { token: admin.token, headers: { Cookie: cookie }, body: { approve: true } });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.match(ok.data.redirectTo, /code=/);
});

// ---------------------------------------------------------------- ferramentas

test("rascunho: create_post devolve auditoria e preview; o público não vê nada até publicar", async () => {
  const created = await call(adminBlog, "create_post", goodPost());
  assert.ok(created.id, JSON.stringify(created));
  assert.equal(created.state, "draft");
  assert.equal(created.slug, "deficit-calorico-quanto-cortar-sem-perder-massa");
  assert.equal(created.seo.can_publish, true, JSON.stringify(created.seo));
  assert.match(created.preview_url, /^https:\/\/site\.teste\.local\/blog\/deficit-calorico-quanto-cortar-sem-perder-massa\?preview=/);

  assert.equal((await http_("GET", `/api/blog/posts/${created.slug}`)).status, 404);
  assert.equal((await http_("GET", "/api/blog/posts")).data.total, 0);

  // Preview: só com o token assinado; token de outro slug não vale.
  const token = new URL(created.preview_url).searchParams.get("preview");
  const preview = await http_("GET", `/api/blog/preview/${created.slug}?token=${encodeURIComponent(token)}`);
  assert.equal(preview.status, 200);
  assert.equal(preview.data.post.preview, true);
  assert.match(preview.headers.get("cache-control"), /no-store/);
  assert.equal((await http_("GET", `/api/blog/preview/${created.slug}?token=x.y`)).status, 404);
  assert.equal((await http_("GET", `/api/blog/preview/outro-slug?token=${encodeURIComponent(token)}`)).status, 404);
});

test("publicar exige dois passos com confirm_token amarrado aos dados; depois o artigo aparece na API e no sitemap", async () => {
  const { id, slug } = await call(adminBlog, "create_post", goodPost({ title: "Meta semanal ou diária: qual funciona melhor", keywords: ["meta semanal"] }));

  const preview = await call(adminBlog, "publish_post", { id });
  assert.equal(preview.status, "needs_confirmation");
  assert.ok(preview.confirm_token);
  assert.equal((await http_("GET", `/api/blog/posts/${slug}`)).status, 404); // ainda não publicou

  // Sem token, token alheio ou dados diferentes: recusa.
  assert.match((await call(adminBlog, "publish_post", { id, confirm_token: "1.abc" })).error, /prévia/);
  const future = new Date(Date.now() + 3600e3).toISOString();
  assert.match((await call(adminBlog, "publish_post", { id, publish_at: future, confirm_token: preview.confirm_token })).error, /prévia|dados mudaram/);

  const done = await call(adminBlog, "publish_post", { id, confirm_token: preview.confirm_token });
  assert.equal(done.state, "published", JSON.stringify(done));
  assert.equal(done.url, `https://site.teste.local/blog/${slug}`);

  const page = await http_("GET", `/api/blog/posts/${slug}`);
  assert.equal(page.status, 200);
  assert.equal(page.data.post.slug, slug);
  assert.equal(page.data.post.revisions, undefined); // o histórico não vaza
  assert.ok((await http_("GET", "/api/blog/posts")).data.posts.some((p) => p.slug === slug));
  assert.ok((await http_("GET", "/api/blog/sitemap")).data.posts.some((p) => p.slug === slug));
  assert.match(page.headers.get("cache-control"), /s-maxage/);

  // O mesmo token não republica; artigo no ar não aceita publish de novo.
  assert.match((await call(adminBlog, "publish_post", { id })).error, /já está publicado/);
});

test("editar artigo no ar também exige confirmação; rascunho grava direto e guarda a versão anterior", async () => {
  const { id, slug } = await call(adminBlog, "create_post", goodPost({ title: "Quanto de proteína comer por dia para ganhar massa", keywords: ["proteína"] }));
  const draftEdit = await call(adminBlog, "update_post", { id, description: "Quanto de proteína comer por dia para ganhar massa, com exemplos de alimentos brasileiros e a meta semanal do MacroWeek.", change_note: "ajuste" });
  assert.equal(draftEdit.state, "draft");
  assert.equal((await BlogPost.findById(id)).revisions.length, 1);

  const p = await call(adminBlog, "publish_post", { id });
  await call(adminBlog, "publish_post", { id, confirm_token: p.confirm_token });

  const gate = await call(adminBlog, "patch_post", { id, edits: [{ find: "Veja a [calculadora", replace: "Confira a [calculadora" }] });
  assert.equal(gate.status, "needs_confirmation");
  assert.ok(!(await BlogPost.findById(id)).bodyMarkdown.includes("Confira a [calculadora"));
  const applied = await call(adminBlog, "patch_post", { id, edits: [{ find: "Veja a [calculadora", replace: "Confira a [calculadora" }], confirm_token: gate.confirm_token });
  assert.match(applied.message, /já público/);
  assert.ok((await BlogPost.findById(id)).bodyMarkdown.includes("Confira a [calculadora"));

  // O slug de artigo publicado não muda.
  assert.match((await call(adminBlog, "update_post", { id, slug: "novo-slug" })).error, /slug/);

  // Despublicar também em dois passos; a URL volta a dar 404.
  const u = await call(adminBlog, "unpublish_post", { id });
  assert.equal(u.status, "needs_confirmation");
  assert.equal((await http_("GET", `/api/blog/posts/${slug}`)).status, 200);
  const gone = await call(adminBlog, "unpublish_post", { id, confirm_token: u.confirm_token });
  assert.equal(gone.state, "draft");
  assert.equal((await http_("GET", `/api/blog/posts/${slug}`)).status, 404);
});

test("patch_post exige trecho único; revert_post volta a uma revisão", async () => {
  const { id } = await call(adminBlog, "create_post", goodPost({ title: "Contar calorias vale a pena? Como começar do jeito certo", keywords: ["contar calorias"] }));
  assert.match((await call(adminBlog, "patch_post", { id, edits: [{ find: "Veja a [calculadora", replace: "x" }, { find: "inexistente-xyz", replace: "y" }] })).error, /Edição 2: .*0 vez/);
  assert.match((await call(adminBlog, "patch_post", { id, edits: [{ find: "## ", replace: "### " }] })).error, /exatamente 1/);
  const before = (await BlogPost.findById(id)).title;
  await call(adminBlog, "update_post", { id, title: "Contar calorias vale a pena? Guia curto para iniciantes" });
  const reverted = await call(adminBlog, "revert_post", { id, revision_index: 0 });
  assert.equal(reverted.title, before);
  assert.match((await call(adminBlog, "revert_post", { id, revision_index: 99 })).error, /revisão/);
});

test("agendar: publish_at futuro entra como 'scheduled' e só aparece no site na data", async () => {
  const { id, slug } = await call(adminBlog, "create_post", goodPost({ title: "Churrasco na dieta: como compensar durante a semana", keywords: ["churrasco"] }));
  const when = new Date(Date.now() + 7 * 86400e3).toISOString();
  const p = await call(adminBlog, "publish_post", { id, publish_at: when });
  const done = await call(adminBlog, "publish_post", { id, publish_at: when, confirm_token: p.confirm_token });
  assert.equal(done.state, "scheduled");
  assert.equal((await http_("GET", `/api/blog/posts/${slug}`)).status, 404);
  assert.ok(!(await http_("GET", "/api/blog/sitemap")).data.posts.some((x) => x.slug === slug));
  const past = new Date(Date.now() - 3 * 86400e3).toISOString();
  assert.match((await call(adminBlog, "publish_post", { id: (await call(adminBlog, "create_post", goodPost({ title: "Cerveja engorda? Quantas calorias tem e como encaixar", keywords: ["cerveja"] }))).id, publish_at: past })).error, /passado/);
});

// ---------------------------------------------------------------- auditoria

test("auditoria bloqueia HTML, promessa de resultado e H1 no corpo; a publicação é recusada", async () => {
  const bad = goodPost({
    title: "Emagreça com este método milagroso agora mesmo hoje",
    body_markdown: `# Título dentro do corpo\n\n<script>alert(1)</script>\n\n${goodBody()}\nEmagreça 5 kg em 7 dias, resultado garantido!`,
  });
  const created = await call(adminBlog, "create_post", bad);
  const codes = created.seo.errors.map((e) => e.code);
  assert.ok(codes.includes("h1_in_body") && codes.includes("raw_html") && codes.includes("health_claim"), codes.join());
  const attempt = await call(adminBlog, "publish_post", { id: created.id });
  assert.equal(attempt.status, "blocked");
  assert.ok(attempt.errors.length >= 3);
});

test("auditoria: palavra-chave, links, FAQ e aviso de saúde são conferidos; título duplicado é erro", () => {
  const ok = auditPost(goodPost() && { title: goodPost().title, description: goodPost().description, bodyMarkdown: goodBody(), keywords: ["déficit calórico"], faq: goodPost().faq });
  assert.equal(ok.can_publish, true);
  assert.ok(ok.stats.internal_links >= 3);
  const weak = auditPost({ title: "Curto", description: "curta", bodyMarkdown: "texto sem estrutura nenhuma.", keywords: [], faq: [] });
  assert.equal(weak.can_publish, false);
  assert.ok(weak.warnings.some((w) => w.code === "no_disclaimer"));
  const dup = auditPost({ title: ok && goodPost().title, description: goodPost().description, bodyMarkdown: goodBody(), keywords: ["déficit calórico"] }, { duplicateTitles: [goodPost().title] });
  assert.ok(dup.errors.some((e) => e.code === "duplicate_title"));
  const noAlt = auditPost({ title: goodPost().title, description: goodPost().description, bodyMarkdown: `${goodBody()}\n![](/media/x.webp)`, keywords: ["déficit calórico"] });
  assert.ok(noAlt.errors.some((e) => e.code === "body_images"));
});

test("validação: categoria, id e campos inválidos viram erro claro, não exceção", async () => {
  assert.match((await call(adminBlog, "create_post", goodPost({ category: "inventada" }))).error, /category/);
  assert.match((await call(adminBlog, "get_post", { id: "xyz" })).error, /id inválido/);
  assert.match((await call(adminBlog, "update_post", { id: "0".repeat(24) })).error, /não encontrado/);
  const dupSlug = await call(adminBlog, "create_post", goodPost({ title: "Quantas calorias devo comer por dia? Guia completo", keywords: ["calorias por dia"], slug: "meu-slug" }));
  const second = await call(adminBlog, "create_post", goodPost({ title: "Quantas calorias devo comer por dia? Resposta rápida", keywords: ["calorias por dia"], slug: "meu-slug" }));
  assert.equal(dupSlug.slug, "meu-slug");
  assert.equal(second.slug, "meu-slug-2");
});

// ---------------------------------------------------------------- apoio ao redator

test("lookup_taco e calc_tdee devolvem números reais; o guia editorial descreve o produto", async () => {
  const taco = await call(adminBlog, "lookup_taco", { query: "arroz integral cozido" });
  assert.ok(taco.results.length >= 1);
  assert.equal(taco.results[0].name, "Arroz integral cozido");
  assert.equal(taco.results[0].per_100g.kcal, 124);
  assert.equal(taco.results[0].url, "/tabela-taco/arroz-integral-cozido");

  const plan = await call(adminBlog, "calc_tdee", { gender: "male", age: 30, weight_kg: 75, height_cm: 175, activity: "moderate", goal: "maintain" });
  assert.equal(plan.bmr_kcal, 1699);
  assert.equal(plan.tdee_kcal, 2630);
  assert.equal(plan.weekly_target_kcal, 2630 * 7);
  assert.match((await call(adminBlog, "calc_tdee", { gender: "male", age: 16, weight_kg: 60, height_cm: 170, activity: "light", goal: "lose" })).error, /age/);

  const guide = await call(adminBlog, "get_editorial_guide", { section: "product" });
  assert.match(guide.text, /saldo semanal/i);
  assert.match(guide.text, /NÃO é/);
  const all = await call(adminBlog, "get_editorial_guide");
  assert.ok(all.sections.length >= 8);
});

test("API pública do blog valida o slug e não expõe rascunhos na listagem", async () => {
  assert.equal((await http_("GET", "/api/blog/posts/..%2Fetc")).status, 404);
  assert.equal((await http_("GET", "/api/blog/posts/Slug_Invalido")).status, 404);
  const list = await http_("GET", "/api/blog/posts?limit=500");
  assert.ok(list.data.limit <= 100);
  for (const p of list.data.posts) assert.equal(p.bodyMarkdown, undefined);
});

test("initialize traz as instruções do blog, não as do diário", async () => {
  const res = await rpc("/mcp/blog", adminBlog, "initialize", { protocolVersion: "2025-06-18" });
  assert.equal(res.data.result.serverInfo.name, "macroweek-blog");
  assert.match(res.data.result.instructions, /editor do blog/);
  assert.ok(!/create_draft/.test(res.data.result.instructions));
});
