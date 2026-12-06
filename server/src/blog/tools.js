// Ferramentas do MCP de publicação do blog (somente administradores; ver mcp/blog.js).
// O modelo do administrador (ChatGPT, Claude) escreve; aqui validamos, auditamos o SEO, guardamos
// rascunhos com histórico e publicamos. Tudo que muda algo PÚBLICO (publicar, despublicar, editar
// artigo já no ar, reverter) tem dois passos com confirm_token, como as ações sensíveis do diário.

const fs = require("fs");
const path = require("path");
const { z } = require("zod");
const mongoose = require("mongoose");
const BlogPost = require("../models/BlogPost");
const env = require("../config/env");
const { ToolError } = require("../assistant/drafts");
const { issueConfirmToken, requireConfirmToken } = require("../assistant/confirmToken");
const { calculatePlan, ACTIVITY_LEVELS, paceOptions } = require("../utils/targetPlan");
const { auditPost, slugify } = require("./audit");
const { signPreview } = require("./preview");
const BlogMedia = require("../models/BlogMedia");
const crypto = require("crypto");
const media = require("./media");
const { SECTIONS } = require("./guide");

const MAX_REVISIONS = 15;
const CATEGORIES = ["nutricao", "calorias-e-macros", "metas-e-metabolismo", "planejamento-semanal", "alimentos-brasileiros", "rotina-e-habito", "tecnologia"];

// Dados da Tabela TACO usados na landing (gerados por landing_page/scripts/build-taco-data.mjs).
let taco;
function tacoData() {
  if (!taco) taco = JSON.parse(fs.readFileSync(path.join(__dirname, "../../../landing_page/datasets/taco.json"), "utf8"));
  return taco;
}
const normalize = (text) => String(text).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// --- Esquemas ---------------------------------------------------------------------------------

const idSchema = z.string().regex(/^[a-f\d]{24}$/i, "id inválido (use o id devolvido por list_posts/create_post)");
const faqSchema = z
  .array(z.object({ q: z.string().min(5).max(200), a: z.string().min(20).max(1500) }))
  .max(8);
const fieldSchemas = {
  title: z.string().min(5).max(120),
  description: z.string().min(20).max(200),
  body_markdown: z.string().min(1).max(60000),
  keywords: z.array(z.string().min(2).max(60)).max(8),
  category: z.enum(CATEGORIES),
  faq: faqSchema,
};
const slugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug: só minúsculas, números e hífens").max(90);
const noteSchema = z.string().max(200).optional();
const confirmSchema = z.string().max(200).optional();

function parse(schema, args) {
  const result = schema.safeParse(args);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ToolError(`Argumento inválido (${issue.path.join(".") || "raiz"}): ${issue.message}`);
  }
  return result.data;
}

// --- Auxiliares -------------------------------------------------------------------------------

const siteUrl = (suffix = "") => `${env.publicSiteUrl}${suffix}`;
const stateOf = (post) =>
  post.status !== "published" ? "draft" : post.publishedAt && post.publishedAt > new Date() ? "scheduled" : "published";
const isLive = (post) => post.status === "published"; // publicado ou agendado: mexer é mudança pública

async function findPost({ id, slug }) {
  let post = null;
  if (id) {
    if (!mongoose.isValidObjectId(id)) throw new ToolError("id inválido.");
    post = await BlogPost.findById(id);
  } else if (slug) {
    post = await BlogPost.findOne({ slug });
  } else {
    throw new ToolError("Informe id ou slug.");
  }
  if (!post) throw new ToolError("Artigo não encontrado. Use list_posts.");
  return post;
}

async function auditOf(post) {
  const others = await BlogPost.find({ _id: { $ne: post._id } }).select("title").lean();
  return auditPost(post, { duplicateTitles: others.map((o) => o.title) });
}

function summary(post, extra = {}) {
  const state = stateOf(post);
  return {
    id: String(post._id),
    slug: post.slug,
    title: post.title,
    state,
    published_at: post.publishedAt || null,
    category: post.category,
    words: post.wordCount,
    updated_at: post.contentUpdatedAt,
    url: state === "draft" ? null : siteUrl(`/blog/${post.slug}`),
    cover: post.image ? { alt: post.image.alt, url: siteUrl(`/media/${post.image.key}/1200.webp`) } : null,
    ...extra,
  };
}

