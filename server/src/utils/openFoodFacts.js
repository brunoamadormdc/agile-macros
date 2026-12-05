// Conversão de produtos do Open Food Facts (ODbL) para o formato de FoodItem.
// Os dados são colaborativos e têm erros: cada produto passa por checagens e é
// descartado com um motivo quando não dá para confiar nele.

const { buildSearchFields } = require("./foodSearch");
const { checkMacros } = require("./macroChecks");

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

// Medidas caseiras a partir da porção declarada na embalagem. `serving_quantity`
// traz a porção em g/ml; `serving_size` é o texto livre ("30 g (3 biscoitos)",
// "2 fatias (50 g)"). Sempre gera "porção"; com contagem, gera também a unidade
// ("biscoito" = porção / 3).
// Nomes de medida aceitos (singular). Termos em inglês/espanhol viram o
// equivalente em português; qualquer outra palavra é ignorada.
const MEASURE_NAMES = new Map(
  Object.entries({
    unidade: "unidade", unidad: "unidade", unit: "unidade", fatia: "fatia", slice: "fatia",
    rodela: "rodela", pedaço: "pedaço", pedaco: "pedaço", piece: "pedaço", pcs: "pedaço",
    biscoito: "biscoito", bolacha: "biscoito", biscuit: "biscoito", cookie: "biscoito",
    cracker: "biscoito", torrada: "torrada", pão: "pão", barra: "barra", bar: "barra",
    bala: "bala", tablete: "tablete", sachê: "sachê", sache: "sachê", sachet: "sachê",
    lata: "lata", garrafa: "garrafa", pote: "pote", copo: "copo", xícara: "xícara",
    xicara: "xícara", cup: "xícara", taza: "xícara", colher: "colher", tbsp: "colher de sopa",
    tablespoon: "colher de sopa", tsp: "colher de chá", teaspoon: "colher de chá",
    scoop: "dosador", dosador: "dosador", cápsula: "cápsula", capsula: "cápsula",
    comprimido: "comprimido", ovo: "ovo", dente: "dente", pitada: "pitada",
  }),
);

function singularize(word) {
  if (word.endsWith("ões")) return `${word.slice(0, -3)}ão`;
  if (word.endsWith("ães")) return `${word.slice(0, -3)}ão`;
  if (word.endsWith("res") || word.endsWith("zes")) return word.slice(0, -2);
  if (word.endsWith("ns")) return `${word.slice(0, -2)}m`;
  if (word.endsWith("s") && word.length > 3) return word.slice(0, -1);
  return word;
}

function parseMeasures(product) {
  const text = String(product.serving_size || "").toLowerCase().replace(",", ".");
  let amount = number(product.serving_quantity);
  if (!(amount > 0)) {
    const match = text.match(/(\d+(?:\.\d+)?)\s*(g|gr|kg|ml|l)\b/);
    if (!match) return undefined;
    const value = Number(match[1]);
    amount = match[2] === "kg" || match[2] === "l" ? value * 1000 : value;
  }
  if (!(amount >= 1 && amount <= 500)) return undefined;
  const portion = Math.round(amount * 10) / 10;

  const measures = [{ label: "porção", amount: portion }];
  const home = text.match(/(\d+(?:\.\d+)?)\s+([a-zà-ú]{3,}(?: de [a-zà-ú]{3,})?)/);
  if (home) {
    const count = Number(home[1]);
    const [head, ...rest] = home[2].split(" ");
    const name = MEASURE_NAMES.get(singularize(head)) || MEASURE_NAMES.get(head);
    if (count > 0 && count <= 50 && name) {
      // "colher de sopa" mantém o complemento; os nomes já completos ("colher de chá") não duplicam.
      const label = name.includes(" ") ? name : [name, ...rest].join(" ");
      const each = Math.round((portion / count) * 10) / 10;
      if (each >= 1 && label.length <= 30) {
        if (count === 1) measures[0].label = label;
        else measures.push({ label, amount: each });
      }
    }
  }
  return measures;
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
  const macroProblem = checkMacros({ calories, protein, carbs, fat });
  if (macroProblem) return { reason: macroProblem };

  const brand = cleanBrand(product.brands);
  const measures = parseMeasures(product);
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
    ...(measures && { measures }),
  };
  return { doc: { ...doc, ...buildSearchFields(doc) } };
}

const USER_AGENT = "MacroWeek/1.0 (contato@macroweek.com.br)";
const PRODUCT_FIELDS =
  "code,product_name,product_name_pt,brands,nutriments,nutrition,quantity,product_quantity_unit,unique_scans_n,serving_size,serving_quantity";

// Produto do OFF mundial por código de barras, ou null se não existir.
async function fetchProductByBarcode(barcode) {
  const response = await fetch(
    `https://world.openfoodfacts.org/api/v2/product/${barcode}?fields=${PRODUCT_FIELDS}`,
    { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(8000) },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Open Food Facts respondeu ${response.status}`);
  const data = await response.json();
  return data.status === 1 && data.product ? data.product : null;
}

module.exports = { mapProduct, cleanName, cleanBrand, fetchProductByBarcode };
