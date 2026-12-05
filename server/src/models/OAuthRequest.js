const mongoose = require("mongoose");

// Pedido de autorização aguardando a decisão do usuário na tela de consentimento.
const OAuthRequestSchema = new mongoose.Schema(
  {
    // Identificador público do pedido (128 bits aleatórios), usado na URL da tela de consentimento.
    rid: { type: String, required: true, unique: true, sparse: true },
    // Hash do nonce guardado no cookie do navegador que abriu o /oauth/authorize.
    browserHash: { type: String, required: true },
    clientId: { type: String, required: true },
    redirectUri: { type: String, required: true },
    state: { type: String },
    codeChallenge: { type: String, required: true },
    resource: { type: String },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

OAuthRequestSchema.index({ createdAt: 1 }, { expireAfterSeconds: 10 * 60 });

module.exports = mongoose.model("OAuthRequest", OAuthRequestSchema);
