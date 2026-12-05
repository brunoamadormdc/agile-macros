<template>
  <section v-if="visible" class="checklist card" aria-label="Primeiros passos">
    <header class="head">
      <div>
        <p class="eyebrow">Primeiros passos</p>
        <h2>{{ doneCount }} de {{ items.length }} concluídos</h2>
      </div>
      <button type="button" class="close" aria-label="Dispensar" @click="dismiss">
        <X :size="18" aria-hidden="true" />
      </button>
    </header>

    <div class="bar" role="progressbar" :aria-valuenow="doneCount" aria-valuemin="0" :aria-valuemax="items.length">
      <div class="fill" :style="{ width: `${(doneCount / items.length) * 100}%` }"></div>
    </div>

    <ul class="items">
      <li v-for="item in items" :key="item.key" :class="{ done: item.done }">
        <span class="mark" aria-hidden="true"><Check v-if="item.done" :size="14" /></span>
        <component :is="item.done ? 'span' : 'button'" class="item-text" :type="item.done ? undefined : 'button'"
          @click="item.done ? null : item.action()">
          {{ item.label }}
          <small v-if="item.hint">{{ item.hint }}</small>
        </component>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { Check, X } from '@lucide/vue';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { getOnboarding, updateOnboarding } from '../services/api';

const emit = defineEmits(['add-food']);
const router = useRouter();

const state = ref(null);
const dismissed = ref(false);

// Recarrega quando o diário muda (ex.: depois de registrar um item).
async function load() {
  try {
    state.value = await getOnboarding();
  } catch {
    state.value = null;
  }
}

const items = computed(() => {
  const steps = state.value?.steps;
  if (!steps) return [];
  return [
    { key: 'target', label: 'Defina sua meta semanal', done: steps.target, action: () => router.push('/welcome') },
    { key: 'first', label: 'Registre seu primeiro alimento', done: steps.firstItem, action: () => emit('add-food') },
    {
      key: 'days',
      label: `Registre ${steps.loggedDaysGoal} dias`,
      hint: `${Math.min(steps.loggedDays, steps.loggedDaysGoal)} de ${steps.loggedDaysGoal}`,
      done: steps.loggedDays >= steps.loggedDaysGoal,
      action: () => emit('add-food'),
    },
  ];
});

const doneCount = computed(() => items.value.filter((item) => item.done).length);
const visible = computed(
  () => !dismissed.value && state.value && !state.value.checklistDismissed && items.value.length && doneCount.value < items.value.length,
);

async function dismiss() {
  dismissed.value = true;
  try {
    await updateOnboarding('dismiss_checklist');
  } catch {
    // dispensar é só visual; tenta de novo na próxima visita
  }
}

onMounted(load);
defineExpose({ reload: load });
</script>

<style scoped>
.checklist {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.5rem;
}

.head h2 {
  margin: 0.125rem 0 0;
  font-size: 1.05rem;
}

.close {
  display: inline-flex;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  padding: 0.25rem;
}

.bar {
  height: 6px;
  border-radius: 999px;
  background: var(--color-border);
  overflow: hidden;
}

.fill {
  height: 100%;
  background: var(--color-primary);
  transition: width 0.3s ease;
}

.items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.items li {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 44px;
}

.mark {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 2px solid var(--color-border-hover, var(--color-border));
  border-radius: 50%;
  color: #fff;
}

.done .mark {
  background: var(--color-primary);
  border-color: var(--color-primary);
}

.item-text {
  flex: 1;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  font-weight: 600;
  text-align: left;
  color: var(--color-text-main);
}

button.item-text {
  cursor: pointer;
  color: var(--color-primary);
}

.done .item-text {
  color: var(--color-text-muted);
  text-decoration: line-through;
}

.item-text small {
  color: var(--color-text-muted);
  font-weight: 500;
  text-decoration: none;
}
</style>
