<template>
  <div class="draft" :class="message.draftStatus">
    <template v-if="message.draftStatus === 'pending' && draft">
      <p class="when">{{ dayLabel }}</p>
      <ul class="items">
        <li v-for="(item, index) in draft.items" :key="index">
          <div class="main">
            <span class="meal">{{ MEALS[item.meal] || 'Outro' }}</span>
            <span class="name">{{ item.label }}</span>
            <small>
              {{ formatNumber(item.quantity) }} {{ formatUnit(item.unit, item.quantity) }}
              <template v-if="item.approx_amount && item.unit !== 'g' && item.unit !== 'ml'"> · ≈ {{ formatNumber(item.approx_amount) }} g</template>
              <span v-if="item.estimated" class="badge">estimativa</span>
            </small>
          </div>
          <strong class="kcal">{{ formatNumber(item.kcal) }} kcal</strong>
        </li>
        <li v-for="(removal, index) in draft.removals" :key="`r${index}`" class="removal">
          <div class="main">
            <span class="meal">Remover</span>
            <span class="name">{{ removal.label }}</span>
          </div>
          <strong class="kcal">−{{ formatNumber(removal.kcal) }} kcal</strong>
        </li>
        <li v-for="(update, index) in draft.updates || []" :key="`u${index}`" class="removal">
          <div class="main">
            <span class="meal">Alterar</span>
            <span class="name">{{ update.label }}</span>
            <small>{{ formatNumber(update.quantity_before) }} → {{ formatNumber(update.quantity_after) }} {{ formatUnit(update.unit, update.quantity_after) }}</small>
          </div>
          <strong class="kcal">{{ formatNumber(update.kcal_before) }} → {{ formatNumber(update.kcal_after) }} kcal</strong>
        </li>
        <li v-if="draft.weight_kg" class="weight">
          <div class="main">
            <span class="meal">Peso</span>
            <span class="name">{{ String(draft.weight_kg).replace('.', ',') }} kg</span>
          </div>
        </li>
      </ul>

      <div v-if="draft.items.length || draft.updates?.length" class="totals">
        <span v-if="draft.items.length">
          <strong>{{ formatNumber(draft.totals.kcal) }} kcal</strong>
          · P {{ formatNumber(draft.totals.protein_g) }} g · C {{ formatNumber(draft.totals.carbs_g) }} g · G {{ formatNumber(draft.totals.fat_g) }} g
        </span>
        <small>O dia vai de {{ formatNumber(draft.day_kcal_before) }} para {{ formatNumber(draft.day_kcal_after) }} kcal.</small>
      </div>

      <div class="actions">
        <button type="button" class="confirm" :disabled="busy" @click="$emit('confirm')">
          <Check :size="18" aria-hidden="true" /> Confirmar
        </button>
        <button type="button" class="discard" :disabled="busy" @click="$emit('discard')">Descartar</button>
      </div>
      <p class="hint">Quer mudar algo? Responda na conversa, por exemplo “foram 2 pães”.</p>
    </template>

    <p v-else-if="message.draftStatus === 'confirmed'" class="status ok">
      <CheckCircle2 :size="18" aria-hidden="true" />
      <span>
        Registrado no diário.
        <template v-if="message.confirmed"> O dia está em {{ formatNumber(message.confirmed.day_totals.kcal) }} kcal.</template>
      </span>
    </p>
    <p v-else-if="message.draftStatus === 'discarded'" class="status">Rascunho descartado.</p>
    <p v-else-if="message.draftStatus === 'superseded'" class="status">Substituído por um rascunho mais novo.</p>
    <p v-else class="status">Este rascunho expirou. Peça de novo se quiser registrar.</p>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { Check, CheckCircle2 } from '@lucide/vue';
import { formatUnit } from '../utils/units';
import { formatDateBR, toISODateLocal } from '../utils/date';

const props = defineProps({
  message: { type: Object, required: true },
  busy: { type: Boolean, default: false },
});
defineEmits(['confirm', 'discard']);

const MEALS = { breakfast: 'Café', lunch: 'Almoço', snack: 'Lanche', dinner: 'Jantar', supper: 'Ceia', other: 'Outro' };

const draft = computed(() => props.message.draft);
const dayLabel = computed(() => {
  const date = draft.value?.date;
  if (!date) return '';
  return date === toISODateLocal() ? 'Para hoje' : `Para ${formatDateBR(date)}`;
});

function formatNumber(value) {
  return Math.round(Number(value) || 0).toLocaleString('pt-BR');
}
</script>

<style scoped>
.draft {
  margin-top: 0.5rem;
  padding: 0.875rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-body);
}

.draft.pending {
  border-color: var(--color-primary);
}

.when {
  margin: 0 0 0.5rem;
  color: var(--color-text-muted);
  font-size: 0.8rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.items {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.items li {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
}

.main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.meal {
  color: var(--color-primary);
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
}

.name {
  font-weight: 600;
}

small {
  color: var(--color-text-muted);
  font-size: 0.8rem;
}

.kcal {
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
  font-size: 0.9rem;
}

.removal .kcal,
.removal .meal {
  color: var(--color-danger);
}

.badge {
  margin-left: 0.375rem;
  padding: 0.05rem 0.4rem;
  border-radius: var(--radius-full);
  background: var(--color-warning-bg);
  color: var(--color-warning);
  font-size: 0.7rem;
  font-weight: 700;
}

.totals {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--color-border);
  font-size: 0.9rem;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.875rem;
}

.confirm,
.discard {
  min-height: 44px;
  border-radius: var(--radius-full);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.confirm {
  display: inline-flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  padding: 0 1rem;
  border: none;
  background: var(--color-primary);
  color: #fff;
}

.discard {
  padding: 0 1rem;
  border: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text-main);
}

button:disabled {
  opacity: 0.55;
  cursor: default;
}

.hint {
  margin: 0.625rem 0 0;
  color: var(--color-text-muted);
  font-size: 0.8rem;
}

.status {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

.status.ok {
  color: var(--color-primary-dark);
}
</style>