function snapshot(post, note) {
  post.revisions.push({ at: new Date(), title: post.title, description: post.description, bodyMarkdown: post.bodyMarkdown, note });
  if (post.revisions.length > MAX_REVISIONS) post.revisions.splice(0, post.revisions.length - MAX_REVISIONS);
}

function recount(post, audit) {
  post.wordCount = audit.stats.words;
  post.readingMinutes = audit.stats.reading_minutes;
}

async function uniqueSlug(base, ignoreId) {
  let slug = base || "artigo";
  for (let i = 2; await BlogPost.exists({ slug, ...(ignoreId ? { _id: { $ne: ignoreId } } : {}) }); i += 1) slug = `${base}-${i}`.slice(0, 90);
  return slug;
}

const previewUrl = (post) => siteUrl(`/blog/${post.slug}?preview=${encodeURIComponent(signPreview(post.slug))}`);

// Resposta padrão depois de gravar: o administrador precisa ver a nota do SEO e o link de revisão.
async function saved(post, message) {
  const audit = await auditOf(post);
  return {
    ...summary(post),
    message,
    preview_url: previewUrl(post),
    seo: { score: audit.score, can_publish: audit.can_publish, errors: audit.errors, warnings: audit.warnings, stats: audit.stats },
  };
}

// Edição de artigo no ar: prévia + confirm_token. Rascunho: grava direto.
// `args` é o que fica amarrado ao token (menos o próprio confirm_token). Para dados que mudam a cada
// chamada sem mudar o conteúdo (URL assinada de arquivo), o chamador passa uma identidade estável em vez do dado bruto.
function gateLiveEdit(ctx, post, action, args, extra = {}) {
  if (!isLive(post)) return null;
  const meta = { cid: ctx.cid, tool: action };
  const key = `blog:${action}:${post._id}`;
  if (!args.confirm_token) {
    return {
      status: "needs_confirmation",
      message: `Este artigo já está ${stateOf(post) === "scheduled" ? "agendado" : "publicado"}: a mudança fica pública na hora. Mostre ao administrador o que vai mudar e, só depois do "sim" explícito, chame ${action} de novo com os MESMOS dados e este confirm_token.`,
      ...extra,
      confirm_token: issueConfirmToken(ctx.userId, key, args, meta),
    };
  }
  requireConfirmToken(ctx.userId, key, args, args.confirm_token, meta);
  return null;
}

// --- Ferramentas ------------------------------------------------------------------------------

const handlers = {};
const definitions = [];

function tool(name, description, parameters, handler, meta) {
  definitions.push({ name, description, parameters, ...(meta ? { meta } : {}) });
  handlers[name] = handler;
}

const idProp = { type: "string", description: "id do artigo (24 hex) devolvido por list_posts/create_post." };
const confirmProp = { type: "string", description: "confirm_token devolvido pela prévia; só envie depois do 'sim' explícito do administrador." };
const faqProp = {
  type: "array",
  maxItems: 8,
  description: "Perguntas frequentes (3 a 6). Viram dados estruturados FAQPage.",
  items: { type: "object", properties: { q: { type: "string" }, a: { type: "string" } }, required: ["q", "a"] },
};
const articleProps = {
  title: { type: "string", description: "Título (H1 da página), 40 a 60 caracteres, com a palavra-chave principal." },
  description: { type: "string", description: "Meta description, 120 a 155 caracteres." },
  body_markdown: { type: "string", description: "Corpo em Markdown puro. Sem HTML e sem '# ' (o título já é o H1). Use '## ' para seções." },
  keywords: { type: "array", maxItems: 8, items: { type: "string" }, description: "A primeira é a palavra-chave principal." },
  category: { type: "string", enum: CATEGORIES },
  faq: faqProp,
};

tool(
  "get_editorial_guide",
  "Guia editorial do blog do MacroWeek: produto (única fonte de verdade sobre o que o app faz), marca, tom, estrutura do artigo, SEO, links, regras de saúde, fluxo de trabalho e pautas. Leia antes de escrever. Sem argumentos devolve tudo.",
  { type: "object", properties: { section: { type: "string", enum: [...Object.keys(SECTIONS), "all"], description: "Seção do guia (padrão: all)." } } },
  async (ctx, args) => {
    const { section } = parse(z.object({ section: z.enum([...Object.keys(SECTIONS), "all"]).optional() }), args);
    if (section && section !== "all") return { section, ...SECTIONS[section] };
    return { sections: Object.entries(SECTIONS).map(([key, value]) => ({ section: key, ...value })), categories: CATEGORIES };
  },
);

