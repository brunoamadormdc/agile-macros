// Alimentos recentes e frequentes do diário do usuário (últimos 60 dias).
const DiaryEntry = require("../models/DiaryEntry");

async function getRecentFoods(userId) {
  const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const foods = await DiaryEntry.aggregate([
    { $match: { userId, date: { $gte: since } } },
    { $unwind: "$items" },
    { $sort: { date: -1 } },
    {
      $group: {
        _id: { $toLower: "$items.label" },
        label: { $first: "$items.label" },
        qty: { $first: "$items.qty" },
        unit: { $first: "$items.unit" },
        kcal: { $first: "$items.kcal" },
        protein_g: { $first: "$items.protein_g" },
        carbs_g: { $first: "$items.carbs_g" },
        fat_g: { $first: "$items.fat_g" },
        alcohol_g: { $first: "$items.alcohol_g" },
        count: { $sum: 1 },
        lastDate: { $first: "$date" },
      },
    },
    { $project: { _id: 0 } },
    { $sort: { lastDate: -1, count: -1 } },
    { $limit: 200 },
  ]);

  const recent = foods.slice(0, 10);
  const frequent = foods
    .filter((food) => food.count >= 2)
    .sort((a, b) => b.count - a.count || (a.lastDate < b.lastDate ? 1 : -1))
    .slice(0, 10);
  return { recent, frequent };
}

module.exports = { getRecentFoods };
