const mongoose = require("mongoose");

// Conversa com o assistente. Guardada por 30 dias (retomar e analisar erros);
// nunca vai para analytics.
const AssistantConversationSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    channel: { type: String, default: "app" },
    // Mensagens no formato da OpenAI (user, assistant com tool_calls, tool).
    messages: { type: [mongoose.Schema.Types.Mixed], default: [] },
    // O que a tela mostra: [{ role, text, quickReplies, draftId }]; permite retomar o chat.
    view: { type: [mongoose.Schema.Types.Mixed], default: [] },
    // Rodadas de perguntas sem rascunho; limita o quanto o assistente insiste.
    clarifications: { type: Number, default: 0 },
    usage: {
      turns: { type: Number, default: 0 },
      promptTokens: { type: Number, default: 0 },
      completionTokens: { type: Number, default: 0 },
      costUsd: { type: Number, default: 0 },
      toolCalls: { type: Number, default: 0 },
    },
    updatedAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

AssistantConversationSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });

module.exports = mongoose.model("AssistantConversation", AssistantConversationSchema);
