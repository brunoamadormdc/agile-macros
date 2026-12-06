// Análise de um artigo (Markdown) para SEO e segurança editorial. Sem dependências: o Markdown
// é lido linha a linha, ignorando blocos de código. Usada pelo MCP de publicação (seo_audit,
// create/update/publish) e define se o artigo pode ser publicado (can_publish).

const SITE = "https://macroweek.com.br";

// Termos que tornam um texto sobre nutrição promessa ou conselho médico. Erro = bloqueia a publicação.
const CLAIM_ERRORS = [
  [/\b(cura|curar|curativo|trata(r|mento)? d[aeo]s? (diabetes|hipertensão|doença))\b/i, "promessa de cura ou tratamento de doença"],
  [/\b(milagre|milagroso|mágico|infalível|garantido|garantida|garantimos)\b/i, "promessa de resultado garantido ou milagroso"],
  [/\b(detox|desintoxic\w+|queima[- ]gordura|acelera(r)? (o )?metabolismo)\b/i, "alegação sem base (detox, queima-gordura, acelerar metabolismo)"],
  [/\bemagre(ça|cer)\s+\d+\s*(kg|quilos?)\s+(em|por)\b/i, "promessa de perda de peso com prazo"],
  [/\b(sem (nenhum )?esforço|sem dieta|sem exercício)\b/i, "promessa de resultado sem esforço"],
  [/\bjejum de \d{2,}\s*(h|horas|dias)\b/i, "jejum prolongado como recomendação"],
];
const CLAIM_WARNINGS = [
  [/\b(vilão|vilã|proibido|proibida|veneno|tóxic[oa])\b/i, "linguagem alarmista sobre alimentos"],
  [/\b(sempre|nunca) (faça|coma|evite)\b/i, "regra absoluta sem contexto"],
];

const HTML_TAG = /<\/?[a-z][\w-]*(\s[^>]*)?>/i;
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

const stripAccents = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Divide o Markdown em linhas "úteis" (fora de blocos de código) e extrai a estrutura.
function analyze(markdown) {
  const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
  const headings = [];
  const links = [];
  const images = [];
  const paragraphs = [];
  const prose = []; // texto sem código, para contagens
  let inCode = false;
  let buffer = [];
  const flush = () => {
    if (buffer.length) paragraphs.push(buffer.join(" ").trim());
    buffer = [];
  };
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      inCode = !inCode;
      flush();
      continue;
    }
    if (inCode) continue;
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      flush();
      headings.push({ level: heading[1].length, text: heading[2].trim() });
      prose.push(heading[2]);
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    prose.push(line);
    if (!/^\s*([-*+]|\d+[.)])\s/.test(line) && !/^\s*[>|]/.test(line)) buffer.push(line.trim());
    else flush();
  }
  flush();

  const text = prose.join("\n");
  for (const match of text.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) images.push({ alt: match[1].trim(), url: match[2] });
  const withoutImages = text.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  for (const match of withoutImages.matchAll(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) links.push({ text: match[1].trim(), url: match[2] });

  const plain = withoutImages
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_>#|~]/g, " ");
  const words = plain.match(WORD) || [];
  return { lines, headings, links, images, paragraphs, text, plain, words };
}

const isInternal = (url) => url.startsWith("/") || url.startsWith("#") || url.startsWith(SITE) || url.startsWith("https://www.macroweek.com.br");

function sentencesOf(paragraphs) {
  return paragraphs.flatMap((p) => p.split(/(?<=[.!?])\s+/)).map((s) => (s.match(WORD) || []).length).filter(Boolean);
}

