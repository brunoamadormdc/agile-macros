// Produto por código de barras: primeiro o catálogo; se não houver, o Open Food
// Facts (e o que for confiável entra no catálogo).
const FoodItem = require("../models/FoodItem");
const { mapProduct, fetchProductByBarcode } = require("./openFoodFacts");
const { visibleFoodFilter } = require("./foodSearch");

const FOOD_PUBLIC_FIELDS = "name brand barcode unit calories protein carbs fat portion source measures";

// Devolve { food, origin, reason }; `food` é null quando não há dado confiável.
// Só vale item visível para `userId` (confiável, aprovado ou do próprio usuário): um item criado
// por outra pessoa não "reserva" o código nem é servido como se fosse dado do produto.
async function findFoodByBarcode(barcode, userId) {
  let food = await FoodItem.findOne({ barcode, ...visibleFoodFilter(userId) }).select(FOOD_PUBLIC_FIELDS).lean();
  let origin = "catalog";
  let reason = null;

  if (!food) {
    const product = await fetchProductByBarcode(barcode).catch((error) => {
      console.error("Barcode lookup failed", error.message);
      const err = new Error("Não foi possível consultar o produto agora.");
      err.status = 502;
      throw err;
    });
    const mapped = product ? mapProduct({ ...product, code: barcode }) : null;
    if (mapped && mapped.doc) {
      // Dado do Open Food Facts substitui item não revisado de usuário que ocupava o código.
      const taken = await FoodItem.findOne({ barcode }).select("source review").lean();
      if (taken && taken.review === "rejected") {
        return { food: null, origin, reason: "nao_encontrado" };
      }
      food = await FoodItem.findOneAndUpdate(
        { barcode },
        { $set: mapped.doc, $unset: { createdBy: 1, proposedBy: 1, review: 1, basis: 1 } },
        { upsert: true, new: true, lean: true, projection: FOOD_PUBLIC_FIELDS },
      );
      origin = "off";
    } else {
      reason = product ? "sem_dados_nutricionais" : "nao_encontrado";
    }
  }
  return { food, origin, reason };
}

module.exports = { findFoodByBarcode, FOOD_PUBLIC_FIELDS };
