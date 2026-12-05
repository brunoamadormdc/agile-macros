// Conta, onboarding, meta e peso para o MCP. Mesmas regras da SPA: a meta é
// calculada no servidor (utils/targetPlan.js, espelho de web/src/utils/tdee.js) e
// nada que mude meta ou perfil grava sem confirmação explícita (`confirm: true`).

const { z } = require("zod");
const User = require("../models/User");
const UserSettings = require("../models/UserSettings");
const WeightEntry = require("../models/WeightEntry");
const DiaryEntry = require("../models/DiaryEntry");
const env = require("../config/env");
const { track } = require("../utils/analytics");
const { getOnboardingState } = require("../utils/onboarding");
const { buildTargetFields } = require("../utils/targets");
const { shiftISODate } = require("../utils/dates");
const { ACTIVITY_LEVELS, BODY_FAT_REFERENCE, PACES, calculatePlan, paceOptions, safetyFloor } = require("../utils/targetPlan");
const { ToolError } = require("./drafts");
const { loadWeek, nowInBrazil } = require("./weekPlan");

const round1 = (value) => Math.round(value * 10) / 10;
const round0 = (value) => Math.round(value);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const KCAL_PER_KG = 7700;
const MIN_ADULT_AGE = 18;
const MAX_DAILY_KCAL = 6000;

function parse(schema, args) {
  const result = schema.safeParse(args);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ToolError(`Argumento inválido (${issue.path.join(".") || "raiz"}): ${issue.message}`);
  }
  return result.data;
}

const bmiOf = (weightKg, heightCm) => weightKg / (heightCm / 100) ** 2;
const weightAtBmi = (bmi, heightCm) => bmi * (heightCm / 100) ** 2;

const activityByKey = Object.fromEntries(ACTIVITY_LEVELS.map((level) => [level.key, level]));
const activityValue = (input) => (typeof input === "string" ? activityByKey[input]?.value : input);

// ---------------------------------------------------------------- conta

async function latestWeight(userId) {
  return WeightEntry.findOne({ userId }).sort({ date: -1 }).select("date weightKg -_id").lean();
}

function targetView(settings) {
  if (!settings) return null;
  const weekly = settings.weeklyTargetKcal;
  return {
    strategy: settings.targetStrategy,
    weekly_kcal: round0(weekly),
    daily_avg_kcal: round0(weekly / 7),
    macros_daily:
      settings.targetStrategy === "daily_macros"
        ? {
            protein_g: round0(settings.weeklyTargetProtein_g / 7),
            carbs_g: round0(settings.weeklyTargetCarbs_g / 7),
            fat_g: round0(settings.weeklyTargetFat_g / 7),
          }
        : null,
    profile_saved: Boolean(settings.profile?.goal),
  };
}

function profileView(profile) {
  if (!profile?.goal) return null;
  return {
    goal: profile.goal,
    pace: profile.pace || null,
    gender: profile.gender,
    age: profile.age,
    weight_kg: profile.weight,
    height_cm: profile.height,
    body_fat_pct: profile.bodyFatPct ?? null,
    activity: profile.activity,
    activity_key: ACTIVITY_LEVELS.find((level) => level.value === profile.activity)?.key || null,
  };
}

// Foto do estado da conta: tudo que o guia precisa para dizer "o que fazer agora".
async function accountState(userId) {
  const today = nowInBrazil().date;
  const [user, settings, onboarding, weight, weightCount, loggedDays, week] = await Promise.all([
    User.findById(userId).lean(),
    UserSettings.findOne({ userId }).lean(),
    getOnboardingStateFor(userId),
    latestWeight(userId),
    WeightEntry.countDocuments({ userId }),
    DiaryEntry.countDocuments({ userId, "items.0": { $exists: true } }),
    loadWeek(userId, today),
  ]);
  if (!user) throw new ToolError("Conta não encontrada.");
  const todayEntry = week.entriesByDate[week.todayDate];
  const weekDays = week.summary.days.map((day, index) => ({
    date: day.date,
    logged: Boolean(day.logged),
    kcal: round0(day.kcal),
    is_today: index === week.todayIndex,
    is_future: index > week.todayIndex,
  }));
  return { today, user, settings, onboarding, weight, weightCount, loggedDays, week, todayEntry, weekDays };
}

