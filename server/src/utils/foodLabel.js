// Leitura de tabela nutricional por foto (OpenAI, visão). O resultado é só uma
// proposta: o usuário confere e confirma antes de virar alimento do catálogo.

const env = require("../config/env");
const { checkMacros } = require("./macroChecks");
const { cleanName, cleanBrand } = require("./openFoodFacts");

const IMAGE_PATTERN = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_CHARS = 6_000_000;

const NUMBER_OR_NULL = { type: ["number", "null"] };
const nutrientProps = {
  calories: NUMBER_OR_NULL,
  protein: NUMBER_OR_NULL,
  carbs: NUMBER_OR_NULL,
  fat: NUMBER_OR_NULL,
};
const NUTRIENT_KEYS = Object.keys(nutrientProps);

// A tabela costuma ter uma coluna de 100 g/ml e outra da porção. O modelo
// devolve cada coluna separada; o código escolhe e confere uma contra a outra.
const LABEL_SCHEMA = {
  name: "food_label",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["readable", "name", "brand", "unit", "per_100", "per_serving"],
    properties: {
      readable: { type: "boolean" },
      name: { type: "string" },
      brand: { type: ["string", "null"] },
      // g para sólidos, ml para líquidos.
      unit: { type: "string", enum: ["g", "ml"] },
      // Coluna "100 g"/"100 ml"; null se a tabela não tiver.
      per_100: {
        type: ["object", "null"],
        additionalProperties: false,
        required: NUTRIENT_KEYS,
        properties: nutrientProps,
      },
      // Coluna da porção; null se a tabela não tiver.
      per_serving: {
        type: ["object", "null"],
        additionalProperties: false,
        required: ["size", ...NUTRIENT_KEYS],
        properties: { size: NUMBER_OR_NULL, ...nutrientProps },
      },
    },
  },
};

const INSTRUCTIONS =
  "Você lê a tabela de 'Informação Nutricional' de rótulos de alimentos brasileiros. " +
  "Copie os números impressos, sem estimar nem completar. A tabela costuma ter uma coluna " +
  "de 100 g (ou 100 ml) e outra da porção (ex.: 30 g). Preencha 'per_100' só com a coluna " +
  "de 100 g/ml e 'per_serving' só com a coluna da porção (size = tamanho da porção em g/ml). " +
  "Se uma das colunas não existir, use null nela. Nunca coloque números da porção em 'per_100'. " +
  "'calories' é o valor energético em kcal (nunca kJ), 'protein' são proteínas, 'carbs' " +
  "carboidratos totais e 'fat' gorduras totais, em gramas. Se a imagem não mostrar uma tabela " +
  "nutricional legível, devolva readable=false. 'name' é o nome do produto sem a marca (ex.: " +
  "'Biscoito Maizena') e 'brand' é o fabricante; se o nome não aparecer na imagem, deixe 'name' vazio.";

class LabelError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function assertImage(image) {
  if (typeof image !== "string" || image.length > MAX_IMAGE_CHARS || !IMAGE_PATTERN.test(image)) {
    throw new LabelError("Imagem inválida. Envie uma foto JPEG, PNG ou WebP.", 400);
  }
}

async function callModel(image) {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.openaiApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.labelModel,
      max_completion_tokens: 400,
      response_format: { type: "json_schema", json_schema: LABEL_SCHEMA },
      messages: [
        { role: "system", content: INSTRUCTIONS },
        {
          role: "user",
          content: [
            { type: "text", text: "Leia a tabela nutricional desta embalagem." },
            { type: "image_url", image_url: { url: image, detail: "high" } },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    console.error("OpenAI label scan failed with status", response.status);
    throw new LabelError("Não foi possível ler o rótulo agora. Tente novamente.", 502);
  }
  const data = await response.json();
  try {
    return JSON.parse(data.choices[0].message.content);
  } catch {
    throw new LabelError("Não foi possível ler o rótulo agora. Tente novamente.", 502);
  }
}

const round1 = (value) => Math.round(value * 10) / 10;

// Converte o que foi lido para macros por 100 g/ml e valida a coerência. Com as
// duas colunas, elas precisam concordar; senão a leitura é recusada, porque um
// número de porção no lugar do de 100 g passaria despercebido.
function normalizeLabel(read) {
  const unreadable = new LabelError(
    "Não consegui ler a tabela nutricional com segurança. Tente outra foto, bem focada e com boa luz.",
    422,
  );
  if (!read.readable) throw unreadable;

  const complete = (column) => column && NUTRIENT_KEYS.every((key) => typeof column[key] === "number");
  const direct = complete(read.per_100) ? read.per_100 : null;
  const serving =
    complete(read.per_serving) && read.per_serving.size > 0 ? read.per_serving : null;
  const scaled = serving
    ? Object.fromEntries(
        NUTRIENT_KEYS.map((key) => [key, (serving[key] * 100) / serving.size]),
      )
    : null;

  if (direct && scaled) {
    // Colunas arredondadas na embalagem: aceita até ~15% (ou 1 g) de diferença.
    const agrees = (a, b, tolerance) => Math.abs(a - b) <= Math.max(tolerance, Math.abs(b) * 0.15);
    if (!agrees(direct.calories, scaled.calories, 15)) throw unreadable;
  }

  const chosen = direct || scaled;
  if (!chosen) throw unreadable;

  const macros = Object.fromEntries(NUTRIENT_KEYS.map((key) => [key, round1(chosen[key])]));
  if (checkMacros(macros)) throw unreadable;

  const name = cleanName(read.name);
  return {
    name: name.length >= 3 ? name : "",
    brand: cleanBrand(read.brand),
    unit: read.unit,
    ...macros,
  };
}

// Pré-requisitos checados antes de gastar cota do usuário.
function assertLabelRequest(image) {
  if (!env.openaiApiKey) {
    throw new LabelError("Leitura de rótulo indisponível no momento.", 503);
  }
  assertImage(image);
}

async function readFoodLabel(image) {
  return normalizeLabel(await callModel(image));
}

module.exports = { assertLabelRequest, readFoodLabel, normalizeLabel, LabelError };
