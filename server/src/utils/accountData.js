// Exportação e exclusão de todos os dados de uma conta (LGPD, art. 18).
// Os modelos guardam userId ora como String, ora como ObjectId (WeeklyReview, Lead); o Mongoose
// converte o id conforme o schema de cada coleção, então a mesma string serve para todas.

const mongoose = require("mongoose");
const User = require("../models/User");
const UserSettings = require("../models/UserSettings");
const DiaryEntry = require("../models/DiaryEntry");
const WeightEntry = require("../models/WeightEntry");
const BodyFatEntry = require("../models/BodyFatEntry");
const SavedMeal = require("../models/SavedMeal");
const FoodPreset = require("../models/FoodPreset");
const FoodItem = require("../models/FoodItem");
const WeeklyReview = require("../models/WeeklyReview");
const AssistantConversation = require("../models/AssistantConversation");
const AssistantJob = require("../models/AssistantJob");
const AssistantDraft = require("../models/AssistantDraft");
const OAuthToken = require("../models/OAuthToken");
const OAuthClient = require("../models/OAuthClient");
const OAuthCode = require("../models/OAuthCode");
const Event = require("../models/Event");
const Lead = require("../models/Lead");

const EXPORT_VERSION = 1;

// Coleções com userId apagadas por inteiro (dependentes; o User é removido por último).
const OWNED = [
  ["diaryEntries", DiaryEntry],
  ["weights", WeightEntry],
  ["bodyFat", BodyFatEntry],
  ["savedMeals", SavedMeal],
  ["settings", UserSettings],
  ["presets", FoodPreset],
  ["weeklyReviews", WeeklyReview],
  ["assistantConversations", AssistantConversation],
  ["assistantJobs", AssistantJob],
  ["assistantDrafts", AssistantDraft],
  ["oauthTokens", OAuthToken],
  ["oauthCodes", OAuthCode],
  ["events", Event],
  ["leads", Lead],
];

function assertId(userId) {
  if (!mongoose.isValidObjectId(userId)) {
    const err = new Error("Conta inválida.");
    err.status = 400;
    throw err;
  }
  return String(userId);
}

// Remove campos internos e o id do dono, que o usuário já conhece.
function clean(doc) {
  if (!doc) return doc;
  const { __v, _id, userId, ...rest } = doc;
  return { id: String(_id), ...rest };
}
const cleanAll = (docs) => docs.map(clean);

async function exportAccountData(userId) {
  const id = assertId(userId);
  const user = await User.findById(id).lean();
  if (!user) {
    const err = new Error("Conta não encontrada.");
    err.status = 404;
    throw err;
  }

  const [settings, diary, weights, bodyFat, meals, presets, reviews, conversations, grants, leads, eventCounts] =
    await Promise.all([
      UserSettings.findOne({ userId: id }).lean(),
      DiaryEntry.find({ userId: id }).sort({ date: 1 }).lean(),
      WeightEntry.find({ userId: id }).sort({ date: 1 }).lean(),
      BodyFatEntry.find({ userId: id }).sort({ date: 1 }).lean(),
      SavedMeal.find({ userId: id }).sort({ createdAt: 1 }).lean(),
      FoodPreset.find({ userId: id }).sort({ createdAt: 1 }).lean(),
      WeeklyReview.find({ userId: id }).sort({ weekStartDate: 1 }).lean(),
      AssistantConversation.find({ userId: id }).sort({ updatedAt: 1 }).lean(),
      OAuthToken.find({ userId: id }).sort({ createdAt: 1 }).lean(),
      Lead.find({ userId: id }).sort({ createdAt: 1 }).lean(),
      Event.aggregate([{ $match: { userId: id } }, { $group: { _id: "$name", count: { $sum: 1 } } }]),
    ]);

  const clients = await OAuthClient.find({ clientId: { $in: grants.map((g) => g.clientId) } }).lean();
  const clientNames = Object.fromEntries(clients.map((c) => [c.clientId, c.name]));

  const data = {
    exported_at: new Date().toISOString(),
    version: EXPORT_VERSION,
    account: {
      email: user.email,
      plan: user.plan,
      createdAt: user.createdAt,
      consent: { version: user.consent?.version ?? null, acceptedAt: user.consent?.acceptedAt ?? null },
      onboarding: user.onboarding ?? {},
      goalWeightKg: user.goalWeightKg ?? null,
    },
    settings: settings ? clean(settings) : null,
    diary: cleanAll(diary),
    weights: cleanAll(weights),
    bodyFat: cleanAll(bodyFat),
    savedMeals: cleanAll(meals),
    presets: cleanAll(presets),
    weeklyReviews: cleanAll(reviews),
    assistantConversations: cleanAll(conversations),
    connections: grants.map((g) => ({
      client: clientNames[g.clientId] || "Aplicativo",
      connectedAt: g.createdAt,
      lastUsedAt: g.lastUsedAt,
      revoked: Boolean(g.revokedAt),
    })),
    leads: cleanAll(leads),
    eventCounts: Object.fromEntries(eventCounts.map((e) => [e._id, e.count]).sort()),
  };
  // Garante um objeto simples serializável (ObjectId, Date e Mixed viram JSON puro).
  return JSON.parse(JSON.stringify(data));
}

// Dependentes primeiro e User por último: se algo falhar no meio, a conta ainda existe e o
// usuário pode repetir. Alimentos do catálogo compartilhado ficam, sem a ligação com a conta.
// Usa o driver nativo no catálogo porque createdBy pode não estar no schema (strict o descartaria).
async function deleteAccountData(userId) {
  const id = assertId(userId);
  const counts = {};

  for (const [name, Model] of OWNED) {
    counts[name] = (await Model.deleteMany({ userId: id })).deletedCount;
  }

  const owned = { $or: [{ proposedBy: id }, { createdBy: id }] };
  const anonymised = await FoodItem.collection.updateMany(owned, { $unset: { proposedBy: "", createdBy: "" } });
  counts.foodItemsAnonymised = anonymised.modifiedCount;

  counts.user = (await User.deleteOne({ _id: id })).deletedCount;
  return counts;
}

module.exports = { exportAccountData, deleteAccountData };