async function getOnboardingStateFor(userId) {
  const user = await User.findById(userId);
  return getOnboardingState(user);
}

async function getAccount(ctx) {
  const state = await accountState(ctx.userId);
  const { user, settings, onboarding, weight, weightCount, loggedDays, week, weekDays, today } = state;
  const missing = [];
  if (!settings) missing.push("target");
  if (!weightCount) missing.push("weight");
  if (!loggedDays) missing.push("first_diary_entry");
  return {
    today,
    plan: user.plan,
    // O MCP é liberado para todos os planos; o assistente dentro do app é do Plus.
    in_app_assistant_available: user.plan === "plus" || user.plan === "pro",
    onboarding: {
      done: onboarding.done,
      has_target: onboarding.steps.target,
      first_item_logged: onboarding.steps.firstItem,
      days_with_entries: onboarding.steps.loggedDays,
      checklist_dismissed: onboarding.checklistDismissed,
    },
    target: targetView(settings),
    profile: profileView(settings?.profile),
    weight: {
      latest: weight ? { date: weight.date, kg: weight.weightKg } : null,
      goal_kg: user.goalWeightKg ?? null,
      entries: weightCount,
    },
    week: {
      week_start: week.weekStart,
      days: weekDays,
      logged_days: weekDays.filter((day) => day.logged).length,
    },
    missing,
    links: {
      app: env.publicAppUrl,
      calculator: `${env.publicAppUrl}/calculator`,
      plans: `${env.publicAppUrl}/plans`,
      connections: `${env.publicAppUrl}/connections`,
    },
    next: missing.length
      ? "Há etapas pendentes. Chame get_guide para o passo a passo do que fazer agora."
      : "Conta configurada. Chame get_guide se precisar orientar o usuário sobre o próximo passo.",
  };
}

// ---------------------------------------------------------- plan_target

const GENDER_OPTIONS = [
  { value: "female", label: "Feminino" },
  { value: "male", label: "Masculino" },
];
const GOAL_OPTIONS = [
  { value: "lose", label: "Perder peso", hint: "Déficit de calorias" },
  { value: "maintain", label: "Manter o peso", hint: "Calorias de manutenção" },
  { value: "gain", label: "Ganhar massa", hint: "Superávit de calorias" },
];

const targetInputSchema = z.object({
  use_saved_profile: z.boolean().optional(),
  goal: z.enum(["lose", "maintain", "gain"]).optional(),
  gender: z.enum(["female", "male"]).optional(),
  age: z.number().int().min(1).max(110).optional(),
  weight_kg: z.number().min(20).max(400).optional(),
  height_cm: z.number().min(100).max(250).optional(),
  activity: z.union([z.enum(["sedentary", "light", "moderate", "intense", "very_intense"]), z.number()]).optional(),
  body_fat_pct: z.number().min(3).max(60).optional(),
  skip_body_fat: z.boolean().optional(),
});

function questionsFor(input) {
  const questions = [];
  const missingBody = ["gender", "age", "weight_kg", "height_cm"].filter((key) => input[key] === undefined);
  const ask = {
    gender: { id: "gender", question: "Qual é o seu sexo biológico? (usado só na fórmula do gasto de energia)", type: "choice", options: GENDER_OPTIONS },
    age: { id: "age", question: "Quantos anos você tem?", type: "number", unit: "anos", min: MIN_ADULT_AGE, max: 100 },
    weight_kg: { id: "weight_kg", question: "Qual é o seu peso atual?", type: "number", unit: "kg", min: 30, max: 300 },
    height_cm: { id: "height_cm", question: "Qual é a sua altura?", type: "number", unit: "cm", min: 120, max: 230 },
  };
  missingBody.forEach((key) => questions.push(ask[key]));
  if (input.activity === undefined) {
    questions.push({
      id: "activity",
      question: "Qual é o seu nível de atividade física no dia a dia e nos treinos?",
      type: "choice",
      options: ACTIVITY_LEVELS.map(({ key, label, hint }) => ({ value: key, label, hint })),
    });
  }
  if (input.goal === undefined) {
    questions.push({ id: "goal", question: "Qual é o seu objetivo?", type: "choice", options: GOAL_OPTIONS });
  }
  return questions;
}

