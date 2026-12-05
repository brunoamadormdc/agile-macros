const mongoose = require("mongoose");

// Código de autorização de uso único (guardado só como hash), válido por 5 minutos.
const OAuthCodeSchema = new mongoose.Schema(
  {
    codeHash: { type: String, required: true, unique: true },
    userId: { type: String, required: true },
    clientId: { type: String, required: true },
    redirectUri: { type: String, required: true },
    codeChallenge: { type: String, required: true },
    resource: { type: String },
    used: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

OAuthCodeSchema.index({ createdAt: 1 }, { expireAfterSeconds: 5 * 60 });

module.exports = mongoose.model("OAuthCode", OAuthCodeSchema);
