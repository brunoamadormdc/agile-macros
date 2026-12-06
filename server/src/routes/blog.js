// API pública do blog, lida pela landing (SSR). Só artigos publicados e já na data; o rascunho só
// sai pelo link de pré-visualização assinado. Montada em /api/blog antes do requireAuth.

const express = require("express");
const BlogPost = require("../models/BlogPost");
const BlogMedia = require("../models/BlogMedia");
const { verifyPreview } = require("../blog/preview");

const router = express.Router();

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LIST_FIELDS = "slug title description category keywords publishedAt contentUpdatedAt readingMinutes image";
const visible = () => ({ status: "published", publishedAt: { $lte: new Date() } });
const cache = (res) => res.set("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=600");

function notFound(res) {
  return res.status(404).json({ error: { message: "Artigo não encontrado." } });
}

// Imagem de capa: chave aleatória na URL e conteúdo imutável (cada upload gera uma chave nova).
const MEDIA_FILES = {
  "480.webp": ["w480", "image/webp"],
  "800.webp": ["w800", "image/webp"],
  "1200.webp": ["w1200", "image/webp"],
  "og.jpg": ["og", "image/jpeg"],
};
router.get("/media/:key/:file", async (req, res, next) => {
  try {
    const variant = MEDIA_FILES[req.params.file];
    if (!variant || !/^[a-f\d]{32}$/.test(req.params.key)) return notFound(res);
    const [field, type] = variant;
    const media = await BlogMedia.findOne({ key: req.params.key }).select(`+${field} sha256`);
    if (!media || !media[field]) return notFound(res);
    res.set({
      "Content-Type": type,
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: `"${media.sha256.slice(0, 16)}-${field}-${req.params.key.slice(0, 8)}"`,
      "X-Content-Type-Options": "nosniff",
    });
    return res.send(Buffer.from(media[field]));
  } catch (error) {
    return next(error);
  }
});

router.get("/posts", async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 24, 1), 100);
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const [posts, total] = await Promise.all([
      BlogPost.find(visible()).select(LIST_FIELDS).sort({ publishedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      BlogPost.countDocuments(visible()),
    ]);
    cache(res);
    return res.json({ posts, total, page, limit });
  } catch (error) {
    return next(error);
  }
});

// Para o sitemap da landing.
router.get("/sitemap", async (req, res, next) => {
  try {
    const posts = await BlogPost.find(visible()).select("slug contentUpdatedAt publishedAt").sort({ publishedAt: -1 }).limit(5000).lean();
    cache(res);
    return res.json({ posts: posts.map((p) => ({ slug: p.slug, lastmod: p.contentUpdatedAt || p.publishedAt })) });
  } catch (error) {
    return next(error);
  }
});

router.get("/preview/:slug", async (req, res, next) => {
  try {
    const { slug } = req.params;
    if (!SLUG.test(slug) || !verifyPreview(slug, req.query.token)) return notFound(res);
    const post = await BlogPost.findOne({ slug }).select("-revisions").lean();
    if (!post) return notFound(res);
    return res.set("Cache-Control", "no-store").json({ post: { ...post, preview: true } });
  } catch (error) {
    return next(error);
  }
});

router.get("/posts/:slug", async (req, res, next) => {
  try {
    const { slug } = req.params;
    if (!SLUG.test(slug)) return notFound(res);
    const post = await BlogPost.findOne({ slug, ...visible() }).select("-revisions").lean();
    if (!post) return notFound(res);
    // Relacionados: mesma categoria, os mais recentes.
    const related = await BlogPost.find({ ...visible(), slug: { $ne: slug }, category: post.category })
      .select(LIST_FIELDS)
      .sort({ publishedAt: -1 })
      .limit(3)
      .lean();
    cache(res);
    return res.json({ post, related });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