function paceHint(goal) {
  return (PACES[goal] || []).map(({ value, label, hint }) => ({ value, label, hint }));
}

async function planTarget(ctx, rawArgs) {
  const args = parse(targetInputSchema, rawArgs);
  const input = { ...args };

  // Recalcular com os dados salvos (o peso mais recente registrado substitui o do perfil).
  let savedProfile = null;
  if (args.use_saved_profile) {
    const settings = await UserSettings.findOne({ userId: ctx.userId }).lean();
    savedProfile = settings?.profile?.goal ? settings.profile : null;
    if (!savedProfile) throw new ToolError("Não há perfil salvo. Colete os dados com o usuário (chame plan_target sem use_saved_profile).");
    const weight = await latestWeight(ctx.userId);
    input.goal ??= savedProfile.goal;
    input.gender ??= savedProfile.gender;
    input.age ??= savedProfile.age;
    input.height_cm ??= savedProfile.height;
    input.weight_kg ??= weight?.weightKg ?? savedProfile.weight;
    input.activity ??= savedProfile.activity;
    if (input.body_fat_pct === undefined && savedProfile.bodyFatPct) input.body_fat_pct = savedProfile.bodyFatPct;
  }

  const collected = Object.fromEntries(Object.entries(input).filter(([key, value]) => value !== undefined && key !== "use_saved_profile"));
  const activity = input.activity === undefined ? undefined : activityValue(input.activity);
  if (input.activity !== undefined && !(activity >= 1.2 && activity <= 1.9)) {
    throw new ToolError("activity inválido: use sedentary, light, moderate, intense, very_intense ou um número entre 1,2 e 1,9.");
  }

  // Maioridade: o app não monta plano de emagrecimento ou ganho para menores.
  if (input.age !== undefined && input.age < MIN_ADULT_AGE) {
    return {
      status: "blocked",
      reason: "under_age",
      message:
        "O MacroWeek calcula metas apenas para maiores de 18 anos. Para menores, o acompanhamento deve ser feito com pediatra ou nutricionista. Não crie uma meta calórica e não sugira restrição de calorias.",
    };
  }

  const questions = questionsFor({ ...input, activity: input.activity });
  if (questions.length) {
    return {
      status: "needs_input",
      collected,
      questions,
      how_to_continue:
        "Pergunte ao usuário (de preferência tudo de uma vez, em linguagem natural), depois chame plan_target de novo com os dados já coletados (`collected`) mais as respostas. Não invente valores.",
    };
  }

  // Gordura corporal é opcional: pergunta uma vez, com a tabela de referência.
  if (input.body_fat_pct === undefined && !input.skip_body_fat) {
    return {
      status: "needs_input",
      collected,
      optional: true,
      questions: [
        {
          id: "body_fat_pct",
          question: "Você sabe seu percentual de gordura corporal? É opcional: com ele o cálculo fica mais fiel, principalmente para quem treina ou está magro.",
          type: "number",
          unit: "%",
          min: 3,
          max: 60,
          reference: BODY_FAT_REFERENCE[input.gender],
          if_unknown: "Se não souber, chame plan_target com skip_body_fat=true.",
        },
      ],
      how_to_continue: "Chame plan_target de novo com body_fat_pct ou skip_body_fat=true, mantendo `collected`.",
    };
  }

  const bmi = bmiOf(input.weight_kg, input.height_cm);
  if (input.goal === "lose" && bmi < 18.5) {
    return {
      status: "blocked",
      reason: "bmi_too_low_to_lose",
      bmi: round1(bmi),
      message: `Com IMC ${round1(bmi)} (abaixo de 18,5) o MacroWeek não monta plano de perda de peso. Ofereça manter o peso ou ganhar massa, e recomende acompanhamento profissional. Não dê conselho médico.`,
    };
  }

  const base = {
    goal: input.goal,
    gender: input.gender,
    age: input.age,
    weight: input.weight_kg,
    height: input.height_cm,
    activity,
    bodyFat: input.body_fat_pct ?? null,
  };
  const paces = input.goal === "maintain" ? [null] : paceOptions(base).map((pace) => pace.value);
  // IMC perto do limite inferior: só o ritmo leve.
  const allowed = input.goal === "lose" && bmi < 20 ? paces.filter((pace) => pace === "gentle") : paces;

  const notes = [];
  if (input.goal === "lose" && bmi < 20) notes.push("IMC baixo: só o ritmo leve é oferecido para proteger a massa magra.");
  if (input.goal === "lose" && allowed.length < PACES.lose.length && bmi >= 20) {
    notes.push("Com gordura corporal baixa, só o ritmo leve é oferecido (déficit maior faria perder massa magra).");
  }

  const options = allowed.map((pace) => {
    const plan = calculatePlan({ ...base, pace: pace || undefined });
    const macros = plan.macros;
    const dailyFromMacros = macros.protein_g * 4 + macros.carbs_g * 4 + macros.fat_g * 9;
    const paceInfo = (PACES[input.goal] || []).find((item) => item.value === pace);
    return {
      option_id: pace || "maintain",
      label: paceInfo ? paceInfo.label : "Manutenção",
      hint: paceInfo ? paceInfo.hint : "Calorias de manutenção",
      daily_kcal: plan.target,
      weekly_kcal: round0(plan.target * 7),
      weekly_kcal_if_tracking_macros: round0(dailyFromMacros * 7),
      adjustment_pct: plan.adjustmentPct,
      est_kg_per_week: round1(((plan.target - plan.maintenance) * 7) / KCAL_PER_KG),
      macros_daily: macros,
      notes: plan.notes,
    };
  });
  const reference = calculatePlan({ ...base, pace: allowed[0] || undefined });
  const recommended = input.goal === "maintain" ? "maintain" : allowed.includes("moderate") ? "moderate" : allowed[0];

  return {
    status: "ready",
    profile: {
      goal: input.goal,
      gender: input.gender,
      age: input.age,
      weight_kg: input.weight_kg,
      height_cm: input.height_cm,
      activity: input.activity,
      body_fat_pct: input.body_fat_pct ?? null,
    },
    bmi: round1(bmi),
    method: reference.method === "katch" ? "Katch-McArdle (com gordura corporal)" : "Mifflin-St Jeor",
    bmr_kcal: reference.bmr,
    maintenance_kcal: reference.maintenance,
    pace_choices: input.goal === "maintain" ? [] : paceHint(input.goal).filter((item) => allowed.includes(item.value)),
    options,
    recommended,
    notes,
    note_estimate:
      "É uma estimativa de ponto de partida. O ajuste fino vem de comparar a média semanal de calorias com a variação do peso. 7.700 kcal ≈ 1 kg.",
    next:
      "Mostre as opções (kcal por dia, kcal da semana, macros e variação estimada de peso por semana) e pergunte qual o usuário prefere e se quer acompanhar os macros. Depois chame set_target com os mesmos dados do `profile`, o pace escolhido e track_macros; sem confirm=true ele só mostra a prévia.",
  };
}

