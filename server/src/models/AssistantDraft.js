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
    alcohol_g: { type: Number },
    foodId: { type: String },
    // Origem original do item quando copiado de outro dia (senão vale "ai").
    source: { type: String, enum: ["manual", "preset", "catalog", "ai"] },
    // Data do item quando o rascunho cobre vários dias (senão vale a data do rascunho).
    date: { type: String },
    // true quando a nutrição veio de estimativa e não do banco de alimentos.
    estimated: { type: Boolean, default: false },
    // Porção estimada a partir de foto (o modelo do cliente viu a imagem; a nutrição vem do banco).
    photoEstimate: { type: Boolean },
  },
  { _id: false },
);

const RemovalSchema = new mongoose.Schema(
  {
    date: { type: String, required: true },
    // Identificador persistente do item (iid): a remoção segue o item, não a posição.
    itemId: { type: String, required: true },
    // Posição no momento da proposta, só para exibir.
    index: { type: Number, required: true },
    label: { type: String, required: true },
    kcal: { type: Number, required: true },
  },
  { _id: false },
);

const MacrosSchema = new mongoose.Schema(
  { qty: Number, kcal: Number, protein_g: Number, carbs_g: Number, fat_g: Number, alcohol_g: Number },
  { _id: false },
);

// Alteração de um item já registrado (quantidade e/ou refeição), com valores antes e depois.
const UpdateSchema = new mongoose.Schema(
  {
    date: { type: String, required: true },
    itemId: { type: String, required: true },
    index: { type: Number, required: true },
    label: { type: String, required: true },
    unit: { type: String, required: true },
    meal: { type: String, required: true },
    newMeal: { type: String },
    before: { type: MacrosSchema, required: true },
    after: { type: MacrosSchema, required: true },
  },
  { _id: false },
);

// "Versão" do dia no momento da proposta (só dias com remoção/alteração).
const BaseRevSchema = new mongoose.Schema({ date: String, rev: String }, { _id: false });

const AssistantDraftSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    conversationId: { type: String, index: true },
    date: { type: String, required: true },
    items: { type: [DraftItemSchema], default: [] },
    removals: { type: [RemovalSchema], default: [] },
    updates: { type: [UpdateSchema], default: [] },
    baseRevs: { type: [BaseRevSchema], default: [] },
    weight: {
      type: new mongoose.Schema({ date: String, kg: Number }, { _id: false }),
      default: undefined,
    },
    // Rascunho de vários dias que só preenche dias ainda vazios (conferido de novo ao confirmar).
    onlyEmptyDays: { type: Boolean, default: false },
    // pending → confirming → confirmed (→ undone); failed = gravação revertida; superseded/discarded = nunca aplicado.
    status: {
      type: String,
      enum: ["pending", "confirming", "confirmed", "undone", "failed", "discarded", "superseded"],
      default: "pending",
    },
    channel: { type: String, default: "app" },
    // Rascunhos pendentes expiram em 24 h; depois de confirmados ficam 7 dias (auditoria e desfazer).
    expiresAt: { type: Date, required: true },
    confirmingAt: { type: Date },
    confirmedAt: { type: Date },
    undoneAt: { type: Date },
    failReason: { type: String },
    // Estado dos dias/peso antes de aplicar: base do rollback e do desfazer.
    snapshot: { type: mongoose.Schema.Types.Mixed },
    appliedDates: { type: [String], default: [] },
    appliedRevs: { type: [BaseRevSchema], default: [] },
    // Resposta da primeira confirmação: repetir a confirmação devolve o mesmo resultado.
    result: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true },
);

AssistantDraftSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("AssistantDraft", AssistantDraftSchema);