// post: { title, slug, description, bodyMarkdown, keywords, faq }
function auditPost(post, { duplicateTitles = [] } = {}) {
  const errors = [];
  const warnings = [];
  const info = [];
  const err = (code, message) => errors.push({ code, message });
  const warn = (code, message) => warnings.push({ code, message });

  const body = post.bodyMarkdown || "";
  const a = analyze(body);
  const wordCount = a.words.length;
  const readingMinutes = Math.max(1, Math.round(wordCount / 200));
  const h1 = a.headings.filter((h) => h.level === 1);
  const h2 = a.headings.filter((h) => h.level === 2);
  const internal = a.links.filter((l) => isInternal(l.url));
  const external = a.links.filter((l) => !isInternal(l.url));

  // Título e descrição
  const titleLen = (post.title || "").trim().length;
  const descLen = (post.description || "").trim().length;
  if (!titleLen) err("title_missing", "Falta o título.");
  else if (titleLen > 75) err("title_too_long", `Título com ${titleLen} caracteres: o Google corta acima de ~60. Reduza para 40–60.`);
  else if (titleLen > 62) warn("title_long", `Título com ${titleLen} caracteres (ideal 40–60).`);
  else if (titleLen < 30) warn("title_short", `Título com ${titleLen} caracteres (ideal 40–60).`);
  if (!descLen) err("description_missing", "Falta a meta description.");
  else if (descLen > 170) err("description_too_long", `Descrição com ${descLen} caracteres: o Google corta acima de ~155. Reduza para 120–155.`);
  else if (descLen > 160) warn("description_long", `Descrição com ${descLen} caracteres (ideal 120–155).`);
  else if (descLen < 100) warn("description_short", `Descrição com ${descLen} caracteres (ideal 120–155).`);

  // Estrutura
  if (h1.length) err("h1_in_body", "O corpo não pode ter título de nível 1 (#): o título do artigo já é o H1 da página. Use ## para as seções.");
  if (h2.length < 3) warn("few_h2", `Só ${h2.length} seção(ões) com ##. Use de 4 a 8 para estruturar o artigo.`);
  let previous = 1;
  for (const h of a.headings.filter((x) => x.level > 1)) {
    if (h.level > previous + 1) {
      warn("heading_skip", `Hierarquia de títulos quebrada em "${h.text}" (pulou de H${previous} para H${h.level}).`);
      break;
    }
    previous = h.level;
  }

  // Tamanho
  if (wordCount < 400) err("too_short", `Só ${wordCount} palavras. Artigos de blog que ranqueiam têm 900+; o mínimo para publicar é 400.`);
  else if (wordCount < 800) warn("short", `${wordCount} palavras: considere aprofundar (alvo 1.000–1.800).`);
  else if (wordCount > 3500) warn("very_long", `${wordCount} palavras: considere dividir em dois artigos.`);

  // Palavra-chave principal
  const keyword = (post.keywords || [])[0];
  if (!keyword) warn("no_keyword", "Defina ao menos uma palavra-chave (a primeira é a principal).");
  else {
    const k = stripAccents(keyword);
    if (!stripAccents(post.title || "").includes(k)) warn("keyword_title", `A palavra-chave principal "${keyword}" não aparece no título.`);
    if (!stripAccents(post.description || "").includes(k)) warn("keyword_description", `A palavra-chave principal "${keyword}" não aparece na descrição.`);
    if (!stripAccents(a.words.slice(0, 120).join(" ")).includes(k)) warn("keyword_intro", `A palavra-chave principal "${keyword}" não aparece nas primeiras 120 palavras.`);
    if (!h2.some((h) => stripAccents(h.text).includes(k))) warn("keyword_h2", `A palavra-chave principal "${keyword}" não aparece em nenhum ##.`);
    const density = (stripAccents(a.plain).split(k).length - 1) / Math.max(wordCount / 100, 1);
    if (density > 3.5) warn("keyword_stuffing", `Palavra-chave repetida demais (${density.toFixed(1)} por 100 palavras). Varie o vocabulário.`);
  }

  // Links
  if (internal.length < 3) warn("few_internal_links", `${internal.length} link(s) interno(s): use ao menos 3 (calculadora, tabela TACO, outros artigos, cadastro).`);
  if (!internal.some((l) => /macroweek|\/register|app\./i.test(l.url) || l.url.startsWith("/"))) warn("no_cta", "Sem chamada para o MacroWeek.");
  for (const link of a.links) {
    if (/^(javascript|data|vbscript):/i.test(link.url)) err("unsafe_link", `Link inseguro: ${link.url}`);
    else if (!isInternal(link.url) && !/^https:\/\//i.test(link.url) && !link.url.startsWith("mailto:")) warn("insecure_link", `Link sem https: ${link.url}`);
  }
  if (external.length > 6) warn("many_external_links", `${external.length} links externos: mantenha só fontes relevantes.`);
  const weakAnchors = a.links.filter((l) => /^(clique aqui|aqui|saiba mais|leia mais|link)$/i.test(l.text));
  if (weakAnchors.length) warn("weak_anchor", 'Evite âncoras genéricas ("clique aqui"): descreva o destino.');

  // Imagens: só a de capa (set_post_image), nunca no corpo.
  if (a.images.length) err("body_images", "O corpo não pode ter imagens: cada artigo tem UMA imagem, a de capa, enviada por set_post_image. Remova os ![...](...) do texto.");
  if (!post.image) warn("no_cover", "Sem imagem de capa. Gere UMA imagem com IA e envie com set_post_image (melhora o compartilhamento e a página).");

  // HTML cru nunca é renderizado: avisa para não perder conteúdo.
  const outsideCode = a.lines.join("\n").replace(/```[\s\S]*?```/g, "").replace(/`[^`]*`/g, "");
  if (HTML_TAG.test(outsideCode)) err("raw_html", "O corpo contém HTML. Só Markdown é aceito (HTML é exibido como texto). Reescreva em Markdown.");

  // Alegações de saúde
  for (const [pattern, label] of CLAIM_ERRORS) if (pattern.test(a.plain) || pattern.test(post.title || "")) err("health_claim", `Alegação proibida: ${label}.`);
  for (const [pattern, label] of CLAIM_WARNINGS) if (pattern.test(a.plain)) warn("tone", `Revise o tom: ${label}.`);
  if (!/nutricionista|n[aã]o substitui|orienta[cç][aã]o (m[eé]dica|profissional)/i.test(a.plain)) {
    warn("no_disclaimer", 'Falta o aviso de que o conteúdo não substitui orientação de nutricionista ou médico.');
  }
  if (!/\bmacroweek\b/i.test(a.plain)) warn("no_brand", "O artigo não menciona o MacroWeek.");
  else if ((a.plain.match(/macroweek/gi) || []).length > 8) warn("brand_overuse", "MacroWeek citado demais: pareça menos propaganda.");

  // Legibilidade
  const sentenceLengths = sentencesOf(a.paragraphs);
  const avgSentence = sentenceLengths.length ? sentenceLengths.reduce((s, n) => s + n, 0) / sentenceLengths.length : 0;
  if (avgSentence > 26) warn("long_sentences", `Frases longas (média de ${Math.round(avgSentence)} palavras). Mire em até 20.`);
  const longParagraphs = a.paragraphs.filter((p) => (p.match(WORD) || []).length > 120).length;
  if (longParagraphs) warn("long_paragraphs", `${longParagraphs} parágrafo(s) com mais de 120 palavras. Quebre em blocos menores.`);

  // FAQ (vira dados estruturados)
  const faq = post.faq || [];
  if (faq.length && faq.length < 3) warn("faq_few", "FAQ com menos de 3 perguntas: use de 3 a 6 ou remova.");
  if (!faq.length) info.push({ code: "no_faq", message: "Sem FAQ: 3 a 6 perguntas reais ajudam a aparecer em respostas e rich results." });
  for (const item of faq) if ((item.a || "").length < 40) warn("faq_short", `Resposta curta demais no FAQ: "${item.q}".`);

  // Duplicidade
  const normalizedTitle = stripAccents(post.title || "");
  if (duplicateTitles.some((t) => stripAccents(t) === normalizedTitle)) err("duplicate_title", "Já existe um artigo com este título. Mude o título para evitar canibalização.");

  const score = Math.max(0, 100 - errors.length * 25 - warnings.length * 4);
  return {
    score,
    can_publish: errors.length === 0,
    errors,
    warnings,
    info,
    stats: {
      words: wordCount,
      reading_minutes: readingMinutes,
      title_length: titleLen,
      description_length: descLen,
      h2: h2.length,
      h3: a.headings.filter((h) => h.level === 3).length,
      internal_links: internal.length,
      external_links: external.length,
      images: a.images.length,
      has_cover: Boolean(post.image),
      faq: faq.length,
      avg_sentence_words: Math.round(avgSentence),
    },
  };
}

function slugify(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

module.exports = { auditPost, analyze, slugify, SITE };