// ------------------------------------------------------------ set_target

const setTargetSchema = z.object({
  goal: z.enum(["lose", "maintain", "gain"]).optional(),
  pace: z.enum(["gentle", "moderate", "fast"]).optional(),
  gender: z.enum(["female", "male"]).optional(),
  age: z.number().int().min(1).max(110).optional(),
  weight_kg: z.number().min(20).max(400).optional(),
  height_cm: z.number().min(100).max(250).optional(),
  activity: z.union([z.enum(["sedentary", "light", "moderate", "intense", "very_intense"]), z.number()]).optional(),
  body_fat_pct: z.number().min(3).max(60).optional(),
  track_macros: z.boolean().optional(),
  weekly_kcal: z.number().positive().max(MAX_DAILY_KCAL * 7).optional(),
  daily_macros: z
    .object({ protein_g: z.number().min(0).max(1000), carbs_g: z.number().min(0).max(2000), fat_g: z.number().min(0).max(1000) })
    .optional(),
  confirm: z.boolean().optional(),
});

async function setTarget(ctx, rawArgs) {
  const args = parse(setTargetSchema, rawArgs);
  const current = await UserSettings.findOne({ userId: ctx.userId }).lean();
  const manual = args.weekly_kcal !== undefined || args.daily_macros !== undefined;
  if (args.weekly_kcal !== undefined && args.daily_macros !== undefined) {
    throw new ToolError("Informe weekly_kcal OU daily_macros, não os dois.");
  }

  let payload;
  let profile = null;
  let dailyKcal;
  let floorGender = current?.profile?.gender;

  if (manual) {
    if (args.weekly_kcal !== undefined) {
      payload = { strategy: "fixed_kcal", kcal: args.weekly_kcal };
      dailyKcal = args.weekly_kcal / 7;
    } else {
      const m = args.daily_macros;
      payload = { strategy: "daily_macros", macros: m };
      dailyKcal = m.protein_g * 4 + m.carbs_g * 4 + m.fat_g * 9;
    }
  } else {
    const missing = ["goal", "gender", "age", "weight_kg", "height_cm", "activity"].filter((key) => args[key] === undefined);
    if (missing.length) {
      throw new ToolError(`Faltam dados do perfil: ${missing.join(", ")}. Rode plan_target primeiro e repasse os mesmos dados aqui (ou informe weekly_kcal / daily_macros para meta manual).`);
    }
    if (args.age < MIN_ADULT_AGE) throw new ToolError("Metas só para maiores de 18 anos.");
    const activity = activityValue(args.activity);
    if (!(activity >= 1.2 && activity <= 1.9)) throw new ToolError("activity inválido.");
    if (args.goal === "lose" && bmiOf(args.weight_kg, args.height_cm) < 18.5) {
      throw new ToolError("IMC abaixo de 18,5: não é possível montar meta de perda de peso.");
    }
    const base = { goal: args.goal, gender: args.gender, age: args.age, weight: args.weight_kg, height: args.height_cm, activity, bodyFat: args.body_fat_pct ?? null };
    const allowed = args.goal === "maintain" ? [] : paceOptions(base).map((item) => item.value);
    if (args.goal !== "maintain") {
      if (!args.pace) throw new ToolError(`Informe pace (${allowed.join(", ")}) para o objetivo escolhido.`);
      if (!allowed.includes(args.pace)) throw new ToolError(`pace "${args.pace}" não está disponível para esse perfil. Use: ${allowed.join(", ")}.`);
      if (args.goal === "lose" && bmiOf(args.weight_kg, args.height_cm) < 20 && args.pace !== "gentle") {
        throw new ToolError("Com IMC abaixo de 20 só o ritmo leve (gentle) é permitido.");
      }
    }
    const plan = calculatePlan({ ...base, pace: args.pace });
    profile = {
      goal: args.goal,
      ...(args.goal !== "maintain" && { pace: args.pace }),
      gender: args.gender,
      age: args.age,
      weight: args.weight_kg,
      height: args.height_cm,
      ...(args.body_fat_pct !== undefined && { bodyFatPct: args.body_fat_pct }),
      activity,
    };
    floorGender = args.gender;
    if (args.track_macros === false) {
      payload = { strategy: "fixed_kcal", kcal: plan.target * 7, profile };
      dailyKcal = plan.target;
    } else {
      payload = { strategy: "daily_macros", macros: plan.macros, profile };
      dailyKcal = plan.macros.protein_g * 4 + plan.macros.carbs_g * 4 + plan.macros.fat_g * 9;
    }
  }

  // Piso de segurança também para metas manuais.
  const floor = safetyFloor(floorGender);
  if (dailyKcal < floor) {
    throw new ToolError(`Meta de ${round0(dailyKcal)} kcal/dia está abaixo do mínimo de segurança (${floor} kcal/dia). Não grave metas abaixo disso.`);
  }
  if (dailyKcal > MAX_DAILY_KCAL) throw new ToolError(`Meta acima de ${MAX_DAILY_KCAL} kcal/dia não é aceita.`);

  const fields = buildTargetFields(payload);
  const preview = {
    strategy: fields.targetStrategy,
    weekly_kcal: round0(fields.weeklyTargetKcal),
    daily_avg_kcal: round0(fields.weeklyTargetKcal / 7),
    macros_daily:
      fields.targetStrategy === "daily_macros"
        ? { protein_g: round0(fields.weeklyTargetProtein_g / 7), carbs_g: round0(fields.weeklyTargetCarbs_g / 7), fat_g: round0(fields.weeklyTargetFat_g / 7) }
        : null,
    replaces: targetView(current),
  };

  if (!args.confirm) {
    return {
      status: "needs_confirmation",
      will_save: preview,
      next: "Mostre a meta ao usuário e pergunte se pode salvar. Só depois que ele confirmar de forma explícita, chame set_target de novo com os mesmos dados e confirm=true.",
    };
  }

  const update = { userId: ctx.userId, ...fields };
  if (profile) update.profile = profile;
  await UserSettings.findOneAndUpdate({ userId: ctx.userId }, update, { new: true, upsert: true });
  track(null, "target_set", {
    userId: ctx.userId,
    props: {
      strategy: payload.strategy,
      channel: "mcp",
      ...(profile && { goal: profile.goal, pace: profile.pace || null, withBodyFat: profile.bodyFatPct != null }),
    },
  });

  // Meta definida encerra o fluxo guiado (como na SPA); só a primeira ocorrência conta.
  const user = await User.findById(ctx.userId);
  if (user && !user.onboarding?.completedAt) {
    user.set("onboarding.completedAt", new Date());
    await user.save();
    track(null, "onboarding_completed", { userId: ctx.userId, props: { channel: "mcp" } });
  }

  return {
    status: "saved",
    target: preview,
    next: "Meta salva. Sugira o próximo passo: registrar o peso de hoje (log_weight) e o primeiro dia (create_draft). Chame get_guide para o passo a passo.",
  };
}

