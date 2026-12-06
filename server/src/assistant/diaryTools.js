// Ferramentas de repetição e leitura rápida do diário para o MCP: copiar dias,
// alimentos recentes e código de barras. Gravação sempre por rascunho (confirm_draft).

const { z } = require("zod");
const { listDateRange, isValidISODate } = require("../utils/dates");
const { getRecentFoods } = require("../utils/recentFoods");
const { findFoodByBarcode } = require("../utils/barcode");
const { track } = require("../utils/analytics");
const { ToolError, MEALS, createCopyDraft } = require("./drafts");

const dateSchema = z.string().refine(isValidISODate, "data inválida (use YYYY-MM-DD, entre 2000 e um ano à frente)");
const round1 = (value) => Math.round(value * 10) / 10;

function parse(schema, args) {
  const result = schema.safeParse(args);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ToolError(`Argumento inválido (${issue.path.join(".") || "raiz"}): ${issue.message}`);
  }
  return result.data;
}

const copyDaysSchema = z.object({
  source_date: dateSchema,
  target_dates: z.array(dateSchema).max(14).optional(),
  start_date: dateSchema.optional(),
  end_date: dateSchema.optional(),
  meals: z.array(z.enum(MEALS)).max(6).optional(),
  indices: z.array(z.number().int().min(0)).max(60).optional(),
  replace: z.boolean().optional(),
});

async function copyDays(ctx, rawArgs) {
  const args = parse(copyDaysSchema, rawArgs);
  let targets = args.target_dates || [];
  if (args.start_date || args.end_date) {
    if (!args.start_date || !args.end_date) throw new ToolError("Informe start_date e end_date juntos.");
    if (args.end_date < args.start_date) throw new ToolError("end_date vem antes de start_date.");
    targets = [...targets, ...listDateRange(args.start_date, args.end_date, 14)];
  }
  if (!targets.length) throw new ToolError("Informe target_dates ou start_date e end_date.");
  return createCopyDraft(ctx, {
    sourceDate: args.source_date,
    targetDates: targets,
    meals: args.meals,
    indices: args.indices,
    replace: args.replace === true,
  });
}

async function recentFoods(ctx) {
  const { recent, frequent } = await getRecentFoods(ctx.userId);
  // Já no formato de item de create_draft (sem meal): valores do próprio histórico do usuário.
  const draftItem = (food) => ({
    label: food.label,
    quantity: food.qty,
    unit: food.unit,
    kcal: round1(food.kcal),
    protein_g: round1(food.protein_g),
    carbs_g: round1(food.carbs_g),
    fat_g: round1(food.fat_g),
    ...(food.alcohol_g > 0 && { alcohol_g: round1(food.alcohol_g) }),
  });
  const view = (food) => ({ ...draftItem(food), times_logged: food.count, last_date: food.lastDate });
  return {
    recent: recent.map(view),
    frequent: frequent.map(view),
    how_to_use:
      "Para repetir um alimento, use create_draft com item { meal, label, quantity, unit, kcal, protein_g, carbs_g, fat_g, alcohol_g (se houver) } copiando esses campos. Para repetir um dia inteiro ou uma refeição use copy_days.",
  };
}

async function lookupBarcode(ctx, rawArgs) {
  const { code } = parse(z.object({ code: z.string().regex(/^\d{8,14}$/, "o código de barras tem de 8 a 14 dígitos") }), rawArgs);
  let result;
  try {
    result = await findFoodByBarcode(code, ctx.userId);
  } catch (error) {
    if (error.status === 502) throw new ToolError("Não foi possível consultar o produto agora. Tente de novo em instantes ou leia os valores do rótulo.");
    throw error;
  }
  const { food, origin, reason } = result;
  track(null, "barcode_scan", { userId: ctx.userId, props: { found: Boolean(food), origin, reason, channel: "mcp" } });
  if (!food) {
    return {
      found: false,
      reason,
      message:
        reason === "sem_dados_nutricionais"
          ? "Produto encontrado, mas sem informações nutricionais confiáveis."
          : "Produto não encontrado na base.",
      next: "Peça uma foto do rótulo nutricional (ou os valores), leia por 100 g/ml e use propose_food com o barcode. Veja get_guide topic=barcode_and_label.",
    };
  }
  const { foodView } = require("./tools");
  return { found: true, origin, food: foodView(food), next: "Use este food_id em create_draft com quantity e unit (g, ml ou uma das medidas)." };
}

const DATE_PROP = { type: "string", description: "Data no formato YYYY-MM-DD." };
const MEAL_ENUM = { type: "string", enum: MEALS };

const definitions = [
  {
    name: "copy_days",
    description:
      "Copia itens de um dia (source_date) para outros dias, para repetir o dia, uma refeição ou itens específicos (indices de get_day). Destinos: target_dates e/ou start_date+end_date (até 14 dias, passados ou futuros). Por padrão ADICIONA aos dias de destino; com replace=true o que o destino já tinha (só das refeições copiadas, se meals for informado) sai no mesmo rascunho. Cria um RASCUNHO com o efeito por dia e a lista do que sai; só grava com confirm_draft depois da confirmação explícita do usuário.",
    parameters: {
      type: "object",
      properties: {
        source_date: { ...DATE_PROP, description: "Dia de origem (precisa ter itens)." },
        target_dates: { type: "array", items: DATE_PROP, maxItems: 14 },
        start_date: { ...DATE_PROP, description: "Início do intervalo de destino." },
        end_date: { ...DATE_PROP, description: "Fim do intervalo de destino." },
        meals: { type: "array", items: MEAL_ENUM, description: "Copiar só estas refeições." },
        indices: { type: "array", items: { type: "integer", minimum: 0 }, description: "Copiar só estes itens (índices de get_day)." },
        replace: { type: "boolean", description: "Substituir o que os dias de destino já têm (padrão: adicionar)." },
      },
      required: ["source_date"],
    },
  },
  {
    name: "recent_foods",
    description:
      "Alimentos que o usuário registrou nos últimos 60 dias: os mais recentes e os mais frequentes, com a última quantidade e os valores nutricionais. Use para o 'o de sempre', para repetir um alimento ou sugerir o que ele costuma comer.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "lookup_barcode",
    description:
      "Busca um produto pelo código de barras (8 a 14 dígitos, ex.: lido da embalagem ou da foto): primeiro na base, depois no Open Food Facts. Devolve food_id e valores por 100 g/ml para usar em create_draft. Se não houver dado confiável, siga o fluxo de rótulo (propose_food com barcode).",
    parameters: { type: "object", properties: { code: { type: "string", description: "Somente dígitos." } }, required: ["code"] },
  },
];

const handlers = {
  copy_days: (ctx, args) => copyDays(ctx, args),
  recent_foods: (ctx) => recentFoods(ctx),
  lookup_barcode: (ctx, args) => lookupBarcode(ctx, args),
};

module.exports = { definitions, handlers };
