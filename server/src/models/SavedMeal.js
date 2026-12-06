const mongoose = require("mongoose");

// Refeição salva pelo usuário ("meu café", "marmita de segunda"): vários itens com valores já
// calculados. Diferente de FoodPreset (uma porção só). Lançar vira sempre um rascunho.
const SavedMealItemSchema = new mongoose.Schema(
  {
    meal: { type: String, default: "other" }, // breakfast, lunch, snack, dinner, supper, other
    label: { type: String, required: true },
    qty: { type: Number, required: true },
    unit: { type: String, required: true },
    amount: { type: Number },
    kcal: { type: Number, required: true },
    protein_g: { type: Number, required: true },
    carbs_g: { type: Number, required: true },
    fat_g: { type: Number, required: true },
    alcohol_g: { type: Number },
    source: { type: String, enum: ["manual", "preset", "catalog", "ai"], required: true },
  },
  { _id: false },
);

const SavedMealSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    // Nome normalizado (sem acento, minúsculo): unicidade por usuário e busca.
    nameKey: { type: String, required: true },
    items: { type: [SavedMealItemSchema], default: [] },
  },
  { timestamps: true },
);

SavedMealSchema.index({ userId: 1, nameKey: 1 }, { unique: true });

module.exports = mongoose.model("SavedMeal", SavedMealSchema);
