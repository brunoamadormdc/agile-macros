const mongoose = require("mongoose");

// Um percentual de gordura por usuário e dia (YYYY-MM-DD). Só o número e como foi
// obtido: a foto nunca chega ao servidor (é lida pelo modelo do cliente).
const BodyFatEntrySchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    date: { type: String, required: true },
    pct: { type: Number, required: true, min: 3, max: 60 },
    low: { type: Number, min: 3, max: 60 },
    high: { type: Number, min: 3, max: 60 },
    source: { type: String, enum: ["photo_estimate", "bioimpedance", "dexa", "calipers", "manual"], required: true },
    confidence: { type: String, enum: ["low", "medium", "high"], default: "medium" },
  },
  { timestamps: true },
);

BodyFatEntrySchema.index({ userId: 1, date: 1 }, { unique: true });

module.exports = mongoose.model("BodyFatEntry", BodyFatEntrySchema);
