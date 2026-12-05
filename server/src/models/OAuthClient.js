const mongoose = require("mongoose");

// Cliente OAuth registrado dinamicamente (RFC 7591), ex.: Claude, ChatGPT.
// Todos são clientes públicos (sem segredo); a segurança vem do PKCE.
const OAuthClientSchema = new mongoose.Schema(
  {
    clientId: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    redirectUris: { type: [String], required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

module.exports = mongoose.model("OAuthClient", OAuthClientSchema);
