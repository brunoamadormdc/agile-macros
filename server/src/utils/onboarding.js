// Estado dos primeiros passos de um usuário. "Concluído" vale para quem terminou
// ou pulou o fluxo guiado, e também para quem já tinha meta definida (contas
// anteriores ao onboarding não são tratadas como novas).

const UserSettings = require("../models/UserSettings");
const DiaryEntry = require("../models/DiaryEntry");

const CHECKLIST_DAYS_GOAL = 3;

function flowDone(user, hasTarget) {
  const onboarding = user.onboarding || {};
  return Boolean(onboarding.completedAt || onboarding.skippedAt || hasTarget);
}

// Versão barata (uma consulta) para /auth/me.
async function getOnboardingSummary(user) {
  const hasTarget = Boolean(await UserSettings.exists({ userId: String(user._id) }));
  return {
    done: flowDone(user, hasTarget),
    checklistDismissed: Boolean(user.onboarding?.checklistDismissedAt),
  };
}

// Versão completa, com o progresso de cada etapa do checklist.
async function getOnboardingState(user) {
  const userId = String(user._id);
  const [hasTarget, loggedDays] = await Promise.all([
    UserSettings.exists({ userId }).then(Boolean),
    DiaryEntry.countDocuments({ userId, "items.0": { $exists: true } }),
  ]);
  return {
    done: flowDone(user, hasTarget),
    checklistDismissed: Boolean(user.onboarding?.checklistDismissedAt),
    steps: {
      target: hasTarget,
      firstItem: loggedDays > 0,
      loggedDays,
      loggedDaysGoal: CHECKLIST_DAYS_GOAL,
    },
  };
}

module.exports = { getOnboardingSummary, getOnboardingState };