// ----------------------------------------------------------------- peso

const logWeightSchema = z.object({ weight_kg: z.number().min(30).max(300), date: dateSchema.optional() });

async function trendFor(userId) {
  const since = shiftISODate(nowInBrazil().date, -90);
  const entries = await WeightEntry.find({ userId, date: { $gte: since } }).sort({ date: 1 }).select("date weightKg -_id").lean();
  return entries;
}

function weightSummary(entries, goalKg) {
  if (!entries.length) return { latest: null };
  const latest = entries[entries.length - 1];
  const at = (days) => {
    const limit = shiftISODate(latest.date, -days);
    return [...entries].reverse().find((entry) => entry.date <= limit) || null;
  };
  const diff = (ref) => (ref ? round1(latest.weightKg - ref.weightKg) : null);
  const first = entries[0];
  return {
    latest: { date: latest.date, kg: latest.weightKg },
    first: entries.length > 1 ? { date: first.date, kg: first.weightKg, change_since_kg: diff(first) } : null,
    change_7d_kg: diff(at(7)),
    change_30d_kg: diff(at(30)),
    goal_kg: goalKg ?? null,
    remaining_to_goal_kg: goalKg != null ? round1(latest.weightKg - goalKg) : null,
  };
}

async function logWeight(ctx, rawArgs) {
  const args = parse(logWeightSchema, rawArgs);
  const today = nowInBrazil().date;
  const date = args.date || today;
  if (date > shiftISODate(today, 1)) throw new ToolError("Não dá para registrar o peso de um dia futuro.");
  const previous = await WeightEntry.findOne({ userId: ctx.userId, date: { $lt: date } }).sort({ date: -1 }).select("date weightKg -_id").lean();
  const kg = round1(args.weight_kg);
  await WeightEntry.findOneAndUpdate({ userId: ctx.userId, date }, { $set: { weightKg: kg } }, { upsert: true, setDefaultsOnInsert: true });
  track(null, "weight_logged", { userId: ctx.userId, props: { channel: "mcp" } });
  const user = await User.findById(ctx.userId).select("goalWeightKg").lean();
  return {
    status: "saved",
    date,
    weight_kg: kg,
    previous: previous ? { date: previous.date, kg: previous.weightKg, diff_kg: round1(kg - previous.weightKg) } : null,
    summary: weightSummary(await trendFor(ctx.userId), user?.goalWeightKg),
    note: "Peso oscila com água e sal: avalie a tendência de semanas, não um dia isolado.",
  };
}

