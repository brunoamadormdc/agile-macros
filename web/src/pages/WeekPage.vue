<template>
  <section class="page week-page">
    <header class="week-head">
      <div class="week-nav">
        <button type="button" class="nav-btn" aria-label="Semana anterior" @click="goToWeek(-1)">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="m15 6-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
              stroke-linejoin="round" />
          </svg>
        </button>
        <div class="week-title">
          <h2>{{ isCurrentWeek ? 'Esta semana' : 'Semana' }}</h2>
          <span class="week-range">{{ weekRange }}</span>
        </div>
        <button type="button" class="nav-btn" aria-label="Próxima semana" @click="goToWeek(1)">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
              stroke-linejoin="round" />
          </svg>
        </button>
      </div>
      <button v-if="!isCurrentWeek && weekStore.weekSummary" type="button" class="today-link" @click="goToToday">
        Voltar para esta semana
      </button>
    </header>

    <div v-if="!weekStore.weekSummary && weekStore.loading" class="loading">Carregando...</div>
    <div v-else-if="weekStore.error" class="error">{{ weekStore.error }}</div>
    <div v-else-if="weekStore.weekSummary" class="stack">
      <WeekSummaryCard :week-summary="weekStore.weekSummary" :is-current-week="isCurrentWeek"
        @edit-target="openSettings" />

      <WeightCard :week-weight="weekStore.weekSummary.weight" :is-current-week="isCurrentWeek" />

      <section ref="settingsCard" class="card settings">
        <header class="settings-head">
          <div>
            <h3>Meta semanal</h3>
            <p class="muted settings-sum">{{ targetSummary }}</p>
          </div>
          <button type="button" class="edit-btn" :aria-expanded="showSettings" @click="showSettings = !showSettings">
            {{ showSettings ? 'Fechar' : 'Editar' }}
          </button>
        </header>

        <div v-if="showSettings" class="settings-body">
          <div class="tabs" role="tablist">
            <button type="button" role="tab" :aria-selected="targetStrategy === 'fixed_kcal'"
              :class="['tab', { active: targetStrategy === 'fixed_kcal' }]" @click="targetStrategy = 'fixed_kcal'">
              Calorias por semana
            </button>
            <button type="button" role="tab" :aria-selected="targetStrategy === 'daily_macros'"
              :class="['tab', { active: targetStrategy === 'daily_macros' }]" @click="targetStrategy = 'daily_macros'">
              Macros por dia
            </button>
          </div>

          <div v-if="targetStrategy === 'fixed_kcal'">
            <label class="field">
              Meta de calorias (por semana)
              <input v-model.number="targetKcal" type="number" inputmode="numeric" min="0" step="50" />
            </label>
            <p class="muted hint">
              Equivale a <strong>{{ Math.round(targetKcal / 7) }}</strong> kcal por dia.
              <RouterLink to="/welcome">Calcular minha meta</RouterLink>
            </p>
          </div>

          <div v-else>
            <p class="muted hint">
              Defina as metas <strong>diárias</strong> de macronutrientes. A meta de calorias da semana é calculada
              automaticamente.
            </p>
            <div class="macro-grid">
              <label class="field">
                Proteína (g)
                <input v-model.number="targetProtein" type="number" inputmode="decimal" min="0" />
              </label>
              <label class="field">
                Carbo (g)
                <input v-model.number="targetCarbs" type="number" inputmode="decimal" min="0" />
              </label>
              <label class="field">
                Gordura (g)
                <input v-model.number="targetFat" type="number" inputmode="decimal" min="0" />
              </label>
            </div>
            <p class="estimate">
              <strong>{{ Math.round(calculatedDailyKcal) }}</strong> kcal por dia ·
              <strong>{{ Math.round(calculatedDailyKcal * 7) }}</strong> kcal por semana
            </p>
          </div>

          <button class="save-btn" type="button" :disabled="!canSaveTarget" @click="saveTarget">
            {{ saving ? 'Salvando…' : 'Salvar meta' }}
          </button>
        </div>
      </section>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useWeightStore } from '../stores/weight';
import { useToast } from 'vue-toastification';
import { RouterLink } from 'vue-router';
import { useWeekStore } from '../stores/week';
import WeekSummaryCard from '../components/WeekSummaryCard.vue';
import WeightCard from '../components/WeightCard.vue';
import { shiftISODate, toISODateLocal } from '../utils/date';
import { getWeeklyTarget, setWeeklyTarget } from '../services/api';

const weekStore = useWeekStore();
const toast = useToast();

const targetStrategy = ref('fixed_kcal'); // 'fixed_kcal' | 'daily_macros'
const targetKcal = ref(0); // semanal
const targetProtein = ref(0); // diário
const targetCarbs = ref(0); // diário
const targetFat = ref(0); // diário
const saving = ref(false);
const showSettings = ref(false);
const settingsCard = ref(null);

const intFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const fmt = (value) => intFormatter.format(value || 0);

const calculatedDailyKcal = computed(() =>
  (targetProtein.value * 4) + (targetCarbs.value * 4) + (targetFat.value * 9),
);

