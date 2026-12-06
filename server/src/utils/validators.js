// Limites de domínio compartilhados pelas rotas REST (a SPA) para itens do diário e metas.
// O MCP tem os próprios limites (assistant/*), mais estreitos; aqui o objetivo é nunca gravar
// valores não finitos, negativos ou absurdos, qualquer que seja o canal.

const { z } = require("zod");
const { safetyFloor } = require("./targetPlan");

const MEAL_VALUES = ["breakfast", "lunch", "snack", "dinner", "supper", "other"];
const MIN_ADULT_AGE = 18;
const ABSOLUTE_FLOOR_KCAL = 1200; // piso por dia sem saber o sexo
const MAX_DAILY_KCAL = 6000;

const finite = (min, max) => z.number().finite().min(min).max(max);

// Item do diário (kcal e macros TOTAIS do item).
const itemLabel = z.string().trim().min(1).max(120);
const itemUnit = z.string().trim().min(1).max(40);
const itemQty = z.number().finite().positive().max(100000);
const itemMeal = z.enum(MEAL_VALUES);
const itemMacros = z.object({
  kcal: finite(0, 20000),
  protein_g: finite(0, 2000),
  carbs_g: finite(0, 2000),
  fat_g: finite(0, 2000),
  alcohol_g: finite(0, 500).optional(), // opcional; 7 kcal/g, já incluído em kcal
});

// Meta semanal: kcal da semana (fixed_kcal) ou macros por DIA (daily_macros).
const dailyMacros = z.object({
  protein_g: finite(0, 1000),
  carbs_g: finite(0, 2000),
  fat_g: finite(0, 1000),
});

const targetProfile = z.object({
  goal: z.enum(["lose", "maintain", "gain"]),
  pace: z.enum(["gentle", "moderate", "fast"]).optional(),
  gender: z.enum(["female", "male"]),
  age: z.number().finite().min(MIN_ADULT_AGE, "O MacroWeek é para maiores de 18 anos.").max(100),
  weight: finite(30, 300),
  height: finite(120, 230),
  bodyFatPct: finite(3, 60).optional(),
  activity: finite(1.2, 1.9),
});

const targetSchema = z
  .object({
    strategy: z.enum(["fixed_kcal", "daily_macros"]).optional(),
    kcal: finite(0, MAX_DAILY_KCAL * 7).optional(),
    macros: dailyMacros.optional(),
    profile: targetProfile.optional(),
  })
  .superRefine((payload, ctx) => {
    const strategy = payload.strategy || "fixed_kcal";
    let weeklyKcal;
    if (strategy === "fixed_kcal") {
      if (payload.kcal === undefined) {
        ctx.addIssue({ code: "custom", path: ["kcal"], message: "Informe a meta de kcal da semana." });
        return;
      }
      weeklyKcal = payload.kcal;
    } else {
      if (!payload.macros) {
        ctx.addIssue({ code: "custom", path: ["macros"], message: "Informe os macros diários." });
        return;
      }
      const { protein_g: p, carbs_g: c, fat_g: f } = payload.macros;
      weeklyKcal = (p * 4 + c * 4 + f * 9) * 7;
    }
    // Piso de segurança igual ao do MCP: por sexo quando o perfil vem junto, senão o mínimo absoluto.
    const floorDaily = payload.profile ? safetyFloor(payload.profile.gender) : ABSOLUTE_FLOOR_KCAL;
    if (weeklyKcal < floorDaily * 7) {
      ctx.addIssue({
        code: "custom",
        path: [strategy === "fixed_kcal" ? "kcal" : "macros"],
        message: `Meta abaixo do mínimo de segurança (${floorDaily} kcal por dia). Procure um profissional de saúde antes de ir abaixo disso.`,
      });
    }
    if (weeklyKcal > MAX_DAILY_KCAL * 7) {
      ctx.addIssue({ code: "custom", path: ["kcal"], message: `Meta acima do máximo aceito (${MAX_DAILY_KCAL} kcal por dia).` });
    }
  });

module.exports = { targetProfile, itemLabel, itemUnit, itemQty, itemMeal, itemMacros, targetSchema, MEAL_VALUES, MIN_ADULT_AGE, finite };
