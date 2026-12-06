const mongoose = require("mongoose");

// Imagem de capa de um artigo (uma por artigo), já comprimida em WebP (480/800/1200 px) e uma
// versão JPEG 1200x630 para Open Graph. Guardada no MongoDB; servida por /api/blog/media/:key/:arquivo.
// Os buffers têm select:false para as consultas comuns não carregarem as imagens.
const BlogMediaSchema = new mongoose.Schema(
  {
    // Chave aleatória na URL (muda a cada upload, então o cache pode ser "immutable").
    key: { type: String, required: true, unique: true },
    postId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
    alt: { type: String, required: true, maxlength: 200 },
    // Prompt usado para gerar a imagem (auditoria; as imagens do blog são sempre geradas por IA).
    prompt: { type: String, required: true, maxlength: 1000 },
    width: { type: Number, default: 1200 },
    height: { type: Number, default: 630 },
    sha256: { type: String },
    bytes: { type: Number, default: 0 },
    w480: { type: Buffer, select: false },
    w800: { type: Buffer, select: false },
    w1200: { type: Buffer, select: false },
    og: { type: Buffer, select: false },
    createdBy: { type: String },
  },
  { timestamps: true },
);

module.exports = mongoose.model("BlogMedia", BlogMediaSchema);
