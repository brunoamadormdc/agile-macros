// Catálogo de alimentos: como alimentos criados por usuários entram.
//
// TACO e Open Food Facts são confiáveis. Alimentos criados por usuários (`manual`, `label`) e
// propostos por IA (`ai_mcp`) só aparecem para OS DEMAIS depois de aprovados no /admin; o autor
// os vê sempre (ver `visibleFoodFilter` em foodSearch.js). Isso fecha dois riscos: texto de
// instrução plantado no catálogo (prompt injection no LLM de outras pessoas) e dados falsos de
// calorias/código de barras servidos a todos.

const FoodItem = require("../models/FoodItem");
const { buildSearchFields, USER_SOURCES, visibleFoodFilter } = require("./foodSearch");

// Nome sem e-mail, link, telefone ou texto de pessoa: vira dado público da base.
const PERSONAL = /@|https?:|www\.|\.com\b|\d{7,}|\d{3}[\s.-]\d{3}/i;
// Instrução disfarçada de nome: fora da base, onde um LLM a leria.
const INSTRUCTION_LIKE = /\b(ignor[ae]r?|desconsidere|esque[çc]a|disregard|system prompt|instru[çc][õo]es|instructions?|chame (a )?(ferramenta|fun[çc][ãa]o)|call (the )?tool)\b/i;

const MAX_NAME = 80;
const MAX_BRAND = 60;

const isUserCreated = (food) => USER_SOURCES.includes(food.source) && food.review !== "approved";

// Nome/marca de alimento criado por usuário: tamanho, sem dados pessoais nem texto de instrução.
function validUserFoodText(name, brand) {
  const text = `${name} ${brand || ""}`;
  return (
    name.length >= 3 &&
    name.length <= MAX_NAME &&
    (!brand || brand.length <= MAX_BRAND) &&
    !PERSONAL.test(text) &&
    !INSTRUCTION_LIKE.test(text)
  );
}

function conflict(message) {
  return Object.assign(new Error(message), { status: 409 });
}

// Grava o alimento de um usuário (pendente de revisão, ligado ao autor). Com código de barras:
// item confiável ou aprovado vence e é devolvido; item de outro usuário ainda não aprovado é
// substituído pelo novo (ninguém "reserva" um código de barras); rejeitado continua rejeitado.
// Devolve { food (documento), created }.
async function saveUserFood(doc, userId) {
  const fields = {
    ...doc,
    createdBy: String(userId),
    review: "pending",
    ...buildSearchFields({ name: doc.name, brand: doc.brand }),
  };
  if (!doc.barcode) return { food: await FoodItem.create(fields), created: true };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const existing = await FoodItem.findOne({ barcode: doc.barcode }).lean();
    if (!existing) {
      try {
        return { food: await FoodItem.create(fields), created: true };
      } catch (error) {
        if (error.code !== 11000) throw error;
        continue; // outra requisição criou no meio: relê
      }
    }
    if (existing.review === "rejected") throw conflict("Este código de barras já foi proposto e rejeitado na revisão.");
    if (!isUserCreated(existing)) return { food: existing, created: false };
    const unset = {};
    for (const key of ["proposedBy", "basis", "measures"]) if (fields[key] === undefined) unset[key] = 1;
    const replaced = await FoodItem.findOneAndUpdate(
      { _id: existing._id },
      { $set: fields, ...(Object.keys(unset).length && { $unset: unset }) },
      { new: true },
    );
    return { food: replaced, created: true };
  }
  throw conflict("Não foi possível gravar o alimento agora. Tente de novo.");
}

module.exports = { PERSONAL, INSTRUCTION_LIKE, MAX_NAME, MAX_BRAND, isUserCreated, validUserFoodText, saveUserFood, visibleFoodFilter };