tool(
  "list_posts",
  "Lista os artigos (rascunhos, agendados e publicados), do mais recente ao mais antigo. Use antes de criar, para não duplicar tema e para achar artigos a linkar.",
  {
    type: "object",
    properties: {
      state: { type: "string", enum: ["draft", "scheduled", "published", "all"], description: "Filtro (padrão: all)." },
      search: { type: "string", description: "Trecho do título ou da palavra-chave." },
      limit: { type: "integer", minimum: 1, maximum: 100 },
    },
  },
  async (ctx, args) => {
    const { state, search, limit } = parse(
      z.object({ state: z.enum(["draft", "scheduled", "published", "all"]).optional(), search: z.string().max(80).optional(), limit: z.number().int().min(1).max(100).optional() }),
      args,
    );
    const filter = {};
    const now = new Date();
    if (state === "draft") filter.status = "draft";
    if (state === "published") Object.assign(filter, { status: "published", publishedAt: { $lte: now } });
    if (state === "scheduled") Object.assign(filter, { status: "published", publishedAt: { $gt: now } });
    if (search) {
      const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ title: rx }, { keywords: rx }, { slug: rx }];
    }
    const posts = await BlogPost.find(filter).sort({ updatedAt: -1 }).limit(limit || 30);
    return { total: posts.length, posts: posts.map((post) => ({ ...summary(post), keywords: post.keywords })) };
  },
);

tool(
  "get_post",
  "Devolve um artigo completo (corpo em Markdown, FAQ, palavras-chave), a auditoria de SEO e o histórico de revisões.",
  { type: "object", properties: { id: idProp, slug: { type: "string" } } },
  async (ctx, args) => {
    const { id, slug } = parse(z.object({ id: idSchema.optional(), slug: slugSchema.optional() }), args);
    const post = await findPost({ id, slug });
    const audit = await auditOf(post);
    return {
      ...summary(post),
      description: post.description,
      keywords: post.keywords,
      faq: post.faq,
      body_markdown: post.bodyMarkdown,
      revisions: post.revisions.map((r, index) => ({ index, at: r.at, note: r.note || null, title: r.title })),
      seo: audit,
    };
  },
);

tool(
  "create_post",
  "Cria um RASCUNHO de artigo (nunca publica). Gera o slug a partir do título, calcula palavras e tempo de leitura e devolve a auditoria de SEO e um link de pré-visualização (noindex, 24 h). Mostre o resumo e o preview ao administrador e peça a revisão.",
  {
    type: "object",
    properties: { ...articleProps, slug: { type: "string", description: "Opcional: slug curto sem acentos; senão vem do título." } },
    required: ["title", "description", "body_markdown", "keywords", "category"],
  },
  async (ctx, args) => {
    const data = parse(
      z.object({ ...fieldSchemas, faq: fieldSchemas.faq.optional(), slug: slugSchema.optional() }),
      args,
    );
    const slug = await uniqueSlug(data.slug || slugify(data.title));
    const post = new BlogPost({
      slug,
      title: data.title,
      description: data.description,
      bodyMarkdown: data.body_markdown,
      keywords: data.keywords,
      category: data.category,
      faq: data.faq || [],
      createdBy: ctx.userId,
    });
    recount(post, await auditOf(post));
    await post.save();
    return saved(post, "Rascunho criado. Nada foi publicado.");
  },
);

