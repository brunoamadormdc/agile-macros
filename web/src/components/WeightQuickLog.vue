<template>
  <section class="weight-log" :class="{ card: !flat }" aria-label="Peso">
    <form v-if="editing" class="edit" @submit.prevent="save">
      <label class="field">
        <span>Peso {{ dayLabel }} (kg)</span>
        <input ref="input" v-model="text" type="text" inputmode="decimal" :placeholder="placeholder" autocomplete="off"
          aria-label="Peso em quilos" />
      </label>
      <div class="actions">
        <button type="submit" class="save" :disabled="saving || !valid">{{ saving ? 'Salvando…' : 'Salvar' }}</button>
        <button type="button" class="ghost" @click="cancel">Cancelar</button>
        <button v-if="current !== undefined" type="button" class="ghost danger" :disabled="saving" @click="remove">
          Remover
        </button>
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </form>

    <div v-else class="row">
      <Scale class="icon" :size="20" aria-hidden="true" />
      <div class="info">
        <strong>Peso {{ dayLabel }}</strong>
        <small v-if="current === undefined">{{ hint }}</small>
      </div>
      <template v-if="current !== undefined">
        <b class="value">{{ formatKg(current) }}</b>
        <button type="button" class="link" @click="open">Editar</button>
      </template>
      <button v-else type="button" class="link" @click="open">Registrar</button>
    </div>
  </section>
</template>

<script setup>
import { Scale } from '@lucide/vue';
import { computed, nextTick, ref } from 'vue';
import { useWeightStore } from '../stores/weight';
import { formatDateBR, toISODateLocal } from '../utils/date';
import { formatKg } from '../utils/weight';

const props = defineProps({
  // Dia do registro (YYYY-MM-DD)
  date: { type: String, required: true },
  // Sem cartão próprio (quando já está dentro de outro)
  flat: { type: Boolean, default: false },
});

const weightStore = useWeightStore();
const editing = ref(false);
const text = ref('');
const saving = ref(false);
const error = ref('');
const input = ref(null);

const dayLabel = computed(() => (props.date === toISODateLocal() ? 'de hoje' : `de ${formatDateBR(props.date)}`));
const current = computed(() => weightStore.byDate[props.date]);

// Último peso registrado (ou o do cadastro) serve de referência para digitar menos.
const reference = computed(() => weightStore.latest?.weightKg ?? weightStore.profileWeightKg ?? null);
const placeholder = computed(() => (reference.value ? String(reference.value).replace('.', ',') : 'ex.: 72,5'));
const hint = computed(() => {
  if (weightStore.latest) return `Último: ${formatKg(weightStore.latest.weightKg)} em ${formatDateBR(weightStore.latest.date)}`;
  if (weightStore.profileWeightKg) return `No cadastro: ${formatKg(weightStore.profileWeightKg)}`;
  return 'Acompanhe a tendência pela balança';
});

// Aceita vírgula (teclado numérico brasileiro).
const parsed = computed(() => Number(String(text.value).trim().replace(',', '.')));
const valid = computed(() => Number.isFinite(parsed.value) && parsed.value >= 30 && parsed.value <= 300);

async function open() {
  text.value = current.value !== undefined ? String(current.value).replace('.', ',') : '';
  error.value = '';
  editing.value = true;
  await nextTick();
  input.value?.focus();
}

function cancel() {
  editing.value = false;
}

async function save() {
  if (!valid.value || saving.value) return;
  saving.value = true;
  error.value = (await weightStore.save(props.date, parsed.value)) || '';
  saving.value = false;
  if (!error.value) editing.value = false;
}

async function remove() {
  saving.value = true;
  error.value = (await weightStore.remove(props.date)) || '';
  saving.value = false;
  if (!error.value) editing.value = false;
}
</script>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.icon {
  flex-shrink: 0;
  color: var(--color-primary);
}

.info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.info small {
  color: var(--color-text-muted);
  font-size: 0.8rem;
}

.value {
  font-variant-numeric: tabular-nums;
}

.link {
  min-height: 40px;
  padding: 0 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full, 999px);
  background: transparent;
  color: var(--color-primary);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.edit {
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

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.save,
.ghost {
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

.error {
  margin: 0;
  color: var(--color-danger, #ef4444);
  font-size: 0.85rem;
}
</style>
