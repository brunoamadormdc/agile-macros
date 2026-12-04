<template>
  <section class="week-summary card">
    <!-- Orçamento da semana -->
    <div class="hero">
      <p class="eyebrow">{{ isCurrentWeek ? 'Orçamento da semana' : 'Resultado da semana' }}</p>
      <p v-if="!isCurrentWeek && !loggedDays" class="hero-value empty">
        —
        <small>sem registros nesta semana</small>
      </p>
      <p v-else class="hero-value" :class="remaining >= 0 ? 'under' : 'over'">
        {{ fmt(Math.abs(Math.round(remaining))) }}
        <small>kcal {{ remaining >= 0 ? 'restantes' : 'acima da meta' }}</small>
      </p>
      <div class="progress-bar" role="progressbar" :aria-valuenow="Math.round(consumed)" aria-valuemin="0"
        :aria-valuemax="Math.round(target)">
        <div class="progress-fill" :class="{ 'bg-danger': remaining < 0 }" :style="{ width: progress }"></div>
      </div>
      <p class="muted hero-sub">
        {{ fmt(Math.round(consumed)) }} de {{ fmt(Math.round(target)) }} kcal
        <template v-if="isCurrentWeek && compensation"> · {{ daysLeftText }}</template>
      </p>
    </div>

    <!-- Indicadores -->
    <div class="stats">
      <div class="stat">
        <span class="stat-label">Média por dia</span>
        <span class="stat-value">{{ loggedDays ? fmt(Math.round(projection.avgPerLoggedDay)) : '—' }}</span>
        <span class="stat-sub">{{ loggedDaysText }}</span>
      </div>
      <div v-if="isCurrentWeek && compensation" class="stat">
        <span class="stat-label">Meta de hoje</span>
        <span class="stat-value">{{ fmt(Math.round(compensation.rawDailyTargetKcal)) }}</span>
        <span class="stat-sub">base {{ fmt(Math.round(compensation.baseDailyKcal)) }}</span>
      </div>
      <div v-if="loggedDays" class="stat">
        <span class="stat-label">{{ isCurrentWeek ? 'Projeção da semana' : 'Total da semana' }}</span>
        <span class="stat-value">{{ fmt(Math.round(isCurrentWeek ? projection.projectedWeekKcal : consumed)) }}</span>
        <span class="stat-sub" :class="projectionDiff >= 0 ? 'good' : 'bad'">{{ projectionText }}</span>
      </div>
    </div>

    <p v-if="isCurrentWeek && compensation && compensationText" class="note">{{ compensationText }}</p>
    <p v-if="isCurrentWeek && !loggedDays" class="note">
      Registre alguns dias para ver a média e a projeção da semana.
    </p>

    <!-- Dia a dia -->
    <div class="days-section">
      <h3>Dia a dia</h3>
      <div class="days">
        <RouterLink v-for="day in dayBars" :key="day.date" :to="`/day/${day.date}`" class="day"
          :class="{ today: day.isToday, empty: !day.logged }"
          :aria-label="`${day.long}: ${day.logged ? fmt(Math.round(day.kcal)) + ' kcal' : 'sem registro'}`">
          <span class="day-kcal">{{ day.logged ? fmt(Math.round(day.kcal)) : '—' }}</span>
          <span class="bar-track">
            <span class="bar" :class="day.barClass" :style="{ height: day.height }"></span>
            <span v-if="baseline" class="baseline" :style="{ bottom: baseline }"></span>
          </span>
          <span class="day-name">{{ day.short }}</span>
          <span class="day-num">{{ day.num }}</span>
        </RouterLink>
      </div>
      <p class="legend muted"><span class="legend-line"></span> meta base por dia ({{ fmt(Math.round(baseDaily)) }} kcal)</p>
    </div>

    <!-- Macros -->
    <div class="macros-section">
      <div class="macros-head">
        <h3>Macros por dia</h3>
        <span class="muted">média dos dias registrados</span>
      </div>
      <div v-if="loggedDays" class="macros">
        <div v-for="macro in macroList" :key="macro.key" class="macro">
          <div class="macro-line">
            <span class="macro-label">{{ macro.label }}</span>
            <span class="macro-value">
              {{ fmt(Math.round(macro.value)) }} g
              <small v-if="macro.target">de {{ fmt(Math.round(macro.target)) }} g</small>
            </span>
          </div>
          <div v-if="macro.target" class="progress-bar mini">
            <div class="progress-fill" :class="macro.barClass" :style="{ width: macro.percent }"></div>
          </div>
        </div>
      </div>
      <p v-else class="muted">Os macros aparecem depois do primeiro registro.</p>
      <button v-if="!hasMacroTargets" type="button" class="link-btn" @click="$emit('edit-target')">
        Definir metas de macros
      </button>
      <p v-else-if="showKcalWarning" class="warning">
        A meta calórica da semana já foi ultrapassada; completar macros que faltam pode piorar o saldo de kcal.
      </p>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { toISODateLocal } from '../utils/date';

