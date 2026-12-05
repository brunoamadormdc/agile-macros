const mongoose = require("mongoose");

// Uma concessão (usuário + cliente). Tokens opacos, guardados só como hash, para
// poderem ser revogados na hora. A renovação troca os dois (rotação).
const OAuthTokenSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    clientId: { type: String, required: true },
    accessHash: { type: String, required: true, unique: true },
    refreshHash: { type: String, required: true, unique: true },
    accessExpiresAt: { type: Date, required: true },
    refreshExpiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    lastUsedAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

OAuthTokenSchema.index({ refreshExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("OAuthToken", OAuthTokenSchema);
