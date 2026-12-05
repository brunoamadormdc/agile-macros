const mongoose = require("mongoose");

// Um peso por usuário e dia (YYYY-MM-DD). Registrar de novo no mesmo dia atualiza.
const WeightEntrySchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    date: { type: String, required: true },
    weightKg: { type: Number, required: true, min: 30, max: 300 },
  },
  { timestamps: true },
);

WeightEntrySchema.index({ userId: 1, date: 1 }, { unique: true });

module.exports = mongoose.model("WeightEntry", WeightEntrySchema);