const props = defineProps({
  weekSummary: { type: Object, required: true },
  isCurrentWeek: { type: Boolean, default: true },
});

defineEmits(['edit-target']);

const intFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const fmt = (value) => intFormatter.format(value || 0);

const compensation = computed(() => props.weekSummary.compensation || null);
const projection = computed(() => props.weekSummary.projection || {});
const target = computed(() => props.weekSummary.targetWeek?.kcal || 0);
const consumed = computed(() => props.weekSummary.weekTotal?.kcal || 0);
const remaining = computed(() => target.value - consumed.value);
const progress = computed(() =>
  `${target.value > 0 ? Math.min(100, (consumed.value / target.value) * 100) : 0}%`,
);
const baseDaily = computed(() => props.weekSummary.baseDailyKcal || target.value / 7);
const loggedDays = computed(() => props.weekSummary.days?.filter((day) => day.logged).length || 0);

const daysLeftText = computed(() => {
  const days = compensation.value?.daysToDistribute ?? 0;
  return `${days} ${days === 1 ? 'dia' : 'dias'} restantes, contando hoje`;
});

const loggedDaysText = computed(() => {
  const count = loggedDays.value;
  if (!count) return 'nenhum dia registrado';
  return `${count} ${count === 1 ? 'dia registrado' : 'dias registrados'}`;
});

const projectionDiff = computed(() => target.value - projection.value.projectedWeekKcal);
const projectionText = computed(() => {
  if (!props.isCurrentWeek) {
    return remaining.value >= 0
      ? `${fmt(Math.round(remaining.value))} abaixo da meta`
      : `${fmt(Math.round(-remaining.value))} acima da meta`;
  }
  const diff = Math.round(projectionDiff.value);
  return diff >= 0 ? `${fmt(diff)} abaixo da meta` : `${fmt(-diff)} acima da meta`;
});

const compensationText = computed(() => {
  const c = compensation.value;
  if (!c) return '';
  const adjustment = Math.round(c.dailyAdjustmentKcal);
  const signed = adjustment > 0 ? `+${adjustment}` : `${adjustment}`;
  let text;
  if (c.limit === 'floor') {
    text = `A semana passou do orçamento; a meta de hoje ficou no mínimo de 75% da base (${signed} kcal).`;
  } else if (c.limit === 'ceiling') {
    text = `Sobrou saldo; a meta de hoje ficou no máximo de 125% da base (${signed} kcal).`;
  } else if (Math.abs(adjustment) < 1) {
    text = 'A meta de hoje segue a base.';
  } else {
    text = `Ajuste pelo saldo semanal: ${signed} kcal em relação à base.`;
  }
  if (c.loggedDaysBefore > 0 && c.unloggedDaysBefore > 0) {
    const n = c.unloggedDaysBefore;
    text += ` ${n} ${n > 1 ? 'dias' : 'dia'} sem registro ${n > 1 ? 'contam' : 'conta'} como na meta.`;
  }
  return text;
});

const weekdayShort = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });
const weekdayLong = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

const dayBars = computed(() => {
  const days = props.weekSummary.days || [];
  const today = toISODateLocal();
  const max = Math.max(baseDaily.value * 1.5, ...days.map((day) => day.kcal || 0), 1);
  return days.map((day) => {
    const [y, m, d] = day.date.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const kcal = day.kcal || 0;
    return {
      date: day.date,
      logged: day.logged,
      kcal,
      isToday: day.date === today,
      short: weekdayShort.format(date).replace('.', ''),
      long: weekdayLong.format(date),
      num: String(d).padStart(2, '0'),
      height: `${Math.max((kcal / max) * 100, day.logged ? 3 : 0)}%`,
      barClass: kcal > baseDaily.value * 1.25 ? 'warn' : '',
    };
  });
});

const baseline = computed(() => {
  const days = props.weekSummary.days || [];
  const max = Math.max(baseDaily.value * 1.5, ...days.map((day) => day.kcal || 0), 1);
  return baseDaily.value > 0 ? `${(baseDaily.value / max) * 100}%` : '';
});

