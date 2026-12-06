<template>
  <section class="daily-card card">
    <header class="card-header">
      <h2>Totais do dia</h2>
      <span class="unit-note">kcal</span>
    </header>

    <div class="content" aria-live="polite">
      <div class="summary">
        <div class="stat">
          <span class="stat-label">Meta</span>
          <span class="stat-value">{{ fmt(Math.round(target)) }}</span>
          <small v-if="baseTarget && Math.round(baseTarget) !== Math.round(target)" class="stat-sub">
            base {{ fmt(Math.round(baseTarget)) }}
          </small>
        </div>
        <span class="op" aria-hidden="true">−</span>
        <div class="stat">
          <span class="stat-label">Consumido</span>
          <span class="stat-value">{{ fmt(Math.round(totals.kcal || 0)) }}</span>
        </div>
        <span class="op" aria-hidden="true">=</span>
        <div class="stat primary" :class="remaining < 0 ? 'over' : 'under'">
          <span class="stat-label">{{ remaining >= 0 ? 'Restam' : 'Excedeu' }}</span>
          <span class="stat-value">{{ fmt(Math.abs(Math.round(remaining))) }}</span>
        </div>
      </div>

      <div class="progress-bar" role="progressbar" :aria-valuenow="Math.round(totals.kcal || 0)" aria-valuemin="0"
        :aria-valuemax="Math.round(target)">
        <div class="progress-fill" :class="{ 'bg-danger': remaining < 0 }"
          :style="{ width: calcPercent(totals.kcal, target) }"></div>
        <div v-if="baseTarget > 0 && Math.round(baseTarget) !== Math.round(target)" class="base-marker"
          :style="{ left: calcPercent(baseTarget, target) }" :title="`Meta base: ${fmt(Math.round(baseTarget))} kcal`">
        </div>
      </div>

      <p v-if="totals.alcohol_g > 0" class="compensation-note">
        Álcool hoje: <strong>{{ fmt(Math.round(totals.alcohol_g)) }} g</strong> (7 kcal/g, já incluídos nas kcal).
      </p>

      <p v-if="compensation" class="compensation-note">
        <template v-if="compensation.limit === 'floor'">
          A semana passou do orçamento. Para evitar restrição extrema, a meta de hoje ficou no mínimo de 75% da base
          (<strong>{{ formatSigned(compensation.dailyAdjustmentKcal) }} kcal</strong>).
        </template>
        <template v-else-if="compensation.limit === 'ceiling'">
          Sobrou saldo na semana; a meta de hoje ficou no máximo de 125% da base
          (<strong>{{ formatSigned(compensation.dailyAdjustmentKcal) }} kcal</strong>).
        </template>
        <template v-else-if="Math.abs(compensation.dailyAdjustmentKcal) < 0.5">
          Meta base mantida para hoje.
        </template>
        <template v-else>
          Ajuste pelo saldo semanal:
          <strong>{{ formatSigned(compensation.dailyAdjustmentKcal) }} kcal</strong>
          em relação à base, considerando {{ compensation.daysToDistribute }}
          {{ compensation.daysToDistribute > 1 ? 'dias' : 'dia' }} até domingo.
        </template>
        <span v-if="unloggedDays" class="unlogged-note">
          {{ unloggedDays }} {{ unloggedDays > 1 ? 'dias' : 'dia' }} sem registro nesta semana
          {{ unloggedDays > 1 ? 'contam' : 'conta' }} como na meta.
        </span>
      </p>

      <div class="macros-grid">
        <div v-for="macro in macroList" :key="macro.key" class="macro-cell">
          <div class="macro-top">
            <span class="macro-label">{{ macro.label }}</span>
            <span v-if="macro.hasTarget" class="macro-tag" :class="macro.statusClass">{{ macro.statusText }}</span>
          </div>
          <div class="value-wrapper">
            <span class="macro-val">{{ fmt1(macro.value) }} g</span>
            <span v-if="macro.hasTarget" class="macro-target">de {{ fmt(Math.round(macro.target)) }} g</span>
          </div>
          <div v-if="macro.hasTarget" class="progress-bar mini">
            <div class="progress-fill" :class="macro.barClass" :style="{ width: macro.percent }"></div>
          </div>
        </div>
      </div>

      <RouterLink v-if="!hasMacroTargets" to="/week" class="macro-link">
        Definir metas de macros
      </RouterLink>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink } from 'vue-router';

const props = defineProps({
  totals: {
    type: Object,
    required: true,
  },
  target: {
    type: Number,
    default: 0
  },
  baseTarget: {
    type: Number,
    default: 0
  },
  targetMacros: {
    type: Object,
    default: () => ({})
  },
  baseMacros: {
    type: Object,
    default: () => ({})
  },
  compensation: {
    type: Object,
    default: null,
  }
});

const intFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const decFormatter = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt = (value) => intFormatter.format(value || 0);
const fmt1 = (value) => decFormatter.format(value || 0);

const remaining = computed(() =>
  props.compensation?.availableTodayKcal ?? (props.target - (props.totals.kcal || 0))
);
// O aviso só faz sentido para quem já registrou algum dia antes nesta semana.
const unloggedDays = computed(() =>
  props.compensation?.loggedDaysBefore > 0 ? props.compensation.unloggedDaysBefore || 0 : 0,
);

