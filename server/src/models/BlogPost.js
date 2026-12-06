const mongoose = require("mongoose");

// Artigo do blog (landing). Escrito pelo ChatGPT/Claude do administrador pelo MCP de publicação
// (mcp/blog.js) e lido publicamente pela landing em /api/blog. Fica visível quando
// status="published" e publishedAt <= agora (data futura = agendado).
const FaqSchema = new mongoose.Schema(
  { q: { type: String, required: true, maxlength: 200 }, a: { type: String, required: true, maxlength: 1500 } },
  { _id: false },
);

const RevisionSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    title: String,
    description: String,
    bodyMarkdown: String,
    note: { type: String, maxlength: 200 },
  },
  { _id: false },
);

const BlogPostSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, maxlength: 90 },
    title: { type: String, required: true, maxlength: 120 },
    description: { type: String, required: true, maxlength: 200 },
    bodyMarkdown: { type: String, required: true, maxlength: 60000 },
    keywords: { type: [{ type: String, maxlength: 60 }], default: [], validate: (v) => v.length <= 8 },
    category: { type: String, default: "nutricao", maxlength: 40 },
    faq: { type: [FaqSchema], default: [], validate: (v) => v.length <= 8 },
    status: { type: String, enum: ["draft", "published"], default: "draft", index: true },
    publishedAt: { type: Date, default: null },
    // Última mudança de conteúdo (dateModified do JSON-LD); não muda ao despublicar/agendar.
    contentUpdatedAt: { type: Date, default: Date.now },
    // Imagem de capa (uma por artigo, sempre gerada por IA); os arquivos ficam em BlogMedia.
    image: {
      type: new mongoose.Schema(
        { key: { type: String, required: true }, alt: { type: String, required: true, maxlength: 200 }, width: Number, height: Number, updatedAt: Date },
        { _id: false },
      ),
      default: undefined,
    },
    wordCount: { type: Number, default: 0 },
    readingMinutes: { type: Number, default: 1 },
    revisions: { type: [RevisionSchema], default: [] },
    createdBy: { type: String },
  },
  { timestamps: true },
);

BlogPostSchema.index({ status: 1, publishedAt: -1 });

module.exports = mongoose.model("BlogPost", BlogPostSchema);
