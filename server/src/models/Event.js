const mongoose = require("mongoose");

// Evento de analytics. Guarda apenas o necessário para funis e retenção:
// sem IP, sem user agent, sem conteúdo do diário.
const EventSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    userId: { type: String, default: null },
    anonId: { type: String, default: null },
    props: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

EventSchema.index({ name: 1, createdAt: -1 });
EventSchema.index({ userId: 1, createdAt: -1 });
EventSchema.index({ anonId: 1, name: 1 });
// Eventos expiram em 400 dias.
EventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 400 * 24 * 3600 });

module.exports = mongoose.model("Event", EventSchema);
