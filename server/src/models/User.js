const mongoose = require("mongoose");

const UserSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true },
    plan: {
      type: String,
      enum: ["free", "basic", "plus", "pro"],
      default: "free",
    },
    credits: { type: Number, default: 0, min: 0 },
    lastRenewalDate: { type: Date, default: Date.now },
    resetPasswordToken: { type: String, default: null },
    resetPasswordExpires: { type: Date, default: null },
    dailyAIUsageCount: { type: Number, default: 0 },
    lastAIRequestDate: { type: Date, default: Date.now },
    stripeCustomerId: { type: String, default: null },
    stripeSubscriptionId: { type: String, default: null },
    subscriptionStatus: { type: String, default: null }, // 'active', 'past_due', 'canceled', etc.
    subscriptionEndDate: { type: Date, default: null },
    // Primeiros passos: o fluxo guiado foi concluído/pulado e o checklist dispensado.
    goalWeightKg: { type: Number, default: null },
    onboarding: {
      completedAt: { type: Date, default: null },
      skippedAt: { type: Date, default: null },
      checklistDismissedAt: { type: Date, default: null },
    },
    // Sobe quando a senha é trocada: invalida os JWTs emitidos antes (claim `tv`).
    tokenVersion: { type: Number, default: 0 },
    // Aceite dos Termos de Uso e da Política de Privacidade (inclui dados de saúde): versão e data.
    consent: {
      version: { type: String, default: null },
      acceptedAt: { type: Date, default: null },
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model("User", UserSchema);