tool(
  "update_post",
  "Atualiza campos de um artigo (envie só o que muda) e guarda a versão anterior no histórico. Rascunho: grava direto. Artigo já publicado ou agendado: a mudança fica pública na hora, então tem dois passos (a primeira chamada devolve a prévia e um confirm_token). O slug só muda em rascunhos.",
  {
    type: "object",
    properties: { id: idProp, ...Object.fromEntries(Object.entries(articleProps).map(([k, v]) => [k, v])), slug: { type: "string" }, change_note: { type: "string", description: "O que mudou, em poucas palavras." }, confirm_token: confirmProp },
    required: ["id"],
  },
  async (ctx, args) => {
    const data = parse(
      z.object({
        id: idSchema,
        title: fieldSchemas.title.optional(),
        description: fieldSchemas.description.optional(),
        body_markdown: fieldSchemas.body_markdown.optional(),
        keywords: fieldSchemas.keywords.optional(),
        category: fieldSchemas.category.optional(),
        faq: fieldSchemas.faq.optional(),
        slug: slugSchema.optional(),
        change_note: noteSchema,
        confirm_token: confirmSchema,
      }),
      args,
    );
    const post = await findPost({ id: data.id });
    if (data.slug && data.slug !== post.slug && isLive(post)) throw new ToolError("O slug de um artigo publicado não muda (quebraria o link e o SEO). Crie outro artigo ou despublique antes.");
    const gate = gateLiveEdit(ctx, post, "update_post", data);
    if (gate) return gate;

    snapshot(post, data.change_note || "update_post");
    if (data.title !== undefined) post.title = data.title;
    if (data.description !== undefined) post.description = data.description;
    if (data.body_markdown !== undefined) post.bodyMarkdown = data.body_markdown;
    if (data.keywords !== undefined) post.keywords = data.keywords;
    if (data.category !== undefined) post.category = data.category;
    if (data.faq !== undefined) post.faq = data.faq;
    if (data.slug && data.slug !== post.slug) post.slug = await uniqueSlug(data.slug, post._id);
    post.contentUpdatedAt = new Date();
    recount(post, await auditOf(post));
    await post.save();
    return saved(post, isLive(post) ? "Artigo atualizado (já público)." : "Rascunho atualizado.");
  },
);

tool(
  "patch_post",
  "Troca trechos exatos do corpo (find/replace), sem reenviar o texto inteiro: ideal para correções pequenas. Cada 'find' precisa aparecer exatamente uma vez. Mesmas regras de update_post (artigo publicado exige confirm_token).",
  {
    type: "object",
    properties: {
      id: idProp,
      edits: { type: "array", minItems: 1, maxItems: 20, items: { type: "object", properties: { find: { type: "string" }, replace: { type: "string" } }, required: ["find", "replace"] } },
      change_note: { type: "string" },
      confirm_token: confirmProp,
    },
    required: ["id", "edits"],
  },
  async (ctx, args) => {
    const data = parse(
      z.object({
        id: idSchema,
        edits: z.array(z.object({ find: z.string().min(1).max(2000), replace: z.string().max(4000) })).min(1).max(20),
        change_note: noteSchema,
        confirm_token: confirmSchema,
      }),
      args,
    );
    const post = await findPost({ id: data.id });
    let body = post.bodyMarkdown;
    for (const [i, edit] of data.edits.entries()) {
      const count = body.split(edit.find).length - 1;
      if (count !== 1) throw new ToolError(`Edição ${i + 1}: o trecho aparece ${count} vez(es) no corpo; precisa aparecer exatamente 1. Use um trecho maior e único.`);
      body = body.replace(edit.find, () => edit.replace);
    }
    const gate = gateLiveEdit(ctx, post, "patch_post", data);
    if (gate) return gate;
    snapshot(post, data.change_note || "patch_post");
    post.bodyMarkdown = body;
    post.contentUpdatedAt = new Date();
    recount(post, await auditOf(post));
    await post.save();
    return saved(post, isLive(post) ? "Artigo corrigido (já público)." : "Rascunho corrigido.");
  },
);

const declarationsSchema = z.object({
  ai_generated: z.literal(true, { errorMap: () => ({ message: "declare ai_generated=true: toda imagem do blog é gerada por IA" }) }),
  fictional_people_only: z.literal(true, { errorMap: () => ({ message: "declare fictional_people_only=true: sem pessoas reais, atores ou celebridades" }) }),
  no_text_or_labels: z.literal(true, { errorMap: () => ({ message: "declare no_text_or_labels=true: sem texto, mensagens, rótulos ou logos na imagem" }) }),
});
// Referência de arquivo do ChatGPT (openai/fileParams): objeto { download_url, file_id, ... } com campos extras
// (mime_type, name...). Clientes às vezes mandam null ou "" no parâmetro que não usam: vale como ausente.
const httpsUrl = z.string().url().max(2000).refine((value) => value.startsWith("https://"), "a URL precisa ser https");
const fileSchema = z.object({ download_url: httpsUrl, file_id: z.string().max(200).optional() }).passthrough();
const unset = (schema) => z.preprocess((value) => (value === null || value === "" ? undefined : value), schema.optional());