const macroList = computed(() => {
  const map = [
    { key: 'protein_g', label: 'Proteína' },
    { key: 'carbs_g', label: 'Carboidrato' },
    { key: 'fat_g', label: 'Gordura' },
  ];

  return map.map((m) => {
    const value = props.totals?.[m.key] || 0;
    const compensationMacro = props.compensation?.macros?.[m.key];
    const target = Math.max(0, Number(compensationMacro?.rawDailyTarget ?? props.targetMacros?.[m.key] ?? 0));
    const pct = target ? Math.min(120, (value / target) * 100) : 0;
    const status = pct < 90 ? 'faltando' : pct <= 110 ? 'ok' : 'excedeu';
    const statusText = { faltando: 'Falta', ok: 'Na meta', excedeu: 'Excedeu' }[status];

    return {
      ...m,
      value,
      target,
      hasTarget: target > 0,
      percent: `${Math.min(100, pct)}%`,
      barClass: status === 'excedeu' ? 'bg-danger' : status === 'faltando' ? 'bg-warn' : '',
      statusClass: `tag-${status}`,
      statusText,
    };
  });
});

const hasMacroTargets = computed(() => macroList.value.some((m) => m.hasTarget));

function calcPercent(val, target) {
  if (target <= 0) {
    return (val > 0) ? '100%' : '0%';
  }
  return Math.min(100, (val || 0) / target * 100) + '%';
}

function formatSigned(value) {
  const rounded = Math.round(Number(value || 0));
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}
</script>

<style scoped>
.daily-card {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.card-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.card-header h2 {
  margin: 0;
  font-size: 0.8rem;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.unit-note {
  font-size: 0.8rem;
  color: var(--color-text-light);
}

.content {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

/* Meta − Consumido = Restam */
.summary {
  display: grid;
  grid-template-columns: 1fr auto 1fr auto 1.35fr;
  align-items: center;
  gap: 0.5rem;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
}

.stat-label {
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.stat-value {
  font-size: 1.75rem;
  font-weight: 700;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-main);
}

.stat-sub {
  font-size: 0.75rem;
  color: var(--color-text-light);
}

.op {
  font-size: 1.25rem;
  color: var(--color-text-light);
}

.stat.primary {
  padding: 0.75rem 0.875rem;
  border-radius: var(--radius-md);
}

.stat.primary .stat-value {
  font-size: 2.25rem;
  font-weight: 800;
}

.stat.primary.under {
  background: var(--color-success-bg);
}

.stat.primary.under .stat-label,
.stat.primary.under .stat-value {
  color: var(--color-success);
}

.stat.primary.over {
  background: var(--color-danger-bg);
}

.stat.primary.over .stat-label,
.stat.primary.over .stat-value {
  color: var(--color-danger);
}

.progress-bar {
  position: relative;
  height: 8px;
  border-radius: var(--radius-full);
  background: var(--color-border);
}

.progress-bar.mini {
  height: 4px;
}

.progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--color-primary);
  transition: width 0.3s ease;
}

.base-marker {
  position: absolute;
  top: -3px;
  bottom: -3px;
  width: 2px;
  transform: translateX(-50%);
  border-radius: 1px;
  background: var(--color-text-main);
  opacity: 0.6;
}

.bg-warn {
  background: var(--color-warning) !important;
}

.bg-danger {
  background: var(--color-danger) !important;
}

.compensation-note {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.85rem;
  line-height: 1.45;
}

.unlogged-note {
  display: block;
  margin-top: 0.25rem;
  color: var(--color-warning);
}

.macros-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.75rem;
}

.macro-cell {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  min-width: 0;
  padding: 0.75rem;
  border-radius: var(--radius-md);
  background: var(--color-bg-body);
}

.macro-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  min-height: 22px;
}

.macro-label {
  font-size: 0.85rem;
  color: var(--color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.macro-tag {
  flex-shrink: 0;
  padding: 1px 8px;
  border-radius: var(--radius-full);
  font-size: 0.7rem;
  font-weight: 700;
}

.tag-ok {
  background: var(--color-success-bg);
  color: var(--color-success);
}

.tag-faltando {
  background: var(--color-warning-bg);
  color: var(--color-warning);
}

.tag-excedeu {
  background: var(--color-danger-bg);
  color: var(--color-danger);
}

.value-wrapper {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.125rem 0.375rem;
}

.macro-val {
  font-size: 1.15rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.macro-target {
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.macro-link {
  align-self: flex-start;
  font-size: 0.875rem;
  font-weight: 600;
}

@media (max-width: 640px) {
  .summary {
    grid-template-columns: 1fr 1fr;
    row-gap: 0.75rem;
  }

  .summary > .op {
    display: none;
  }

  .summary > .stat.primary {
    grid-column: 1 / -1;
    flex-direction: row;
    align-items: baseline;
    justify-content: space-between;
  }

  .stat-value {
    font-size: 1.5rem;
  }

  .stat.primary .stat-value {
    font-size: 2rem;
  }

  .macros-grid {
    gap: 0.5rem;
  }

  .macro-cell {
    padding: 0.625rem;
  }

  .macro-tag {
    display: none;
  }
}
</style>
