// Conversão de produtos do Open Food Facts (ODbL) para o formato de FoodItem.
// Os dados são colaborativos e têm erros: cada produto passa por checagens e é
// descartado com um motivo quando não dá para confiar nele.

const { buildSearchFields } = require("./foodSearch");

const LOWERCASE_WORDS = new Set([
  "de", "da", "do", "das", "dos", "e", "com", "sem", "para", "em", "a", "o",
]);

// Embalagem e peso ("Pacote 350g", "1 L") variam entre EANs do mesmo produto e
// só poluem a lista; os macros já são por 100 g/ml.
const PACKAGE_SIZE =
  /\s*\b(?:(?:pacote|pct|caixa|cx|garrafa|lata|pote|sach[êe]|bandeja|frasco|embalagem|tablete|barra)\s+)?(?:c\/\s*)?\d+(?:[.,]\d+)?\s*(?:g|gr|kg|ml|l|lt|litros?)(?![\p{L}\d])\.?/giu;

function cleanName(raw) {
  let name = String(raw || "")
    .replace(PACKAGE_SIZE, " ")
    .replace(/\s+/g, " ")
    .replace(/^[-–,\s]+|[-–,\s]+$/g, "");

  // Nome todo em maiúsculas ou minúsculas: padroniza para "Titulo Palavras".
  if (name === name.toUpperCase() || name === name.toLowerCase()) {
    name = name
      .toLowerCase()
      .split(" ")
      .map((word, index) =>
        index > 0 && LOWERCASE_WORDS.has(word)
          ? word
          : word.charAt(0).toUpperCase() + word.slice(1),
      )
      .join(" ");
  } else {
    name = name.charAt(0).toUpperCase() + name.slice(1);
  }
  return name;
}

function cleanBrand(raw) {
  const first = String(raw || "").split(",")[0].replace(/\s+/g, " ").trim();
  if (!first) return undefined;
  return first === first.toLowerCase() || first === first.toUpperCase()
    ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase()
    : first;
}

function number(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// Macros por 100 g/ml. A API devolve `nutriments["x_100g"]`; o dump JSONL novo
// traz `nutrition.aggregated_set.nutrients.x.value` (por `per`, 100g se ausente).
// Retorna { values, unit } ou null se o produto só tem dados "preparado".
function readNutrients(product) {
  const aggregated = product.nutrition && product.nutrition.aggregated_set;
  if (aggregated && aggregated.nutrients) {
    if (aggregated.preparation && aggregated.preparation !== "as_sold") return null;
    const nutrients = aggregated.nutrients;
    const per = aggregated.per || (nutrients["energy-kcal"] && nutrients["energy-kcal"].source_per) || "100g";
    if (per !== "100g" && per !== "100ml") return null;
    const value = (key) => number(nutrients[key] && nutrients[key].value);
    return {
      unit: per === "100ml" ? "ml" : "g",
      values: {
        calories: value("energy-kcal"),
        protein: value("proteins"),
        carbs: value("carbohydrates"),
        fat: value("fat"),
      },
    };
  }

  const nutriments = product.nutriments || {};
  const unit = String(product.product_quantity_unit || "").toLowerCase();
  const quantity = String(product.quantity || "").toLowerCase();
  const isLiquid =
    unit === "ml" || unit === "l" || unit === "cl" || /\d\s*(ml|cl|l|lt|litros?)\b/.test(quantity);
  return {
    unit: isLiquid ? "ml" : "g",
    values: {
      calories: number(nutriments["energy-kcal_100g"]),
      protein: number(nutriments.proteins_100g),
      carbs: number(nutriments.carbohydrates_100g),
      fat: number(nutriments.fat_100g),
    },
  };
}

// Retorna { doc } ou { reason }.
function mapProduct(product) {
  const barcode = String(product.code || "").trim();
  if (!/^\d{8,14}$/.test(barcode)) return { reason: "sem_codigo" };

  const name = cleanName(product.product_name_pt || product.product_name);
  if (name.length < 3 || name.length > 150) return { reason: "sem_nome" };

  const nutrients = readNutrients(product);
  if (!nutrients) return { reason: "macros_incompletos" };
  const { calories, protein, carbs, fat } = nutrients.values;
  if ([calories, protein, carbs, fat].some((value) => value === null)) {
    return { reason: "macros_incompletos" };
  }
  if ([calories, protein, carbs, fat].some((value) => value < 0)) {
    return { reason: "macros_negativos" };
  }
  if (calories > 900 || protein > 100 || carbs > 100 || fat > 100) {
    return { reason: "valor_impossivel" };
  }
  if (protein + carbs + fat > 100.5) return { reason: "macros_acima_de_100g" };

  // Calorias declaradas devem bater, com folga, com 4/4/9 kcal por grama
  // (fibra, polióis e álcool explicam parte da diferença).
  const estimated = 4 * protein + 4 * carbs + 9 * fat;
  if (calories > estimated * 1.3 + 30 || calories < estimated * 0.6 - 30) {
    return { reason: "calorias_incoerentes" };
  }

  const brand = cleanBrand(product.brands);
  const doc = {
    name,
    brand,
    barcode,
    calories: Math.round(calories * 10) / 10,
    protein: Math.round(protein * 10) / 10,
    carbs: Math.round(carbs * 10) / 10,
    fat: Math.round(fat * 10) / 10,
    portion: 100,
    unit: nutrients.unit,
    source: "off",
    popularity: Math.max(0, Math.round(number(product.unique_scans_n) || 0)),
  };
  return { doc: { ...doc, ...buildSearchFields(doc) } };
}

module.exports = { mapProduct, cleanName };
