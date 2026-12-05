const mongoose = require("mongoose");

// Uma rodada do assistente executando em segundo plano. O app envia a mensagem,
// recebe o id e consulta o andamento enquanto o usuário continua navegando.
const AssistantJobSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    conversationId: { type: String },
    status: { type: String, enum: ["running", "done", "error"], default: "running" },
    // Texto do passo atual ("Buscando pão francês…").
    step: { type: String, default: "Entendendo o que você comeu" },
    // Resposta final: { conversationId, reply, draft, remaining }.
    result: { type: mongoose.Schema.Types.Mixed },
    error: { type: String },
    // Preenchido quando o app já exibiu o resultado; o aviso global some.
    seen: { type: Boolean, default: false },
    heartbeatAt: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

// Jobs expiram em 24 h.
AssistantJobSchema.index({ createdAt: 1 }, { expireAfterSeconds: 24 * 3600 });

module.exports = mongoose.model("AssistantJob", AssistantJobSchema);