const canSaveTarget = computed(() => {
  if (saving.value) return false;
  if (targetStrategy.value === 'fixed_kcal') return targetKcal.value >= 0;
  return targetProtein.value >= 0 && targetCarbs.value >= 0 && targetFat.value >= 0;
});

const targetSummary = computed(() => {
  const weekly = weekStore.weekSummary?.targetWeek?.kcal || 0;
  const hasMacros = (weekStore.weekSummary?.targetWeek?.protein_g ?? null) !== null;
  const base = `${fmt(weekly)} kcal por semana · ${fmt(weekly / 7)} por dia`;
  return hasMacros ? `${base} · com metas de macros` : base;
});

const weekRange = computed(() => {
  const days = weekStore.weekSummary?.days;
  if (!days?.length) return '';
  const fmtDay = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  return `${fmtDay(days[0].date)} a ${fmtDay(days[6].date)}`;
});

const isCurrentWeek = computed(() => {
  const days = weekStore.weekSummary?.days;
  if (!days?.length) return true;
  const today = toISODateLocal();
  return today >= days[0].date && today <= days[6].date;
});

// Data usada para carregar a semana exibida (hoje, ou uma data da semana navegada).
const viewDate = ref(toISODateLocal());

function loadWeek(date) {
  viewDate.value = date;
  return weekStore.loadWeekSummary(date);
}

// Semanas passadas usam o domingo como referência (semana completa); futuras, a segunda.
function goToWeek(offset) {
  const days = weekStore.weekSummary?.days;
  if (!days?.length) return;
  const start = shiftISODate(days[0].date, 7 * offset);
  const end = shiftISODate(start, 6);
  const today = toISODateLocal();
  loadWeek(today < start ? start : today > end ? end : today);
}

function goToToday() {
  loadWeek(toISODateLocal());
}

async function openSettings() {
  showSettings.value = true;
  await nextTick();
  settingsCard.value?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// Média e variação da semana vêm do servidor: recarrega quando o peso muda.
const weightStore = useWeightStore();
watch(() => weightStore.version, () => loadWeek(viewDate.value));

onMounted(() => {
  loadWeek(toISODateLocal());
  loadTarget();
});

async function loadTarget() {
  try {
    const data = await getWeeklyTarget();
    targetStrategy.value = data.strategy || 'fixed_kcal';
    targetKcal.value = data.kcal ?? 14000;

    // Converte os macros semanais de volta para diários
    targetProtein.value = Math.round(((data.macros?.protein_g ?? 0) / 7) * 10) / 10;
    targetCarbs.value = Math.round(((data.macros?.carbs_g ?? 0) / 7) * 10) / 10;
    targetFat.value = Math.round(((data.macros?.fat_g ?? 0) / 7) * 10) / 10;
  } catch (err) {
    console.error(err);
  }
}

async function saveTarget() {
  if (!canSaveTarget.value) return;
  saving.value = true;

  try {
    const payload = { strategy: targetStrategy.value };

    if (targetStrategy.value === 'fixed_kcal') {
      payload.kcal = Number(targetKcal.value);
    } else {
      payload.macros = {
        protein_g: Number(targetProtein.value),
        carbs_g: Number(targetCarbs.value),
        fat_g: Number(targetFat.value),
      };
    }

    await setWeeklyTarget(payload);
    await loadWeek(viewDate.value);
    await loadTarget();
    showSettings.value = false;
    toast.success('Meta semanal atualizada!');
  } catch (err) {
    toast.error(err?.response?.data?.error?.message || 'Erro ao salvar meta semanal');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.week-head {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-bottom: 1rem;
}

.week-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.week-title {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.week-title h2 {
  margin: 0;
  font-size: 1.25rem;
}

.week-range {
  font-size: 0.85rem;
  color: var(--color-text-muted);
}

.nav-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text-main);
  cursor: pointer;
}

.nav-btn:hover,
.nav-btn:focus-visible {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.today-link {
  align-self: center;
  padding: 0.25rem 0.5rem;
  border: none;
  background: transparent;
  color: var(--color-primary);
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
}

.settings-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.settings-head h3 {
  margin: 0;
  font-size: 0.95rem;
}

.settings-sum {
  margin: 0.15rem 0 0;
  font-size: 0.85rem;
}

.edit-btn {
  flex-shrink: 0;
  min-height: 40px;
  padding: 0 1rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text-main);
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
}

.settings-body {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  margin-top: 1rem;
  padding-top: 1rem;
  border-top: 1px solid var(--color-border);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  font-size: 0.85rem;
  font-weight: 600;
}

.field input {
  min-height: 48px;
  font-size: 1rem;
  font-weight: 400;
}

.hint {
  margin: 0.5rem 0 0;
  font-size: 0.85rem;
}

.macro-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.625rem;
  margin-top: 0.75rem;
}

@media (max-width: 420px) {
  .macro-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.estimate {
  margin: 0.75rem 0 0;
  font-size: 0.875rem;
  color: var(--color-text-muted);
}

.save-btn {
  min-height: 48px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--color-primary);
  color: #fff;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.save-btn:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
