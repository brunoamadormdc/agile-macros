<template>
  <section class="weight-card card" aria-label="Peso">
    <header class="head">
      <div>
        <p class="eyebrow">Peso</p>
        <h2>{{ headline }}</h2>
      </div>
      <div class="ranges" role="group" aria-label="Período do gráfico">
        <button v-for="option in RANGES" :key="option" type="button" :class="{ active: range === option }"
          @click="range = option">{{ option }} d</button>
      </div>
    </header>

    <div v-if="chart" class="chart-wrap">
      <svg :viewBox="`0 0 ${chart.width} ${chart.height}`" class="chart" role="img"
        :aria-label="`Gráfico de peso dos últimos ${range} dias`">
        <line v-if="chart.goalY !== null" x1="0" :x2="chart.width" :y1="chart.goalY" :y2="chart.goalY" class="goal" />
        <circle v-for="(dot, index) in chart.dots" :key="index" :cx="dot.x" :cy="dot.y" r="2.5" class="dot" />
        <polyline v-if="chart.dots.length > 1" :points="chart.line" class="trend" />
        <circle v-if="lastDot" :cx="lastDot.x" :cy="lastDot.y" r="4" class="last" />
      </svg>
      <div class="axis">
        <span>{{ shortDate(visible[0].date) }}</span>
        <span class="range-values">{{ formatKg(chart.min) }} – {{ formatKg(chart.max) }}</span>
        <span>{{ shortDate(visible[visible.length - 1].date) }}</span>
      </div>
      <p class="legend">
        <span class="swatch dot-sw"></span> peso do dia
        <span class="swatch trend-sw"></span> tendência (média de 7 dias)
        <template v-if="chart.goalY !== null"><span class="swatch goal-sw"></span> meta</template>
      </p>
    </div>
    <p v-else class="empty">
      Registre seu peso alguns dias para ver a tendência.
      <template v-if="weightStore.profileWeightKg">No cadastro você informou {{ formatKg(weightStore.profileWeightKg) }}.</template>
    </p>

    <div class="stats">
      <div>
        <small>Atual</small>
        <strong>{{ formatKg(weightStore.latest?.weightKg ?? null) }}</strong>
        <small v-if="weightStore.latest">{{ shortDate(weightStore.latest.date) }}</small>
      </div>
      <div>
        <small>Média da semana</small>
        <strong>{{ formatKg(weekWeight?.avgKg ?? null) }}</strong>
        <small v-if="weekWeight?.deltaKg !== null && weekWeight?.deltaKg !== undefined" :class="deltaClass">
          {{ formatDeltaKg(weekWeight.deltaKg) }} vs. anterior
        </small>
        <small v-else>{{ weekWeight?.entries ? 'sem semana anterior' : 'sem registros' }}</small>
      </div>
      <div>
        <small>Meta</small>
        <strong>{{ formatKg(weightStore.goalWeightKg) }}</strong>
        <small v-if="toGoal !== null">{{ toGoal === 0 ? 'atingida' : `faltam ${formatKg(Math.abs(toGoal))}` }}</small>
      </div>
    </div>

    <WeightQuickLog v-if="isCurrentWeek" :date="today" flat />

    <div class="goal-edit">
      <form v-if="editingGoal" @submit.prevent="saveGoal">
        <label class="field">
          <span>Meta de peso (kg)</span>
          <input v-model="goalText" type="text" inputmode="decimal" placeholder="ex.: 70,0" autocomplete="off" />
        </label>
        <div class="goal-actions">
          <button type="submit" class="save" :disabled="!goalValid || savingGoal">Salvar</button>
          <button type="button" class="ghost" @click="editingGoal = false">Cancelar</button>
          <button v-if="weightStore.goalWeightKg" type="button" class="ghost danger" @click="clearGoal">Remover</button>
        </div>
        <p v-if="goalError" class="error" role="alert">{{ goalError }}</p>
      </form>
      <button v-else type="button" class="link" @click="openGoal">
        {{ weightStore.goalWeightKg ? 'Alterar meta de peso' : 'Definir meta de peso' }}
      </button>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useWeightStore } from '../stores/weight';
import { toISODateLocal } from '../utils/date';
import { buildChart, formatDeltaKg, formatKg, movingAverage } from '../utils/weight';
import WeightQuickLog from './WeightQuickLog.vue';

const props = defineProps({
  // weekSummary.weight: { avgKg, entries, prevAvgKg, prevEntries, deltaKg }
  weekWeight: { type: Object, default: null },
  // Em semanas passadas só se consulta; o registro é do dia de hoje.
  isCurrentWeek: { type: Boolean, default: true },
});

const RANGES = [30, 90];
const weightStore = useWeightStore();
const range = ref(30);
const today = computed(() => toISODateLocal());

const editingGoal = ref(false);
const goalText = ref('');
const goalError = ref('');
const savingGoal = ref(false);

onMounted(() => {
  if (!weightStore.loaded) weightStore.load(90);
});

const shortDate = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

// Registros do período escolhido (a data de corte vem do último registro, não de "hoje",
// para o gráfico não esvaziar quando a pessoa fica alguns dias sem pesar).
const visible = computed(() => {
  const entries = weightStore.entries;
  if (!entries.length) return [];
  const cutoff = new Date(`${today.value}T00:00:00Z`).getTime() - range.value * 24 * 60 * 60 * 1000;
  return entries.filter((entry) => new Date(`${entry.date}T00:00:00Z`).getTime() >= cutoff);
});

