// Conta, onboarding, meta e peso para o MCP. Mesmas regras da SPA: a meta é
// calculada no servidor (utils/targetPlan.js, espelho de web/src/utils/tdee.js) e
// nada que mude meta ou perfil grava sem confirmação explícita (`confirm: true`).

const { z } = require("zod");
const User = require("../models/User");
const UserSettings = require("../models/UserSettings");
const WeightEntry = require("../models/WeightEntry");
const BodyFatEntry = require("../models/BodyFatEntry");
const DiaryEntry = require("../models/DiaryEntry");
const env = require("../config/env");
const { track } = require("../utils/analytics");
const { getOnboardingState } = require("../utils/onboarding");
const { buildTargetFields } = require("../utils/targets");
const { shiftISODate, isValidISODate } = require("../utils/dates");
const { ACTIVITY_LEVELS, BODY_FAT_REFERENCE, PACES, calculatePlan, paceOptions, safetyFloor } = require("../utils/targetPlan");
const { ToolError } = require("./drafts");
const { issueConfirmToken, requireConfirmToken } = require("./confirmToken");
const { PHOTO_PROTOCOL } = require("./bodyFatProtocol");
const { loadWeek, nowInBrazil } = require("./weekPlan");

const round1 = (value) => Math.round(value * 10) / 10;
const round0 = (value) => Math.round(value);
const dateSchema = z.string().refine(isValidISODate, "data inválida (use YYYY-MM-DD, entre 2000 e um ano à frente)");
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
  const [user, settings, onboarding, weight, bodyFat, weightCount, loggedDays, week] = await Promise.all([
    User.findById(userId).lean(),
    UserSettings.findOne({ userId }).lean(),
    getOnboardingStateFor(userId),
    latestWeight(userId),
    BodyFatEntry.findOne({ userId }).sort({ date: -1 }).select("date pct low high source -_id").lean(),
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
  return { today, user, settings, onboarding, weight, bodyFat, weightCount, loggedDays, week, todayEntry, weekDays };
}

async function getOnboardingStateFor(userId) {
  const user = await User.findById(userId);
  return getOnboardingState(user);
}

async function getAccount(ctx) {
  const state = await accountState(ctx.userId);
  const { user, settings, onboarding, weight, bodyFat, weightCount, loggedDays, week, weekDays, today } = state;
  const missing = [];
  if (!settings) missing.push("target");
  // Perfil físico (sexo, idade, altura, atividade, objetivo): só a calculadora/onboarding ou set_profile o salvam;
  // uma meta digitada à mão não tem perfil. Peso registrado e perfil são coisas diferentes.
  if (settings && !settings.profile?.goal) missing.push("profile");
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
    body_fat: bodyFat ? { date: bodyFat.date, pct: bodyFat.pct, source: bodyFat.source, low: bodyFat.low ?? null, high: bodyFat.high ?? null } : null,
    weight: {
      latest: weight ? { date: weight.date, kg: weight.weightKg } : null,
      goal_kg: user.goalWeightKg ?? null,
      entries: weightCount,
      // Sem nenhum registro de peso, mas o perfil tem um peso: só uma sugestão (nada é gravado sozinho).
      ...(!weightCount && settings?.profile?.weight
        ? { suggestion_from_profile: { kg: settings.profile.weight, note: "O perfil tem este peso, mas não há registro de peso. Pergunte se quer registrá-lo hoje (log_weight)." } }
        : {}),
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
    profile_note: settings?.profile?.goal
      ? undefined
      : settings
        ? "A meta existe, mas sem perfil físico (foi definida à mão). Para salvar sexo, idade, altura, atividade e objetivo sem mexer na meta, use set_profile."
        : undefined,
    next: missing.length
      ? "Há etapas pendentes. Chame get_guide para o passo a passo do que fazer agora."
      : "Conta configurada. Chame get_guide se precisar orientar o usuário sobre o próximo passo.",
  };
}

// ---------------------------------------------------------- set_profile

const setProfileSchema = z.object({
  goal_intent: z.enum(["lose", "lose_fast", "lose_belly", "gain_muscle", "recomp", "maintain"]).optional(),
  pace: z.enum(["gentle", "moderate", "fast"]).optional(),
  gender: z.enum(["female", "male"]).optional(),
  age: z.number().int().min(1).max(110).optional(),
  weight_kg: z.number().min(20).max(400).optional(),
  height_cm: z.number().min(100).max(250).optional(),
  activity: z.union([z.enum(["sedentary", "light", "moderate", "intense", "very_intense"]), z.number()]).optional(),
  body_fat_pct: z.number().min(3).max(60).optional(),
  confirm: z.boolean().optional(),
  confirm_token: z.string().max(200).optional(),
});

// Salva só o perfil físico (a meta não muda). Campos não informados mantêm o valor do perfil atual.
async function setProfile(ctx, rawArgs) {
  const args = parse(setProfileSchema, rawArgs);
  const current = await UserSettings.findOne({ userId: ctx.userId }).lean();
  if (!current) {
    throw new ToolError("Ainda não há meta. Faça o onboarding (plan_target e set_target) ou defina uma meta com set_target weekly_kcal; depois use set_profile para o perfil.");
  }
  const old = current.profile || {};
  const goal = args.goal_intent ? INTENTS[args.goal_intent].goal : old.goal;
  const next = {
    goal,
    gender: args.gender ?? old.gender,
    age: args.age ?? old.age,
    weight: args.weight_kg ?? old.weight,
    height: args.height_cm ?? old.height,
    activity: args.activity !== undefined ? activityValue(args.activity) : old.activity,
  };
  const missing = Object.entries({ goal_intent: next.goal, gender: next.gender, age: next.age, weight_kg: next.weight, height_cm: next.height, activity: next.activity })
    .filter(([, value]) => value === undefined || value === null)
    .map(([key]) => key);
  if (missing.length) throw new ToolError(`Faltam dados do perfil: ${missing.join(", ")}. Pergunte ao usuário e chame set_profile de novo.`);
  if (next.age < MIN_ADULT_AGE) throw new ToolError("O MacroWeek é para maiores de 18 anos.");
  if (!(next.activity >= 1.2 && next.activity <= 1.9)) throw new ToolError("activity inválido.");

  const pace = goal === "maintain" ? undefined : args.pace ?? (goal === old.goal ? old.pace : undefined);
  if (pace && !paceOptions({ ...next, bodyFat: args.body_fat_pct ?? old.bodyFatPct ?? null }).map((item) => item.value).includes(pace)) {
    throw new ToolError(`pace "${pace}" não está disponível para esse perfil.`);
  }
  const bodyFat = args.body_fat_pct ?? old.bodyFatPct;
  const profile = { ...next, ...(pace && { pace }), ...(bodyFat !== undefined && bodyFat !== null && { bodyFatPct: bodyFat }) };

  const preview = {
    profile: profileView(profile),
    replaces: profileView(current.profile),
    target_unchanged: true,
  };
  if (!args.confirm) {
    return {
      status: "needs_confirmation",
      will_save: preview,
      confirm_token: issueConfirmToken(ctx.userId, "set_profile", args),
      next: "Mostre o perfil ao usuário e pergunte se pode salvar. Só depois do \"sim\" explícito, chame set_profile de novo com os MESMOS dados, confirm=true e este confirm_token. A meta semanal não muda.",
    };
  }
  requireConfirmToken(ctx.userId, "set_profile", args, args.confirm_token);

  await UserSettings.updateOne({ userId: ctx.userId }, { $set: { profile } });
  const weightCount = await WeightEntry.countDocuments({ userId: ctx.userId });
  return {
    status: "saved",
    profile: profileView(profile),
    target_unchanged: true,
    ...(!weightCount && { suggestion: { kg: profile.weight, note: "Não há registro de peso. Pergunte se quer registrar este peso hoje (log_weight); nada foi registrado." } }),
    next: "Perfil salvo; ele aparece na calculadora do app. Para recalcular a meta com esse perfil, use plan_target (a meta só muda com set_target confirmado).",
  };
}

// ---------------------------------------------------------- plan_target

const GENDER_OPTIONS = [
  { value: "female", label: "Feminino" },
  { value: "male", label: "Masculino" },
];

// O que a pessoa quer, em linguagem dela, vira objetivo + ritmo preferido do app.
const INTENTS = {
  lose: { goal: "lose", prefer: "moderate", label: "Emagrecer", hint: "Déficit moderado, equilíbrio entre resultado e facilidade" },
  lose_fast: { goal: "lose", prefer: "fast", label: "Emagrecer rápido", hint: "Déficit maior, exige disciplina; só se o perfil permitir" },
  lose_belly: { goal: "lose", prefer: "moderate", label: "Perder barriga/flancos", hint: "Perda de gordura geral (não existe perda localizada) com proteína alta e treino de força" },
  gain_muscle: { goal: "gain", prefer: "gentle", label: "Ganhar massa", hint: "Superávit leve ou moderado" },
  recomp: { goal: "maintain", prefer: null, label: "Definir/recomposição", hint: "Manutenção com proteína alta e treino de força: perde gordura e ganha massa devagar" },
  maintain: { goal: "maintain", prefer: null, label: "Manter o peso", hint: "Calorias de manutenção" },
};
const INTENT_KEYS = Object.keys(INTENTS);
const INTENT_OPTIONS = INTENT_KEYS.map((value) => ({ value, label: INTENTS[value].label, hint: INTENTS[value].hint }));
const intentFromGoal = (goal) => (goal === "lose" ? "lose" : goal === "gain" ? "gain_muscle" : "maintain");

const BODY_FAT_CHOICES = [
  { value: "photo", label: "Enviar uma foto", hint: "Opcional: eu estimo pela imagem (a foto não é guardada, só o percentual)" },
  { value: "manual", label: "Informar o % que já sei", hint: "Bioimpedância, DEXA, adipômetro" },
  { value: "skip", label: "Pular", hint: "Calculo sem gordura corporal (um pouco menos preciso)" },
];

// Recomposição: mesma manutenção, mais proteína (carboidrato absorve a diferença).
function applyIntent(plan, intent, weightKg) {
  if (intent !== "recomp") return plan;
  const round5 = (value) => Math.round(value / 5) * 5;
  const protein = round5(Math.min(2.0 * weightKg, (0.3 * plan.target) / 4));
  const fat = plan.macros.fat_g;
  const carbs = Math.max(0, round5((plan.target - protein * 4 - fat * 9) / 4));
  return { ...plan, macros: { protein_g: protein, carbs_g: carbs, fat_g: fat } };
}

const targetInputSchema = z.object({
  use_saved_profile: z.boolean().optional(),
  goal_intent: z.enum(["lose", "lose_fast", "lose_belly", "gain_muscle", "recomp", "maintain"]).optional(),
  goal: z.enum(["lose", "maintain", "gain"]).optional(),
  gender: z.enum(["female", "male"]).optional(),
  age: z.number().int().min(1).max(110).optional(),
  weight_kg: z.number().min(20).max(400).optional(),
  height_cm: z.number().min(100).max(250).optional(),
  activity: z.union([z.enum(["sedentary", "light", "moderate", "intense", "very_intense"]), z.number()]).optional(),
  body_fat_pct: z.number().min(3).max(60).optional(),
  body_fat_choice: z.enum(["photo", "manual", "skip"]).optional(),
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
  if (input.goal_intent === undefined) {
    questions.push({
      id: "goal_intent",
      question: "Qual é o seu objetivo? (ex.: emagrecer, emagrecer rápido, perder barriga, ganhar massa, definir ou manter)",
      type: "choice",
      options: INTENT_OPTIONS,
    });
  }
  return questions;
}

function paceHint(goal) {
  return (PACES[goal] || []).map(({ value, label, hint }) => ({ value, label, hint }));
}

async function latestBodyFat(userId) {
  const since = shiftISODate(nowInBrazil().date, -120);
  return BodyFatEntry.findOne({ userId, date: { $gte: since } }).sort({ date: -1 }).select("date pct low high source confidence -_id").lean();
}

async function planTarget(ctx, rawArgs) {
  const args = parse(targetInputSchema, rawArgs);
  const input = { ...args };

  // Recalcular com os dados salvos (o peso mais recente registrado substitui o do perfil).
  if (args.use_saved_profile) {
    const settings = await UserSettings.findOne({ userId: ctx.userId }).lean();
    const savedProfile = settings?.profile?.goal ? settings.profile : null;
    if (!savedProfile) throw new ToolError("Não há perfil salvo. Colete os dados com o usuário (chame plan_target sem use_saved_profile).");
    const weight = await latestWeight(ctx.userId);
    input.goal_intent ??= args.goal ? intentFromGoal(args.goal) : intentFromGoal(savedProfile.goal);
    input.gender ??= savedProfile.gender;
    input.age ??= savedProfile.age;
    input.height_cm ??= savedProfile.height;
    input.weight_kg ??= weight?.weightKg ?? savedProfile.weight;
    input.activity ??= savedProfile.activity;
    if (input.body_fat_pct === undefined && savedProfile.bodyFatPct) input.body_fat_pct = savedProfile.bodyFatPct;
  }
  if (input.goal_intent === undefined && args.goal) input.goal_intent = intentFromGoal(args.goal);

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
        "O MacroWeek calcula metas apenas para maiores de 18 anos. Para menores, o acompanhamento deve ser feito com pediatra ou nutricionista. Não crie uma meta calórica, não sugira restrição de calorias e não peça nem analise foto.",
    };
  }

  const questions = questionsFor(input);
  const collect = () =>
    Object.fromEntries(Object.entries(input).filter(([key, value]) => value !== undefined && key !== "use_saved_profile" && key !== "goal"));
  if (questions.length) {
    return {
      status: "needs_input",
      collected: collect(),
      questions,
      how_to_continue:
        "Pergunte ao usuário (de preferência tudo de uma vez, em linguagem natural), depois chame plan_target de novo com os dados já coletados (`collected`) mais as respostas. Não invente valores.",
    };
  }

  // Gordura corporal (opcional): usa uma medida recente já registrada; senão pergunta se quer enviar foto.
  let bodyFatSource = null;
  if (input.body_fat_pct === undefined && input.body_fat_choice !== "skip" && input.body_fat_choice !== "photo" && input.body_fat_choice !== "manual") {
    const saved = await latestBodyFat(ctx.userId);
    if (saved) {
      input.body_fat_pct = saved.pct;
      bodyFatSource = { date: saved.date, source: saved.source, low: saved.low ?? null, high: saved.high ?? null };
    }
  }
  if (input.body_fat_pct === undefined && input.body_fat_choice === undefined) {
    return {
      status: "needs_input",
      collected: collect(),
      optional: true,
      questions: [
        {
          id: "body_fat_choice",
          question:
            "Quer enviar uma foto para eu estimar sua gordura corporal? É totalmente opcional: com ela o cálculo da meta fica mais fiel, principalmente para quem treina ou está magro. A foto fica só nesta conversa (o MacroWeek guarda apenas o percentual estimado).",
          type: "choice",
          options: BODY_FAT_CHOICES,
        },
      ],
      how_to_continue:
        "Pergunte ao usuário e chame plan_target de novo com body_fat_choice = photo, manual ou skip, mantendo `collected`. Não insista se ele recusar.",
    };
  }
  if (input.body_fat_pct === undefined && input.body_fat_choice === "manual") {
    return {
      status: "needs_input",
      collected: collect(),
      optional: true,
      questions: [
        {
          id: "body_fat_pct",
          question: "Qual é o seu percentual de gordura corporal? (de bioimpedância, DEXA ou adipômetro)",
          type: "number",
          unit: "%",
          min: 3,
          max: 60,
          reference: BODY_FAT_REFERENCE[input.gender],
        },
      ],
      how_to_continue: "Chame plan_target de novo com body_fat_pct, mantendo `collected`. Se ele não souber, use body_fat_choice=skip.",
    };
  }
  if (input.body_fat_pct === undefined && input.body_fat_choice === "photo") {
    return {
      status: "needs_photo",
      collected: collect(),
      protocol: PHOTO_PROTOCOL,
      how_to_continue:
        "Siga o protocolo: peça consentimento, a foto de frente e de lado e estime uma FAIXA. Depois de o usuário confirmar o valor, chame log_body_fat (primeiro sem confirm, depois com confirm=true) e então plan_target de novo (ele usa a medida registrada) ou repasse body_fat_pct. Se ele desistir da foto, chame plan_target com body_fat_choice=skip ou manual.",
    };
  }

  const bmi = bmiOf(input.weight_kg, input.height_cm);
  const intent = INTENTS[input.goal_intent];
  const goal = intent.goal;
  if (goal === "lose" && bmi < 18.5) {
    return {
      status: "blocked",
      reason: "bmi_too_low_to_lose",
      bmi: round1(bmi),
      message: `Com IMC ${round1(bmi)} (abaixo de 18,5) o MacroWeek não monta plano de perda de peso. Ofereça manter o peso ou ganhar massa, e recomende acompanhamento profissional. Não dê conselho médico.`,
    };
  }

  const base = {
    goal,
    gender: input.gender,
    age: input.age,
    weight: input.weight_kg,
    height: input.height_cm,
    activity,
    bodyFat: input.body_fat_pct ?? null,
  };
  const paces = goal === "maintain" ? [null] : paceOptions(base).map((pace) => pace.value);
  // IMC perto do limite inferior: só o ritmo leve.
  const allowed = goal === "lose" && bmi < 20 ? paces.filter((pace) => pace === "gentle") : paces;

  const notes = [];
  if (bodyFatSource) {
    notes.push(`Usando a gordura corporal já registrada (${input.body_fat_pct}%, ${bodyFatSource.date}, origem ${bodyFatSource.source}).`);
  }
  if (goal === "lose" && bmi < 20) notes.push("IMC baixo: só o ritmo leve é oferecido para proteger a massa magra.");
  if (goal === "lose" && bmi >= 20 && allowed.length < PACES.lose.length) {
    notes.push("Com gordura corporal baixa, só o ritmo leve é oferecido (déficit maior faria perder massa magra).");
  }
  if (input.goal_intent === "lose_fast") {
    notes.push(
      allowed.includes("fast")
        ? "Ritmo rápido: déficit maior, mais fome e mais risco de perder massa magra. Funciona melhor por poucas semanas, com proteína alta."
        : "O ritmo rápido não é oferecido para o seu perfil; o mais forte disponível está nas opções.",
    );
  }
  if (input.goal_intent === "lose_belly") {
    notes.push("Não dá para escolher onde a gordura sai: a perda é geral e a barriga costuma ser das últimas áreas. O que funciona é déficit consistente, proteína alta e treino de força.");
  }
  if (input.goal_intent === "recomp") {
    notes.push("Recomposição: calorias de manutenção com proteína mais alta e treino de força. A mudança é lenta; acompanhe medidas e fotos, não só o peso.");
  }
  if (input.goal_intent === "gain_muscle" && input.body_fat_pct !== undefined) {
    const high = (input.gender === "female" ? 30 : 20) <= input.body_fat_pct;
    notes.push(high ? "Com a gordura já mais alta, o ganho leve evita acumular mais gordura." : "Com gordura mais baixa, o ganho moderado costuma render mais massa.");
  }

  const options = allowed.map((pace) => {
    const plan = applyIntent(calculatePlan({ ...base, pace: pace || undefined }), input.goal_intent, input.weight_kg);
    const macros = plan.macros;
    const dailyFromMacros = macros.protein_g * 4 + macros.carbs_g * 4 + macros.fat_g * 9;
    const paceInfo = (PACES[goal] || []).find((item) => item.value === pace);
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
  let recommended;
  if (goal === "maintain") recommended = "maintain";
  else if (input.goal_intent === "gain_muscle") {
    const high = input.body_fat_pct !== undefined && (input.gender === "female" ? 30 : 20) <= input.body_fat_pct;
    recommended = allowed.includes(high ? "gentle" : "moderate") ? (high ? "gentle" : "moderate") : allowed[0];
  } else recommended = allowed.includes(intent.prefer) ? intent.prefer : allowed[allowed.length - 1];

  return {
    status: "ready",
    intent: input.goal_intent,
    profile: {
      goal,
      goal_intent: input.goal_intent,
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
    pace_choices: goal === "maintain" ? [] : paceHint(goal).filter((item) => allowed.includes(item.value)),
    options,
    recommended,
    notes,
    note_estimate:
      "É uma estimativa de ponto de partida. O ajuste fino vem de comparar a média semanal de calorias com a variação do peso. 7.700 kcal ≈ 1 kg.",
    next:
      "Mostre as opções (kcal por dia, kcal da semana, macros e variação estimada de peso por semana) e pergunte qual o usuário prefere e se quer acompanhar os macros. Depois chame set_target com os mesmos dados do `profile` (incluindo goal_intent), o pace escolhido e track_macros; sem confirm=true ele só mostra a prévia.",
  };
}

// ------------------------------------------------------------ set_target

const setTargetSchema = z.object({
  goal: z.enum(["lose", "maintain", "gain"]).optional(),
  goal_intent: z.enum(["lose", "lose_fast", "lose_belly", "gain_muscle", "recomp", "maintain"]).optional(),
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
  confirm_token: z.string().max(200).optional(),
});

async function setTarget(ctx, rawArgs) {
  const args = parse(setTargetSchema, rawArgs);
  const goal = args.goal ?? (args.goal_intent ? INTENTS[args.goal_intent].goal : undefined);
  if (args.goal && args.goal_intent && INTENTS[args.goal_intent].goal !== args.goal) {
    throw new ToolError("goal e goal_intent não combinam. Informe só goal_intent (ou goal compatível).");
  }
  const intentKey = args.goal_intent || (goal ? intentFromGoal(goal) : undefined);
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
    const missing = ["goal_intent", "gender", "age", "weight_kg", "height_cm", "activity"].filter((key) => (key === "goal_intent" ? !goal : args[key] === undefined));
    if (missing.length) {
      throw new ToolError(`Faltam dados do perfil: ${missing.join(", ")}. Rode plan_target primeiro e repasse os mesmos dados aqui (ou informe weekly_kcal / daily_macros para meta manual).`);
    }
    if (args.age < MIN_ADULT_AGE) throw new ToolError("Metas só para maiores de 18 anos.");
    const activity = activityValue(args.activity);
    if (!(activity >= 1.2 && activity <= 1.9)) throw new ToolError("activity inválido.");
    if (goal === "lose" && bmiOf(args.weight_kg, args.height_cm) < 18.5) {
      throw new ToolError("IMC abaixo de 18,5: não é possível montar meta de perda de peso.");
    }
    const base = { goal, gender: args.gender, age: args.age, weight: args.weight_kg, height: args.height_cm, activity, bodyFat: args.body_fat_pct ?? null };
    const allowed = goal === "maintain" ? [] : paceOptions(base).map((item) => item.value);
    if (goal !== "maintain") {
      if (!args.pace) throw new ToolError(`Informe pace (${allowed.join(", ")}) para o objetivo escolhido.`);
      if (!allowed.includes(args.pace)) throw new ToolError(`pace "${args.pace}" não está disponível para esse perfil. Use: ${allowed.join(", ")}.`);
      if (goal === "lose" && bmiOf(args.weight_kg, args.height_cm) < 20 && args.pace !== "gentle") {
        throw new ToolError("Com IMC abaixo de 20 só o ritmo leve (gentle) é permitido.");
      }
    }
    const plan = applyIntent(calculatePlan({ ...base, pace: args.pace }), intentKey, args.weight_kg);
    profile = {
      goal,
      ...(goal !== "maintain" && { pace: args.pace }),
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
      confirm_token: issueConfirmToken(ctx.userId, "set_target", args),
      next: "Mostre a meta ao usuário e pergunte se pode salvar. Só depois que ele confirmar de forma explícita, chame set_target de novo com os MESMOS dados, confirm=true e este confirm_token.",
    };
  }
  requireConfirmToken(ctx.userId, "set_target", args, args.confirm_token);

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
  const args = parse(z.object({ weight_kg: z.number().min(30).max(300), date: dateSchema.optional(), confirm_token: z.string().max(200).optional() }), rawArgs);
  const today = nowInBrazil().date;
  const date = args.date || today;
  if (date > shiftISODate(today, 1)) throw new ToolError("Não dá para registrar o peso de um dia futuro.");
  const previous = await WeightEntry.findOne({ userId: ctx.userId, date: { $lt: date } }).sort({ date: -1 }).select("date weightKg -_id").lean();
  const kg = round1(args.weight_kg);
  // Sobrescrever um peso já registrado (com outro valor) passa pela prévia; registrar um dia novo grava na hora.
  const existing = await WeightEntry.findOne({ userId: ctx.userId, date }).select("weightKg -_id").lean();
  if (existing && existing.weightKg !== kg) {
    const payload = { date, weight_kg: kg };
    if (!args.confirm_token) {
      return {
        status: "needs_confirmation",
        will_replace: { date, current_kg: existing.weightKg, new_kg: kg },
        confirm_token: issueConfirmToken(ctx.userId, "log_weight", payload),
        next: "Já existe um peso nesta data. Pergunte ao usuário se quer substituir e, só depois do \"sim\", chame log_weight de novo com os mesmos dados e o confirm_token.",
      };
    }
    requireConfirmToken(ctx.userId, "log_weight", payload, args.confirm_token);
  }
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
  const { date, confirm_token: token } = parse(z.object({ date: dateSchema, confirm_token: z.string().max(200).optional() }), rawArgs);
  const existing = await WeightEntry.findOne({ userId: ctx.userId, date }).select("weightKg -_id").lean();
  if (!existing) return { status: "not_found", date };
  if (!token) {
    return {
      status: "needs_confirmation",
      will_delete: { date, weight_kg: existing.weightKg },
      confirm_token: issueConfirmToken(ctx.userId, "delete_weight", { date }),
      next: "Pergunte ao usuário se pode apagar este peso. Só depois do \"sim\" explícito chame delete_weight de novo com o mesmo date e o confirm_token.",
    };
  }
  requireConfirmToken(ctx.userId, "delete_weight", { date }, token);
  await WeightEntry.deleteOne({ userId: ctx.userId, date });
  return { status: "deleted", date };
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

// -------------------------------------------------------- gordura corporal

const logBodyFatSchema = z.object({
  pct: z.number().min(3).max(60),
  low: z.number().min(3).max(60).optional(),
  high: z.number().min(3).max(60).optional(),
  source: z.enum(["photo_estimate", "bioimpedance", "dexa", "calipers", "manual"]),
  confidence: z.enum(["low", "medium", "high"]).optional(),
  date: dateSchema.optional(),
  adult_confirmed: z.boolean().optional(),
  confirm: z.boolean().optional(),
  confirm_token: z.string().max(200).optional(),
});

async function logBodyFat(ctx, rawArgs) {
  const args = parse(logBodyFatSchema, rawArgs);
  const today = nowInBrazil().date;
  const date = args.date || today;
  if (date > today) throw new ToolError("Não dá para registrar a gordura corporal de um dia futuro.");
  if ((args.low !== undefined || args.high !== undefined) && !(args.low <= args.pct && args.pct <= args.high)) {
    throw new ToolError("Informe low ≤ pct ≤ high (faixa da estimativa).");
  }
  const settings = await UserSettings.findOne({ userId: ctx.userId }).select("profile").lean();

  // Foto: só adultos, com a faixa da estimativa e confiança limitada a "medium".
  let confidence = args.confidence || "medium";
  if (args.source === "photo_estimate") {
    const age = settings?.profile?.age;
    if (!(age >= MIN_ADULT_AGE) && args.adult_confirmed !== true) {
      throw new ToolError("Estimativa por foto só para maiores de 18 anos. Confirme a idade com o usuário e passe adult_confirmed=true.");
    }
    if (age !== undefined && age < MIN_ADULT_AGE) throw new ToolError("Estimativa por foto só para maiores de 18 anos.");
    if (args.low === undefined || args.high === undefined) throw new ToolError("Estimativa por foto precisa da faixa (low e high).");
    if (args.high - args.low > 12) throw new ToolError("Faixa larga demais (mais de 12 pontos): peça uma foto melhor ou ofereça informar o percentual manualmente.");
    if (confidence === "high") confidence = "medium";
  }

  const preview = {
    date,
    pct: round1(args.pct),
    range: args.low !== undefined ? { low: round1(args.low), high: round1(args.high) } : null,
    source: args.source,
    confidence,
    updates_profile: Boolean(settings?.profile?.goal),
  };
  const warning =
    args.source === "photo_estimate"
      ? "Estimativa por foto erra tipicamente de 3 a 5 pontos percentuais; uma medida de bioimpedância, DEXA ou adipômetro é mais confiável."
      : null;

  if (!args.confirm) {
    return {
      status: "needs_confirmation",
      will_save: preview,
      warning,
      confirm_token: issueConfirmToken(ctx.userId, "log_body_fat", args),
      next: "Mostre o valor (e a faixa) ao usuário e pergunte se concorda ou quer corrigir. Só depois do \"sim\" explícito chame log_body_fat de novo com os MESMOS dados, confirm=true e este confirm_token.",
    };
  }
  requireConfirmToken(ctx.userId, "log_body_fat", args, args.confirm_token);

  await BodyFatEntry.findOneAndUpdate(
    { userId: ctx.userId, date },
    {
      $set: { pct: preview.pct, source: args.source, confidence, ...(preview.range && { low: preview.range.low, high: preview.range.high }) },
      // Medida nova no mesmo dia não herda a faixa da anterior.
      ...(!preview.range && { $unset: { low: "", high: "" } }),
    },
    { upsert: true, setDefaultsOnInsert: true },
  );
  // Valores de gordura não vão ao analytics: só o evento e a origem.
  track(null, "body_fat_logged", { userId: ctx.userId, props: { channel: "mcp", source: args.source } });

  // O perfil guardado (usado pelo cálculo da meta) passa a usar a medida mais recente.
  const latest = await BodyFatEntry.findOne({ userId: ctx.userId }).sort({ date: -1 }).select("date pct").lean();
  if (settings?.profile?.goal && latest?.date === date) {
    await UserSettings.updateOne({ userId: ctx.userId }, { $set: { "profile.bodyFatPct": preview.pct } });
  }
  return {
    status: "saved",
    entry: preview,
    warning,
    next: settings?.profile?.goal
      ? "Salvo no perfil. A meta atual NÃO foi alterada: ofereça recalcular com plan_target use_saved_profile=true."
      : "Salvo. No onboarding, chame plan_target de novo: ele usa essa medida automaticamente.",
  };
}

async function getBodyFatHistory(ctx, rawArgs) {
  const { days } = parse(z.object({ days: z.number().int().min(7).max(730).optional() }), rawArgs);
  const since = shiftISODate(nowInBrazil().date, -(days || 365));
  const entries = await BodyFatEntry.find({ userId: ctx.userId, date: { $gte: since } }).sort({ date: 1 }).select("-_id date pct low high source confidence").lean();
  const latest = entries[entries.length - 1] || null;
  const first = entries[0] || null;
  return {
    entries,
    latest,
    change_since_first_pct: latest && first && latest !== first ? round1(latest.pct - first.pct) : null,
    note: "Medidas de fontes diferentes não são comparáveis entre si; estimativas por foto variam 3–5 pontos.",
  };
}

async function deleteBodyFat(ctx, rawArgs) {
  const { date, confirm_token: token } = parse(z.object({ date: dateSchema, confirm_token: z.string().max(200).optional() }), rawArgs);
  const existing = await BodyFatEntry.findOne({ userId: ctx.userId, date }).select("pct -_id").lean();
  if (!existing) return { status: "not_found", date };
  if (!token) {
    return {
      status: "needs_confirmation",
      will_delete: { date, pct: existing.pct },
      confirm_token: issueConfirmToken(ctx.userId, "delete_body_fat", { date }),
      next: "Pergunte ao usuário se pode apagar este registro. Só depois do \"sim\" explícito chame delete_body_fat de novo com o mesmo date e o confirm_token.",
    };
  }
  requireConfirmToken(ctx.userId, "delete_body_fat", { date }, token);
  await BodyFatEntry.deleteOne({ userId: ctx.userId, date });
  // Se era a medida usada no perfil, o perfil passa a usar a anterior (ou nenhuma).
  const latest = await BodyFatEntry.findOne({ userId: ctx.userId }).sort({ date: -1 }).select("pct").lean();
  await UserSettings.updateOne(
    { userId: ctx.userId, "profile.goal": { $exists: true } },
    latest ? { $set: { "profile.bodyFatPct": latest.pct } } : { $unset: { "profile.bodyFatPct": "" } },
  );
  return { status: "deleted", date };
}

// ---------------------------------------------------------- definições

const DATE_PROP = { type: "string", description: "Data no formato YYYY-MM-DD." };
const ACTIVITY_PROP = {
  description: "Nível de atividade: sedentary (1,2), light (1,375), moderate (1,55), intense (1,725), very_intense (1,9), ou o número.",
  anyOf: [{ type: "string", enum: ["sedentary", "light", "moderate", "intense", "very_intense"] }, { type: "number", minimum: 1.2, maximum: 1.9 }],
};
const GOAL_INTENT_PROP = {
  type: "string",
  enum: ["lose", "lose_fast", "lose_belly", "gain_muscle", "recomp", "maintain"],
  description:
    "Objetivo nas palavras da pessoa: lose=emagrecer, lose_fast=emagrecer rápido, lose_belly=perder barriga/flancos (perda geral de gordura), gain_muscle=ganhar massa, recomp=definir/recomposição, maintain=manter.",
};
const PROFILE_PROPS = {
  goal_intent: GOAL_INTENT_PROP,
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
    name: "set_profile",
    description:
      "Salva só o PERFIL físico (sexo, idade, peso, altura, atividade, objetivo e, opcional, gordura corporal) sem alterar a meta semanal: serve para quem definiu a meta à mão ou quer completar o perfil. Campos não informados mantêm o valor atual. Em DOIS passos: a primeira chamada devolve a prévia e um confirm_token; só depois do \"sim\" do usuário repita os MESMOS dados com confirm=true e o token. Exige que já exista uma meta. O perfil aparece na calculadora do app e em get_account. Não registra peso (se faltar, só sugere log_weight).",
    parameters: {
      type: "object",
      properties: {
        ...PROFILE_PROPS,
        pace: { type: "string", enum: ["gentle", "moderate", "fast"], description: "Ritmo do objetivo (opcional; não use em manutenção)." },
        confirm: { type: "boolean", description: "true só depois da confirmação explícita do usuário." },
        confirm_token: { type: "string", description: "Token devolvido pela prévia (obrigatório com confirm=true)." },
      },
    },
  },
  {
    name: "plan_target",
    description:
      "Onboarding: calcula a meta de calorias e macros (a calculadora do app) a partir do perfil. Funciona em etapas: sem dados completos devolve needs_input com as perguntas (sexo, idade, peso, altura, atividade, objetivo nas palavras da pessoa: emagrecer, emagrecer rápido, perder barriga, ganhar massa, definir ou manter; depois, SEMPRE, pergunta se quer enviar uma foto para estimar a gordura corporal: é opcional, com body_fat_choice photo, manual ou skip; com photo devolve status needs_photo e o protocolo). Usa a gordura corporal já registrada (log_body_fat) quando existir. REPASSE as perguntas ao usuário e chame de novo com `collected` + respostas. Com tudo, devolve as opções de ritmo (leve, moderado, rápido; ou manutenção) com kcal por dia e por semana, macros e variação estimada de peso. Só calcula para maiores de 18 anos; bloqueia perda de peso com IMC < 18,5. Não grava: depois use set_target. use_saved_profile=true recalcula com os dados salvos e o último peso.",
    parameters: {
      type: "object",
      properties: {
        ...PROFILE_PROPS,
        use_saved_profile: { type: "boolean", description: "Recalcular com o perfil salvo (e o último peso registrado)." },
        goal: { type: "string", enum: ["lose", "maintain", "gain"], description: "Alternativa simples a goal_intent." },
        body_fat_choice: {
          type: "string",
          enum: ["photo", "manual", "skip"],
          description: "Gordura corporal (opcional): photo=o usuário quer enviar foto, manual=informa o %, skip=pular.",
        },
      },
    },
  },
  {
    name: "set_target",
    description:
      "Salva a meta semanal em DOIS passos. Passo 1, sem confirm: devolve a PRÉVIA (status needs_confirmation, com a meta atual que seria substituída) e um confirm_token. Passo 2: só depois que o usuário confirmar de forma explícita, chame de novo com os MESMOS dados, confirm=true e o confirm_token (sem ele, ou com dados diferentes, o servidor recusa). Duas formas: (1) pelo perfil, com os mesmos dados de plan_target (goal_intent) + pace (gentle|moderate|fast; omita em maintain) + track_macros (padrão true: acompanha macros; false: só kcal); o servidor recalcula, nunca confie em números do cliente; (2) manual, com weekly_kcal OU daily_macros {protein_g, carbs_g, fat_g} por dia. Recusa metas abaixo do mínimo de segurança (1.200 kcal/dia mulher, 1.500 homem ou perfil desconhecido). Ao salvar pela primeira vez, conclui o onboarding.",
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
        confirm_token: { type: "string", description: "Token devolvido pela prévia (obrigatório com confirm=true)." },
      },
    },
  },
  {
    name: "log_body_fat",
    description:
      "Registra o percentual de gordura corporal (3–60%) e o aplica ao perfil usado no cálculo da meta, em DOIS passos: sem confirm devolve a prévia e um confirm_token; só depois que o usuário confirmar o valor, chame de novo com os MESMOS dados, confirm=true e o confirm_token. A foto NUNCA é enviada ao servidor: o modelo olha a imagem na conversa e envia só o número. source: photo_estimate (exige faixa low/high, adult_confirmed=true e só vale para maiores de 18; confiança máxima medium), bioimpedance, dexa, calipers ou manual. Não recalcula a meta existente: ofereça plan_target com use_saved_profile.",
    parameters: {
      type: "object",
      properties: {
        pct: { type: "number", description: "Percentual central de gordura corporal." },
        low: { type: "number", description: "Limite inferior da faixa (obrigatório em photo_estimate)." },
        high: { type: "number", description: "Limite superior da faixa (obrigatório em photo_estimate)." },
        source: { type: "string", enum: ["photo_estimate", "bioimpedance", "dexa", "calipers", "manual"] },
        confidence: { type: "string", enum: ["low", "medium", "high"] },
        date: { ...DATE_PROP, description: "Data da medida; padrão hoje." },
        adult_confirmed: { type: "boolean", description: "O usuário confirmou ter 18 anos ou mais (obrigatório em photo_estimate sem idade no perfil)." },
        confirm: { type: "boolean", description: "true só depois da confirmação explícita do usuário." },
        confirm_token: { type: "string", description: "Token devolvido pela prévia (obrigatório com confirm=true)." },
      },
      required: ["pct", "source"],
    },
  },
  {
    name: "get_body_fat_history",
    description: "Histórico de gordura corporal (padrão 365 dias): medidas com origem, faixa e confiança, a mais recente e a variação desde a primeira.",
    parameters: { type: "object", properties: { days: { type: "integer", minimum: 7, maximum: 730 } } },
  },
  {
    name: "delete_body_fat",
    description: "Remove o registro de gordura corporal de uma data, em dois passos: a primeira chamada devolve o que será apagado e um confirm_token; só depois do \"sim\" explícito do usuário chame de novo com o mesmo date e o confirm_token. O perfil volta a usar a medida anterior, se houver.",
    parameters: { type: "object", properties: { date: DATE_PROP, confirm_token: { type: "string" } }, required: ["date"] },
  },
  {
    name: "log_weight",
    description:
      "Registra o peso de um dia, 30–300 kg, padrão hoje. Dia sem registro: grava na hora. Dia que JÁ tem outro peso: devolve a prévia da substituição e um confirm_token; só depois do \"sim\" do usuário chame de novo com os mesmos dados e o confirm_token. Devolve a variação desde o registro anterior, 7 e 30 dias e quanto falta para o peso-meta.",
    parameters: {
      type: "object",
      properties: { weight_kg: { type: "number", description: "Peso em kg." }, date: { ...DATE_PROP, description: "Data da pesagem; padrão hoje." }, confirm_token: { type: "string", description: "Só para substituir um peso existente." } },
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
    description: "Remove o registro de peso de uma data, em dois passos: a primeira chamada devolve o que será apagado e um confirm_token; só depois do \"sim\" explícito do usuário chame de novo com o mesmo date e o confirm_token.",
    parameters: { type: "object", properties: { date: DATE_PROP, confirm_token: { type: "string" } }, required: ["date"] },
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
  set_profile: (ctx, args) => setProfile(ctx, args),
  log_body_fat: (ctx, args) => logBodyFat(ctx, args),
  get_body_fat_history: (ctx, args) => getBodyFatHistory(ctx, args),
  delete_body_fat: (ctx, args) => deleteBodyFat(ctx, args),
  log_weight: (ctx, args) => logWeight(ctx, args),
  get_weight_history: (ctx, args) => getWeightHistory(ctx, args),
  delete_weight: (ctx, args) => deleteWeight(ctx, args),
  set_weight_goal: (ctx, args) => setWeightGoal(ctx, args),
};

module.exports = { definitions, handlers, accountState, targetView, profileView };
