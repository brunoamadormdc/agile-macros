const mongoose = require("mongoose");
const { buildSearchFields } = require("../utils/foodSearch");

const FoodItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, index: true },
    brand: { type: String },
    // Código de barras (EAN/GTIN); só produtos de mercado têm.
    barcode: { type: String },
    calories: { type: Number, required: true },
    protein: { type: Number, required: true },
    carbs: { type: Number, required: true },
    fat: { type: Number, required: true },
    // Os macros acima valem para `portion` (sempre 100) de `unit`.
    portion: { type: Number, default: 100 },
    unit: { type: String, enum: ["g", "ml"], default: "g" },
    // TACO | off (Open Food Facts) | manual (criado por usuário)
    source: { type: String, default: "TACO" },
    // Quanto o alimento é usado (OFF: escaneamentos); desempata a busca.
    popularity: { type: Number, default: 0 },
    // Derivados de name/brand (ver utils/foodSearch.js); usados só pela busca.
    searchKey: { type: String },
    searchTokens: { type: [String], index: true },
  },
  { timestamps: true },
);

FoodItemSchema.index(
  { barcode: 1 },
  { unique: true, partialFilterExpression: { barcode: { $type: "string" } } },
);

FoodItemSchema.pre("validate", function setSearchFields(next) {
  Object.assign(this, buildSearchFields({ name: this.name, brand: this.brand }));
  next();
});

module.exports = mongoose.model("FoodItem", FoodItemSchema);