const macroList = computed(() => {
  const targetWeek = props.weekSummary.targetWeek || {};
  const totals = props.weekSummary.weekTotal || {};
  const days = Math.max(loggedDays.value, 1);
  return [
    { key: 'protein_g', label: 'Proteína' },
    { key: 'carbs_g', label: 'Carboidrato' },
    { key: 'fat_g', label: 'Gordura' },
  ].map((m) => {
    const value = (totals[m.key] || 0) / days;
    const dailyTarget = (targetWeek[m.key] || 0) / 7;
    const pct = dailyTarget ? (value / dailyTarget) * 100 : 0;
    return {
      ...m,
      value,
      target: dailyTarget,
      percent: `${Math.min(100, pct)}%`,
      barClass: pct > 110 ? 'bg-danger' : pct < 90 ? 'bg-warn' : '',
    };
  });
});

const hasMacroTargets = computed(() => macroList.value.some((m) => m.target > 0));
const showKcalWarning = computed(() =>
  remaining.value < 0 && macroList.value.some((m) => m.target > 0 && m.value < m.target * 0.9),
);
</script>

<style scoped>
.week-summary {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.hero {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.eyebrow {
  margin: 0;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.hero-value {
  margin: 0;
  font-size: 2.75rem;
  font-weight: 800;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
}

.hero-value small {
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.hero-value.under {
  color: var(--color-success);
}

.hero-value.over {
  color: var(--color-danger);
}

.hero-sub {
  margin: 0;
  font-size: 0.875rem;
}

.progress-bar {
  height: 8px;
  border-radius: var(--radius-full);
  background: var(--color-border);
  overflow: hidden;
}

.progress-bar.mini {
  height: 4px;
}

.progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--color-primary);
}

.bg-danger {
  background: var(--color-danger) !important;
}

.bg-warn {
  background: var(--color-warning) !important;
}

.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 0.75rem;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  padding: 0.75rem;
  border-radius: var(--radius-md);
  background: var(--color-bg-body);
}

.stat-label {
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.stat-value {
  font-size: 1.5rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.stat-sub {
  font-size: 0.75rem;
  color: var(--color-text-light);
}

.stat-sub.good {
  color: var(--color-success);
}

.stat-sub.bad {
  color: var(--color-danger);
}

.note {
  margin: -0.5rem 0 0;
  font-size: 0.85rem;
  line-height: 1.45;
  color: var(--color-text-muted);
}

h3 {
  margin: 0;
  font-size: 0.95rem;
}

.days-section,
.macros-section {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 0.25rem;
}

.day {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.25rem;
  padding: 0.375rem 0.125rem;
  border-radius: var(--radius-md);
  color: var(--color-text-main);
  text-decoration: none;
}

.day:hover,
.day:focus-visible {
  background: var(--color-bg-body);
}

.day.today {
  outline: 1px solid var(--color-primary);
}

.day-kcal {
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-muted);
}

.day.empty .day-kcal {
  color: var(--color-text-light);
}

.bar-track {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  width: 100%;
  height: 96px;
}

.bar {
  width: 60%;
  max-width: 28px;
  border-radius: 4px 4px 0 0;
  background: var(--color-primary);
}

.bar.warn {
  background: var(--color-warning);
}

.baseline {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px dashed var(--color-text-light);
  pointer-events: none;
}

.day-name {
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: capitalize;
}

.day-num {
  font-size: 0.7rem;
  color: var(--color-text-muted);
}

.legend {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
  font-size: 0.75rem;
}

.legend-line {
  width: 16px;
  border-top: 1px dashed var(--color-text-light);
}

.macros-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.macros-head .muted {
  font-size: 0.8rem;
}

.macros {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.macro {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.macro-line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}

.macro-label {
  font-size: 0.9rem;
  color: var(--color-text-muted);
}

.macro-value {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.macro-value small {
  font-weight: 400;
  color: var(--color-text-muted);
}

.link-btn {
  align-self: flex-start;
  padding: 0.5rem 0;
  border: none;
  background: transparent;
  color: var(--color-primary);
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
}

.warning {
  margin: 0;
  font-size: 0.85rem;
  color: var(--color-warning);
}

@media (max-width: 480px) {
  .hero-value {
    font-size: 2.25rem;
  }

  .bar-track {
    height: 80px;
  }
}
</style>