tool(
  "set_post_image",
  "Define a IMAGEM DE CAPA do artigo (uma por artigo; substitui a anterior). A imagem é SEMPRE gerada por IA: pessoas fictícias e realistas, sem semelhança com pessoas, atores ou influenciadores reais, e sem NENHUM texto, mensagem, rótulo, tabela ou logo dentro dela. Gere a imagem (16:9, ao menos 1200x630) e envie por `file` (arquivo gerado na conversa) ou `url` https pública. O servidor baixa com segurança, recorta em 1200x630, comprime (WebP leve + JPEG para compartilhamento) e remove metadados. O site mostra o aviso de imagem gerada por IA. Exige alt, o prompt usado e as três declarações. Em artigo já publicado tem dois passos: a prévia lê e valida a imagem e devolve o confirm_token, amarrado ao CONTEÚDO da imagem (SHA-256), ao alt, ao prompt e às declarações, e NÃO à URL (o download_url do ChatGPT muda a cada chamada). Ao confirmar, repita os mesmos dados com o token; se gerar outra imagem, é outra prévia.",
  {
    type: "object",
    properties: {
      id: idProp,
      file: { type: "object", description: "Arquivo de imagem gerado na conversa (ChatGPT).", properties: { download_url: { type: "string" }, file_id: { type: "string" } }, required: ["download_url"] },
      url: { type: "string", description: "Alternativa a `file`: URL https pública da imagem." },
      alt: { type: "string", description: "Texto alternativo descritivo (5 a 200 caracteres), sem 'imagem de'." },
      prompt: { type: "string", description: "O prompt exato usado para gerar a imagem (30 a 1000 caracteres). Deve incluir 'sem texto, sem letras, sem rótulos' e descrever pessoas fictícias." },
      declarations: {
        type: "object",
        description: "Confirmações obrigatórias, todas true.",
        properties: { ai_generated: { type: "boolean" }, fictional_people_only: { type: "boolean" }, no_text_or_labels: { type: "boolean" } },
        required: ["ai_generated", "fictional_people_only", "no_text_or_labels"],
      },
      confirm_token: confirmProp,
    },
    required: ["id", "alt", "prompt", "declarations"],
  },
  async (ctx, args) => {
    const data = parse(
      z.object({
        id: idSchema,
        file: unset(fileSchema),
        url: unset(httpsUrl),
        alt: z.string().min(5).max(200),
        prompt: z.string().min(30).max(1000),
        declarations: declarationsSchema,
        confirm_token: confirmSchema,
      }),
      args,
    );
    if (Boolean(data.file) === Boolean(data.url)) throw new ToolError("Envie a imagem em `file` OU em `url` (exatamente um).");
    media.checkPrompt(data.prompt);
    const post = await findPost({ id: data.id });

    // Os bytes são lidos e processados ANTES do gate: erro de imagem aparece já na prévia, e a confirmação
    // fica amarrada ao CONTEÚDO (SHA-256), não à URL. O ChatGPT entrega um download_url assinado novo a
    // cada chamada para o mesmo arquivo; amarrar o token a essa URL invalidava a confirmação.
    const processed = await media.processImage(await media.fetchRemote(data.url || data.file.download_url));
    const bound = { id: data.id, alt: data.alt, prompt: data.prompt, declarations: data.declarations, image_sha256: processed.sha256, confirm_token: data.confirm_token };
    const preview = {
      image_preview: {
        sha256_prefix: processed.sha256.slice(0, 12),
        original: processed.source,
        compressed_kb: { w1200: Math.round(processed.w1200.length / 1024), og_jpeg: Math.round(processed.og.length / 1024) },
        replaces_current_cover: Boolean(post.image),
      },
    };
    const gate = gateLiveEdit(ctx, post, "set_post_image", bound, preview);
    if (gate) return gate;

    const key = crypto.randomBytes(16).toString("hex");
    await BlogMedia.deleteOne({ postId: post._id });
    await BlogMedia.create({
      key,
      postId: post._id,
      alt: data.alt,
      prompt: data.prompt,
      width: processed.width,
      height: processed.height,
      sha256: processed.sha256,
      bytes: processed.bytes,
      w480: processed.w480,
      w800: processed.w800,
      w1200: processed.w1200,
      og: processed.og,
      createdBy: ctx.userId,
    });
    post.image = { key, alt: data.alt, width: processed.width, height: processed.height, updatedAt: new Date() };
    post.contentUpdatedAt = new Date();
    await post.save();
    const result = await saved(post, isLive(post) ? "Imagem de capa trocada (já público)." : "Imagem de capa definida no rascunho.");
    return {
      ...result,
      image: {
        url: siteUrl(`/media/${key}/1200.webp`),
        compressed_kb: { w480: Math.round(processed.w480.length / 1024), w800: Math.round(processed.w800.length / 1024), w1200: Math.round(processed.w1200.length / 1024), og_jpeg: Math.round(processed.og.length / 1024) },
        original: processed.source,
        disclaimer_on_page: "O site mostra: imagem gerada por inteligência artificial; as pessoas são fictícias.",
      },
    };
  },
  { "openai/fileParams": ["file"] },
);