const chart = computed(() => {
  if (!visible.value.length) return null;
  // A tendência usa todos os registros (o início da janela precisa de dias anteriores).
  const trend = movingAverage(weightStore.entries).filter((point) => visible.value.some((entry) => entry.date === point.date));
  // A meta só entra no gráfico quando está perto dos dados; uma meta distante
  // achataria a tendência (a distância até ela já aparece nos números abaixo).
  const weights = visible.value.map((entry) => entry.weightKg);
  const goal = weightStore.goalWeightKg;
  const nearGoal = goal && goal >= Math.min(...weights) - 3 && goal <= Math.max(...weights) + 3 ? goal : null;
  return buildChart(visible.value, trend, nearGoal);
});
const lastDot = computed(() => (chart.value ? chart.value.dots[chart.value.dots.length - 1] : null));

const toGoal = computed(() => {
  const latest = weightStore.latest?.weightKg;
  const goal = weightStore.goalWeightKg;
  if (latest === undefined || goal === null || goal === undefined) return null;
  return Math.round((latest - goal) * 10) / 10;
});

// Variação semanal na direção da meta (verde) ou contra ela (âmbar).
const deltaClass = computed(() => {
  const delta = props.weekWeight?.deltaKg;
  if (!delta || toGoal.value === null || toGoal.value === 0) return '';
  const wantsDown = toGoal.value > 0;
  return (delta < 0) === wantsDown ? 'good' : 'warn';
});

const headline = computed(() => {
  const delta = props.weekWeight?.deltaKg;
  if (delta === null || delta === undefined) return weightStore.latest ? formatKg(weightStore.latest.weightKg) : 'Acompanhe sua tendência';
  if (delta === 0) return 'Peso estável nesta semana';
  return `${formatDeltaKg(delta)} na média da semana`;
});

const parseKg = (text) => Number(String(text).trim().replace(',', '.'));
const goalValid = computed(() => {
  const value = parseKg(goalText.value);
  return Number.isFinite(value) && value >= 30 && value <= 300;
});

function openGoal() {
  goalText.value = weightStore.goalWeightKg ? String(weightStore.goalWeightKg).replace('.', ',') : '';
  goalError.value = '';
  editingGoal.value = true;
}

async function saveGoal() {
  if (!goalValid.value || savingGoal.value) return;
  savingGoal.value = true;
  goalError.value = (await weightStore.setGoal(parseKg(goalText.value))) || '';
  savingGoal.value = false;
  if (!goalError.value) editingGoal.value = false;
}

async function clearGoal() {
  savingGoal.value = true;
  goalError.value = (await weightStore.setGoal(null)) || '';
  savingGoal.value = false;
  if (!goalError.value) editingGoal.value = false;
}
</script>

<style scoped>
.weight-card {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.75rem;
}

.head h2 {
  margin: 0.125rem 0 0;
  font-size: 1.15rem;
}

.ranges {
  display: inline-flex;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  overflow: hidden;
}

.ranges button {
  min-height: 36px;
  white-space: nowrap;
  padding: 0 0.75rem;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  font: inherit;
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
}

.ranges button.active {
  background: var(--color-primary-light);
  color: var(--color-primary);
}

.chart {
  width: 100%;
  height: auto;
  display: block;
}

.dot {
  fill: var(--color-text-muted);
  opacity: 0.55;
}

.trend {
  fill: none;
  stroke: var(--color-primary);
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.last {
  fill: var(--color-primary);
}

.goal {
  stroke: var(--color-warning, #f59e0b);
  stroke-width: 1.5;
  stroke-dasharray: 5 4;
}

.axis {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  color: var(--color-text-muted);
  font-size: 0.75rem;
}

.legend {
  margin: 0.375rem 0 0;
  color: var(--color-text-muted);
  font-size: 0.75rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.75rem;
}

.swatch {
  display: inline-block;
  vertical-align: middle;
  margin-right: 0.25rem;
}

.dot-sw {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--color-text-muted);
  opacity: 0.55;
}

.trend-sw {
  width: 14px;
  height: 3px;
  border-radius: 2px;
  background: var(--color-primary);
}

.goal-sw {
  width: 14px;
  border-top: 2px dashed var(--color-warning, #f59e0b);
}

.empty {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

.stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.5rem;
}

.stats div {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  padding: 0.625rem 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md, 12px);
}

.stats small {
  color: var(--color-text-muted);
  font-size: 0.72rem;
}

.stats strong {
  font-size: 1rem;
  font-variant-numeric: tabular-nums;
}

.stats .good {
  color: var(--color-success, #10b981);
}

.stats .warn {
  color: var(--color-warning, #f59e0b);
}

.goal-edit form {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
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
  font-size: 1.1rem;
  font-weight: 600;
}

.goal-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.save,
.ghost,
.link {
  min-height: 44px;
  padding: 0 1rem;
  border-radius: var(--radius-full, 999px);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.save {
  border: none;
  background: var(--color-primary);
  color: #fff;
}

.save:disabled {
  opacity: 0.5;
  cursor: default;
}

.ghost {
  border: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text-main);
}

.ghost.danger {
  color: var(--color-danger, #ef4444);
}

.link {
  width: 100%;
  border: 1px dashed var(--color-border-hover, var(--color-border));
  background: transparent;
  color: var(--color-primary);
}

.error {
  margin: 0;
  color: var(--color-danger, #ef4444);
  font-size: 0.85rem;
}
</style>