async function getWeightHistory(ctx, rawArgs) {
  const { days } = parse(z.object({ days: z.number().int().min(7).max(730).optional() }), rawArgs);
  const since = shiftISODate(nowInBrazil().date, -(days || 90));
  const [entries, user, settings] = await Promise.all([
    WeightEntry.find({ userId: ctx.userId, date: { $gte: since } }).sort({ date: 1 }).select("date weightKg -_id").lean(),
    User.findById(ctx.userId).select("goalWeightKg").lean(),
    UserSettings.findOne({ userId: ctx.userId }).select("profile.weight profile.height").lean(),
  ]);
  const list = entries.map((entry) => ({ date: entry.date, kg: entry.weightKg }));
  return {
    period_days: days || 90,
    entries: list.length > 60 ? list.slice(-60) : list,
    total_entries: list.length,
    profile_weight_kg: settings?.profile?.weight ?? null,
    ...weightSummary(entries, user?.goalWeightKg),
  };
}

async function deleteWeight(ctx, rawArgs) {
  const { date } = parse(z.object({ date: dateSchema }), rawArgs);
  const result = await WeightEntry.deleteOne({ userId: ctx.userId, date });
  return { status: result.deletedCount ? "deleted" : "not_found", date };
}

async function setWeightGoal(ctx, rawArgs) {
  const { goal_weight_kg: goal } = parse(z.object({ goal_weight_kg: z.number().min(30).max(300).nullable() }), rawArgs);
  if (goal !== null) {
    const settings = await UserSettings.findOne({ userId: ctx.userId }).select("profile.height").lean();
    const height = settings?.profile?.height;
    if (height && bmiOf(goal, height) < 18.5) {
      throw new ToolError(`Esse peso-meta daria IMC abaixo de 18,5 para ${height} cm (mínimo saudável ≈ ${round1(weightAtBmi(18.5, height))} kg). Não grave; converse sobre uma meta mais segura.`);
    }
  }
  const value = goal === null ? null : round1(goal);
  await User.updateOne({ _id: ctx.userId }, { $set: { goalWeightKg: value } });
  const last = await latestWeight(ctx.userId);
  return {
    status: "saved",
    goal_weight_kg: value,
    remaining_kg: value !== null && last ? round1(last.weightKg - value) : null,
  };
}