tool(
  "remove_post_image",
  "Remove a imagem de capa do artigo. Em artigo já publicado tem dois passos (confirm_token).",
  { type: "object", properties: { id: idProp, confirm_token: confirmProp }, required: ["id"] },
  async (ctx, args) => {
    const data = parse(z.object({ id: idSchema, confirm_token: confirmSchema }), args);
    const post = await findPost({ id: data.id });
    if (!post.image) throw new ToolError("O artigo não tem imagem de capa.");
    const gate = gateLiveEdit(ctx, post, "remove_post_image", data);
    if (gate) return gate;
    await BlogMedia.deleteOne({ postId: post._id });
    post.image = undefined;
    post.contentUpdatedAt = new Date();
    await post.save();
    return saved(post, "Imagem de capa removida.");
  },
);

tool(
  "seo_audit",
  "Auditoria de SEO e de conformidade editorial do artigo: título, descrição, estrutura de títulos, palavra-chave, links internos, tamanho, HTML cru, alegações de saúde, aviso de nutricionista, legibilidade e FAQ. 'errors' bloqueiam a publicação; 'warnings' são melhorias.",
  { type: "object", properties: { id: idProp }, required: ["id"] },
  async (ctx, args) => {
    const { id } = parse(z.object({ id: idSchema }), args);
    const post = await findPost({ id });
    return { ...summary(post), ...(await auditOf(post)) };
  },
);

tool(
  "preview_post",
  "Gera um link de pré-visualização do artigo exatamente como sairá no site (válido por 24 h, noindex, funciona também para rascunhos). O administrador lê e revisa por ali.",
  { type: "object", properties: { id: idProp }, required: ["id"] },
  async (ctx, args) => {
    const { id } = parse(z.object({ id: idSchema }), args);
    const post = await findPost({ id });
    return { ...summary(post), preview_url: previewUrl(post), valid_for_hours: 24 };
  },
);

tool(
  "publish_post",
  "Publica o artigo (ou agenda com publish_at). DOIS PASSOS: sem confirm_token devolve a prévia (auditoria, URL final, data) e um confirm_token; só depois do 'sim' explícito do administrador chame de novo com os MESMOS dados e o token. Recusa se a auditoria tiver errors. Ao publicar, o artigo entra sozinho no sitemap, no RSS e nos dados estruturados.",
  {
    type: "object",
    properties: { id: idProp, publish_at: { type: "string", description: "Opcional: data/hora ISO 8601 (ex.: 2026-12-10T09:00:00-03:00) para agendar. Sem ela, publica agora." }, confirm_token: confirmProp },
    required: ["id"],
  },
  async (ctx, args) => {
    const data = parse(z.object({ id: idSchema, publish_at: z.string().datetime({ offset: true }).optional(), confirm_token: confirmSchema }), args);
    const post = await findPost({ id: data.id });
    if (isLive(post) && !data.publish_at) throw new ToolError("O artigo já está publicado ou agendado. Use update_post/patch_post para editar ou unpublish_post para tirar do ar.");
    const audit = await auditOf(post);
    if (!audit.can_publish) return { status: "blocked", message: "A auditoria tem errors. Corrija com update_post/patch_post e rode seo_audit de novo.", errors: audit.errors, warnings: audit.warnings };
    const when = data.publish_at ? new Date(data.publish_at) : new Date();
    if (data.publish_at && when.getTime() < Date.now() - 60_000) throw new ToolError("publish_at está no passado. Omita para publicar agora ou envie uma data futura.");
    const action = `blog:publish_post:${post._id}`;
    if (!data.confirm_token) {
      return {
        status: "needs_confirmation",
        message: "Mostre ao administrador e só publique depois do 'sim' explícito, chamando publish_post de novo com os MESMOS dados e este confirm_token.",
        will_publish: { title: post.title, url: siteUrl(`/blog/${post.slug}`), when: data.publish_at ? when : "agora", words: post.wordCount },
        seo: { score: audit.score, warnings: audit.warnings },
        confirm_token: issueConfirmToken(ctx.userId, action, data),
      };
    }
    requireConfirmToken(ctx.userId, action, data, data.confirm_token);
    snapshot(post, "antes de publicar");
    post.status = "published";
    post.publishedAt = when;
    post.contentUpdatedAt = new Date();
    await post.save();
    const scheduled = when.getTime() > Date.now();
    return {
      ...summary(post),
      message: scheduled ? `Agendado para ${when.toISOString()}.` : "Publicado. Entra no sitemap e no RSS em até alguns minutos (cache).",
      next_steps: ["Confira a URL pública.", "Peça a indexação no Google Search Console, se quiser acelerar (o sitemap já inclui o artigo)."],
    };
  },
);

