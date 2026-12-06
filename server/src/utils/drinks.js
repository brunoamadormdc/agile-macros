// Bebidas alcoólicas: bebida + quantidade → ml, gramas de álcool e kcal.
// Álcool: densidade 0,789 g/ml e 7 kcal/g. As demais kcal vêm dos carboidratos (4 kcal/g).

const ALCOHOL_DENSITY = 0.789;
const ALCOHOL_KCAL_PER_G = 7;
const DEFAULT_CARBS_PER_100ML = 3; // cerveja comum; light/zero: informe o valor do rótulo

const round1 = (value) => Math.round(value * 10) / 10;

// drink: { label?, quantity, volume_ml, abv_pct, carbs_g_per_100ml? }
function drinkNutrition(drink) {
  const ml = drink.quantity * drink.volume_ml;
  const alcoholG = (ml * drink.abv_pct * ALCOHOL_DENSITY) / 100;
  const carbsG = (ml * (drink.carbs_g_per_100ml ?? DEFAULT_CARBS_PER_100ML)) / 100;
  const alcoholKcal = alcoholG * ALCOHOL_KCAL_PER_G;
  const otherKcal = carbsG * 4;
  return { ml, alcoholG, carbsG, alcoholKcal, otherKcal, kcal: alcoholKcal + otherKcal };
}

// Item estimado no formato de create_draft (as kcal batem com 4·C + 7·álcool por construção).
function drinkToItem(drink, meal) {
  const n = drinkNutrition(drink);
  return {
    meal,
    label: `${drink.label || "Bebida alcoólica"} (${drink.quantity}× ${drink.volume_ml} ml, ${drink.abv_pct}%)`,
    quantity: Math.round(n.ml),
    unit: "ml",
    kcal: round1(n.kcal),
    protein_g: 0,
    carbs_g: round1(n.carbsG),
    fat_g: 0,
    alcohol_g: round1(n.alcoholG),
  };
}

function drinksSummary(drinks) {
  const lines = drinks.map((drink) => {
    const n = drinkNutrition(drink);
    return {
      label: drink.label || "Bebida alcoólica",
      quantity: drink.quantity,
      volume_ml: drink.volume_ml,
      abv_pct: drink.abv_pct,
      total_ml: Math.round(n.ml),
      alcohol_g: round1(n.alcoholG),
      alcohol_kcal: round1(n.alcoholKcal),
      other_kcal: round1(n.otherKcal),
      kcal: round1(n.kcal),
      carbs_g_per_100ml_used: drink.carbs_g_per_100ml ?? DEFAULT_CARBS_PER_100ML,
    };
  });
  const sum = (key) => round1(lines.reduce((total, line) => total + line[key], 0));
  return { lines, kcal: sum("kcal"), alcohol_g: sum("alcohol_g"), alcohol_kcal: sum("alcohol_kcal") };
}

const DRINK_SCHEMA_PROPS = {
  label: { type: "string", description: "Ex.: Amstel Ultra." },
  quantity: { type: "number", description: "Quantas unidades (ex.: 8 latas)." },
  volume_ml: { type: "number", description: "Volume de cada unidade em ml (lata 350, long neck 330, garrafa 600)." },
  abv_pct: { type: "number", description: "Teor alcoólico em % (ex.: 3.5 ou 4)." },
  carbs_g_per_100ml: { type: "number", description: "Carboidrato do rótulo por 100 ml (padrão 3, de cerveja comum; light/zero tem menos)." },
};

module.exports = { drinkNutrition, drinkToItem, drinksSummary, DRINK_SCHEMA_PROPS, ALCOHOL_DENSITY };