// ---------------------------------------------------------- definições

const DATE_PROP = { type: "string", description: "Data no formato YYYY-MM-DD." };
const ACTIVITY_PROP = {
  description: "Nível de atividade: sedentary (1,2), light (1,375), moderate (1,55), intense (1,725), very_intense (1,9), ou o número.",
  anyOf: [{ type: "string", enum: ["sedentary", "light", "moderate", "intense", "very_intense"] }, { type: "number", minimum: 1.2, maximum: 1.9 }],
};
const PROFILE_PROPS = {
  goal: { type: "string", enum: ["lose", "maintain", "gain"], description: "lose=perder peso, maintain=manter, gain=ganhar massa." },
  gender: { type: "string", enum: ["female", "male"], description: "Sexo biológico (fórmula do gasto de energia)." },
  age: { type: "integer", description: "Idade em anos (maiores de 18)." },
  weight_kg: { type: "number", description: "Peso atual em kg." },
  height_cm: { type: "number", description: "Altura em cm." },
  activity: ACTIVITY_PROP,
  body_fat_pct: { type: "number", minimum: 3, maximum: 60, description: "Percentual de gordura corporal (opcional)." },
};

const definitions = [
  {
    name: "get_account",
    description:
      "Estado da conta do usuário: plano, onboarding (feito ou não), meta semanal atual, perfil usado no cálculo, peso (último, peso-meta), dias registrados na semana e o que falta configurar (missing). Use ao começar uma conversa nova ou quando precisar saber se a pessoa já tem meta.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "plan_target",
    description:
      "Onboarding: calcula a meta de calorias e macros (a calculadora do app) a partir do perfil. Funciona em etapas: sem dados completos devolve needs_input com as perguntas (sexo, idade, peso, altura, atividade, objetivo; depois, opcional, % de gordura). REPASSE as perguntas ao usuário e chame de novo com `collected` + respostas. Com tudo, devolve as opções de ritmo (leve, moderado, rápido; ou manutenção) com kcal por dia e por semana, macros e variação estimada de peso. Só calcula para maiores de 18 anos; bloqueia perda de peso com IMC < 18,5. Não grava: depois use set_target. use_saved_profile=true recalcula com os dados salvos e o último peso.",
    parameters: {
      type: "object",
      properties: {
        ...PROFILE_PROPS,
        use_saved_profile: { type: "boolean", description: "Recalcular com o perfil salvo (e o último peso registrado)." },
        skip_body_fat: { type: "boolean", description: "O usuário não sabe o % de gordura: seguir sem ele." },
      },
    },
  },
  {
    name: "set_target",
    description:
      "Salva a meta semanal. Sem confirm=true só mostra a PRÉVIA (status needs_confirmation, com a meta atual que seria substituída). Só chame com confirm=true depois que o usuário confirmar de forma explícita. Duas formas: (1) pelo perfil, com os mesmos dados de plan_target + pace (gentle|moderate|fast; omita em maintain) + track_macros (padrão true: acompanha macros; false: só kcal); o servidor recalcula, nunca confie em números do cliente; (2) manual, com weekly_kcal OU daily_macros {protein_g, carbs_g, fat_g} por dia. Recusa metas abaixo do mínimo de segurança (1.200 kcal/dia mulher, 1.500 homem ou perfil desconhecido). Ao salvar pela primeira vez, conclui o onboarding.",
    parameters: {
      type: "object",
      properties: {
        ...PROFILE_PROPS,
        pace: { type: "string", enum: ["gentle", "moderate", "fast"], description: "Ritmo escolhido (não use em maintain)." },
        track_macros: { type: "boolean", description: "Acompanhar macros (padrão true)." },
        weekly_kcal: { type: "number", description: "Meta manual: kcal da semana inteira." },
        daily_macros: {
          type: "object",
          description: "Meta manual por macros diários.",
          properties: { protein_g: { type: "number" }, carbs_g: { type: "number" }, fat_g: { type: "number" } },
          required: ["protein_g", "carbs_g", "fat_g"],
        },
        confirm: { type: "boolean", description: "true só depois da confirmação explícita do usuário." },
      },
    },
  },
  {
    name: "log_weight",
    description:
      "Registra (ou atualiza) o peso de um dia, 30–300 kg, padrão hoje. Grava na hora, é reversível (log_weight de novo na mesma data corrige; delete_weight remove). Devolve a variação desde o registro anterior, 7 e 30 dias e quanto falta para o peso-meta.",
    parameters: {
      type: "object",
      properties: { weight_kg: { type: "number", description: "Peso em kg." }, date: { ...DATE_PROP, description: "Data da pesagem; padrão hoje." } },
      required: ["weight_kg"],
    },
  },
  {
    name: "get_weight_history",
    description: "Histórico de peso (padrão 90 dias): registros, último peso, variação em 7 e 30 dias, peso-meta e quanto falta.",
    parameters: { type: "object", properties: { days: { type: "integer", minimum: 7, maximum: 730 } } },
  },
  {
    name: "delete_weight",
    description: "Remove o registro de peso de uma data (para corrigir um lançamento errado).",
    parameters: { type: "object", properties: { date: DATE_PROP }, required: ["date"] },
  },
  {
    name: "set_weight_goal",
    description:
      "Define o peso-meta (30–300 kg) ou remove (null). Recusa pesos que dariam IMC abaixo de 18,5 para a altura do perfil. Grava na hora; é uma preferência reversível.",
    parameters: { type: "object", properties: { goal_weight_kg: { type: ["number", "null"] } }, required: ["goal_weight_kg"] },
  },
];

const handlers = {
  get_account: (ctx) => getAccount(ctx),
  plan_target: (ctx, args) => planTarget(ctx, args),
  set_target: (ctx, args) => setTarget(ctx, args),
  log_weight: (ctx, args) => logWeight(ctx, args),
  get_weight_history: (ctx, args) => getWeightHistory(ctx, args),
  delete_weight: (ctx, args) => deleteWeight(ctx, args),
  set_weight_goal: (ctx, args) => setWeightGoal(ctx, args),
};

module.exports = { definitions, handlers, accountState, targetView, profileView };