tool(
  "unpublish_post",
  "Tira o artigo do ar e volta para rascunho (a URL passa a dar 404 e sai do sitemap). DOIS PASSOS com confirm_token.",
  { type: "object", properties: { id: idProp, confirm_token: confirmProp }, required: ["id"] },
  async (ctx, args) => {
    const data = parse(z.object({ id: idSchema, confirm_token: confirmSchema }), args);
    const post = await findPost({ id: data.id });
    if (!isLive(post)) throw new ToolError("O artigo já é um rascunho.");
    const action = `blog:unpublish_post:${post._id}`;
    if (!data.confirm_token) {
      return {
        status: "needs_confirmation",
        message: "Tirar do ar remove a página pública. Confirme com o administrador e chame de novo com os MESMOS dados e este confirm_token.",
        will_unpublish: { title: post.title, url: siteUrl(`/blog/${post.slug}`) },
        confirm_token: issueConfirmToken(ctx.userId, action, data),
      };
    }
    requireConfirmToken(ctx.userId, action, data, data.confirm_token);
    post.status = "draft";
    await post.save();
    return { ...summary(post), message: "Artigo despublicado (voltou a rascunho)." };
  },
);

tool(
  "revert_post",
  "Volta o título, a descrição e o corpo para uma revisão anterior (índices em get_post.revisions). A versão atual é guardada no histórico. Em artigo publicado tem dois passos com confirm_token.",
  { type: "object", properties: { id: idProp, revision_index: { type: "integer", minimum: 0 }, confirm_token: confirmProp }, required: ["id", "revision_index"] },
  async (ctx, args) => {
    const data = parse(z.object({ id: idSchema, revision_index: z.number().int().min(0), confirm_token: confirmSchema }), args);
    const post = await findPost({ id: data.id });
    const revision = post.revisions[data.revision_index];
    if (!revision) throw new ToolError(`Não existe a revisão ${data.revision_index}. Veja get_post.revisions.`);
    const gate = gateLiveEdit(ctx, post, "revert_post", data);
    if (gate) return gate;
    snapshot(post, `antes de reverter para #${data.revision_index}`);
    post.title = revision.title;
    post.description = revision.description;
    post.bodyMarkdown = revision.bodyMarkdown;
    post.contentUpdatedAt = new Date();
    recount(post, await auditOf(post));
    await post.save();
    return saved(post, `Revertido para a revisão ${data.revision_index}.`);
  },
);

