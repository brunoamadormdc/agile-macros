const mongoose = require("mongoose");

// Rascunho proposto pelo assistente. Nada vai para o diário até ser confirmado:
// a confirmação aplica as remoções, os itens novos e o peso de uma só vez.
const DraftItemSchema = new mongoose.Schema(
  {
    meal: { type: String, required: true },
    label: { type: String, required: true },
    qty: { type: Number, required: true },
    unit: { type: String, required: true },
    // Peso/volume total em g ou ml quando conhecido (para exibir e auditar).
    amount: { type: Number },
    kcal: { type: Number, required: true },
    protein_g: { type: Number, required: true },
    carbs_g: { type: Number, required: true },
    fat_g: { type: Number, required: true },
    foodId: { type: String },
    // Origem original do item quando copiado de outro dia (senão vale "ai").
    source: { type: String, enum: ["manual", "preset", "catalog", "ai"] },
    // Data do item quando o rascunho cobre vários dias (senão vale a data do rascunho).
    date: { type: String },
    // true quando a nutrição veio de estimativa e não do banco de alimentos.
    estimated: { type: Boolean, default: false },
  },
  { _id: false },
);

const RemovalSchema = new mongoose.Schema(
  {
    date: { type: String, required: true },
    index: { type: Number, required: true },
    // Rótulo no momento da proposta: se o item mudou de lugar, a remoção é recusada.
    label: { type: String, required: true },
    kcal: { type: Number, required: true },
  },
  { _id: false },
);

const AssistantDraftSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    conversationId: { type: String, index: true },
    date: { type: String, required: true },
    items: { type: [DraftItemSchema], default: [] },
    removals: { type: [RemovalSchema], default: [] },
    weight: {
      type: new mongoose.Schema({ date: String, kg: Number }, { _id: false }),
      default: undefined,
    },
    // Rascunho de vários dias que só preenche dias ainda vazios (conferido de novo ao confirmar).
    onlyEmptyDays: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["pending", "confirmed", "discarded", "superseded"],
      default: "pending",
    },
    channel: { type: String, default: "app" },
    // Rascunhos esquecidos expiram em 24 h.
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

AssistantDraftSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("AssistantDraft", AssistantDraftSchema);
