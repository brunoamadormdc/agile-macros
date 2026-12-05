const mongoose = require("mongoose");

const UserSettingsSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, unique: true },
    weeklyTargetKcal: { type: Number, required: true },
    weeklyTargetProtein_g: { type: Number, required: true, default: 0 },
    weeklyTargetCarbs_g: { type: Number, required: true, default: 0 },
    weeklyTargetFat_g: { type: Number, required: true, default: 0 },
    // Dados usados no cálculo da meta (onboarding), guardados para recalcular
    // sem pedir tudo de novo. Opcional: metas definidas à mão não têm perfil.
    profile: {
      goal: { type: String, enum: ["lose", "maintain", "gain"] },
      pace: { type: String, enum: ["gentle", "moderate", "fast"] },
      gender: { type: String, enum: ["female", "male"] },
      age: Number,
      weight: Number,
      height: Number,
      bodyFatPct: Number,
      activity: Number,
    },
    targetStrategy: {
      type: String,
      enum: ["fixed_kcal", "daily_macros"],
      default: "fixed_kcal",
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model("UserSettings", UserSettingsSchema);