tool(
  "lookup_taco",
  "Consulta a Tabela TACO (4ª edição, NEPA/UNICAMP; os mesmos 582 alimentos de /tabela-taco): calorias, proteína, carboidrato e gordura por 100 g, categoria e a URL da página do alimento. Use SEMPRE para números de alimentos em artigos e para linkar a página do alimento; nunca estime de cabeça.",
  { type: "object", properties: { query: { type: "string", description: "Nome do alimento (ex.: arroz integral, frango grelhado)." }, limit: { type: "integer", minimum: 1, maximum: 15 } }, required: ["query"] },
  async (ctx, args) => {
    const { query, limit } = parse(z.object({ query: z.string().min(2).max(80), limit: z.number().int().min(1).max(15).optional() }), args);
    const { foods, categories } = tacoData();
    const terms = normalize(query).split(/\s+/).filter(Boolean);
    const matches = foods
      .map((food) => ({ food, text: normalize(food.name) }))
      .filter(({ text }) => terms.every((term) => text.includes(term)))
      .sort((a, b) => a.food.name.length - b.food.name.length)
      .slice(0, limit || 8)
      .map(({ food }) => ({
        name: food.name,
        category: categories[food.cat],
        per_100g: { kcal: food.kcal, protein_g: food.p, carbs_g: food.c, fat_g: food.f, fiber_g: food.fiber },
        url: `/tabela-taco/${food.slug}`,
      }));
    return { source: "TACO 4ª edição (NEPA/UNICAMP)", query, results: matches, note: matches.length ? "Valores por 100 g, no estado indicado no nome (cru, cozido...)." : "Nada encontrado: tente menos palavras ou o nome genérico." };
  },
);

tool(
  "calc_tdee",
  "Calcula TMB, GET e a meta diária/semanal de calorias e macros com a mesma conta da calculadora do site e do app (Mifflin-St Jeor, ou Katch-McArdle com gordura corporal). Use para exemplos numéricos em artigos. Não aceita menores de 18 anos.",
  {
    type: "object",
    properties: {
      gender: { type: "string", enum: ["male", "female"] },
      age: { type: "integer", minimum: 18, maximum: 100 },
      weight_kg: { type: "number" },
      height_cm: { type: "number" },
      activity: { type: "string", enum: ACTIVITY_LEVELS.map((level) => level.key), description: "sedentary 1,2; light 1,375; moderate 1,55; intense 1,725; very_intense 1,9." },
      goal: { type: "string", enum: ["lose", "maintain", "gain"] },
      pace: { type: "string", enum: ["gentle", "moderate", "fast"], description: "Ritmo (perder: gentle/moderate/fast; ganhar: gentle/moderate)." },
      body_fat_pct: { type: "number", description: "Opcional (3 a 60): ativa Katch-McArdle." },
    },
    required: ["gender", "age", "weight_kg", "height_cm", "activity", "goal"],
  },
  async (ctx, args) => {
    const d = parse(
      z.object({
        gender: z.enum(["male", "female"]),
        age: z.number().int().min(18).max(100),
        weight_kg: z.number().min(30).max(300),
        height_cm: z.number().min(120).max(230),
        activity: z.enum(ACTIVITY_LEVELS.map((level) => level.key)),
        goal: z.enum(["lose", "maintain", "gain"]),
        pace: z.enum(["gentle", "moderate", "fast"]).optional(),
        body_fat_pct: z.number().min(3).max(60).optional(),
      }),
      args,
    );
    const profile = {
      gender: d.gender,
      age: d.age,
      weight: d.weight_kg,
      height: d.height_cm,
      activity: ACTIVITY_LEVELS.find((level) => level.key === d.activity).value,
      goal: d.goal,
      pace: d.pace,
      bodyFat: d.body_fat_pct,
    };
    const plan = calculatePlan(profile);
    if (!plan) throw new ToolError("Dados insuficientes para calcular.");
    return {
      method: plan.method === "katch" ? "Katch-McArdle" : "Mifflin-St Jeor",
      bmr_kcal: plan.bmr,
      tdee_kcal: plan.maintenance,
      daily_target_kcal: plan.target,
      weekly_target_kcal: plan.target * 7,
      adjustment_pct: plan.adjustmentPct,
      macros_g: plan.macros,
      allowed_paces: paceOptions(profile).map((p) => p.value),
      notes: plan.notes,
      disclaimer: "Estimativa de ponto de partida; não substitui nutricionista ou médico.",
    };
  },
);

async function callBlogTool(name, args, ctx) {
  const handler = handlers[name];
  if (!handler) return { error: `Ferramenta desconhecida: ${name}` };
  try {
    return await handler(ctx, args || {});
  } catch (error) {
    if (error instanceof ToolError) return { error: error.message, ...(error.payload || {}) };
    if (error?.name === "ValidationError") return { error: `Dados inválidos: ${Object.values(error.errors).map((e) => e.message).join("; ")}` };
    throw error;
  }
}

module.exports = { definitions, callBlogTool, CATEGORIES };
