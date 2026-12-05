// Produto por código de barras: primeiro o catálogo; se não houver, o Open Food
// Facts (e o que for confiável entra no catálogo).
const FoodItem = require("../models/FoodItem");
const { mapProduct, fetchProductByBarcode } = require("./openFoodFacts");

const FOOD_PUBLIC_FIELDS = "name brand barcode unit calories protein carbs fat portion source measures";

// Devolve { food, origin, reason }; `food` é null quando não há dado confiável.
async function findFoodByBarcode(barcode) {
  let food = await FoodItem.findOne({ barcode }).select(FOOD_PUBLIC_FIELDS).lean();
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
      food = await FoodItem.findOneAndUpdate(
        { barcode },
        { $set: mapped.doc },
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
