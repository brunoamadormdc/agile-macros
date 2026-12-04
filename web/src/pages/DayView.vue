<template>
  <section class="page">
    <DatePickerSimple :model-value="currentDate" :logged-dates="loggedDates"
      @update:model-value="onDateChange" />

    <div v-if="showSkeleton" class="stack skeleton-container">
      <!-- Totals Card Skeleton -->
      <section class="card skeleton-card">
        <div class="skeleton-tabs-row">
          <div class="skeleton-tab"></div>
          <div class="skeleton-tab"></div>
        </div>
        <div class="skeleton-header"></div>
        <div class="skeleton-stat-main"></div>
        <div class="skeleton-bar-large"></div>
        <div class="skeleton-macros-row">
          <div class="skeleton-macro-col"></div>
          <div class="skeleton-macro-col"></div>
          <div class="skeleton-macro-col"></div>
        </div>
      </section>

      <!-- Main Content Skeleton -->
      <section class="card skeleton-card">
        <div class="skeleton-tabs-row" style="margin-bottom: 2rem;">
          <div class="skeleton-tab large"></div>
          <div class="skeleton-tab large"></div>
          <div class="skeleton-tab large"></div>
        </div>

        <!-- List items simulation -->
        <div class="skeleton-list-item"></div>
        <div class="skeleton-list-item"></div>
        <div class="skeleton-list-item"></div>
      </section>
    </div>

    <div v-else-if="diaryStore.error || weekStore.error" class="error">
      {{ diaryStore.error || weekStore.error }}
    </div>
    <div v-else class="stack">
      <section class="today-overview">
        <DayTotalsCard :totals="diaryTotals"
          :target="weekStore.weekSummary?.compensation?.rawDailyTargetKcal ?? weekStore.weekSummary?.dailyTargetKcal ?? 0"
          :target-macros="weekStore.weekSummary?.dailyTargetMacros || {}"
          :base-target="weekStore.weekSummary?.compensation?.baseDailyKcal ?? weekStore.weekSummary?.baseDailyKcal ?? 0"
          :base-macros="weekStore.weekSummary?.baseDailyMacros || {}"
          :compensation="weekStore.weekSummary?.compensation || null" />
      </section>

      <!-- Main Content Tabs -->
      <section class="today-diary">
        <header class="diary-head">
          <div>
            <p class="eyebrow">Registro de hoje</p>
            <h2>Refeições</h2>
          </div>
          <div class="diary-head-actions">
            <button class="copy-trigger" type="button" @click="mainTab = mainTab === 'copy' ? 'list' : 'copy'">
              Copiar
            </button>
            <button class="btn add-trigger" type="button" @click="openSheet()">+ Adicionar</button>
          </div>
        </header>

        <div v-if="isFirstRun" class="first-run">
          <div>
            <h3>Registre a sua primeira refeição</h3>
            <p class="muted">
              Busque entre mais de 14 mil alimentos brasileiros. Depois do primeiro registro, o saldo da sua semana
              começa a funcionar.
            </p>
          </div>
          <button class="btn first-run-btn" type="button" @click="openSheet()">+ Adicionar alimento</button>
        </div>

        <!-- Copy / Tools Section -->
        <div v-show="mainTab === 'copy'" class="copy-panel">
          <div class="copy-body">
            <header class="copy-head">
              <div>
                <p class="eyebrow">Automatizar semana</p>
                <h2>Copiar itens para intervalo</h2>
                <p class="muted">
                  Duplica os itens de <strong>{{ formatDateBR(currentDate) }}</strong> para um período escolhido.
                </p>
              </div>
              <div class="chip subtle">Seguro: não altera o dia de origem</div>
            </header>

            <!-- Selection List -->
            <div class="selection-box">
              <div class="selection-header">
                <span class="selection-title">Selecione os itens ({{ selectedIndices.length }}/{{ diaryItems.length
                  }})</span>
                <div class="selection-controls">
                  <button type="button" class="btn-link" @click="selectAll">Todos</button>
                  <button type="button" class="btn-link" @click="selectNone">Nenhum</button>
                </div>
              </div>
              <div class="selection-list">
                <label v-for="(item, index) in diaryItems" :key="index" class="selection-item"
                  :class="{ checked: selectedIndices.includes(index) }">
                  <input type="checkbox" :value="index" v-model="selectedIndices">
                  <span class="item-info">
                    <strong>{{ item.label }}</strong>
                    <small>{{ item.qty }} {{ item.unit }} • {{ Math.round(item.kcal) }} kcal</small>
                  </span>
                </label>
              </div>
            </div>

            <div class="copy-grid">
              <DatePickerInput v-model="copyStart" label="Data inicial" placeholder="dd/mm/aaaa" />
              <DatePickerInput v-model="copyEnd" label="Data final" placeholder="dd/mm/aaaa" />
            </div>

            <label class="checkbox copy-check">
              <input v-model="copyOverwrite" type="checkbox" />
              Sobrescrever itens existentes no intervalo
            </label>

            <div class="copy-actions">
              <button class="btn ghost" type="button" @click="copyStart = ''; copyEnd = ''">
                Limpar datas
              </button>
              <button class="btn primary" type="button" :disabled="!canCopyRange" @click="handleCopyRange">
                Copiar itens
              </button>
            </div>
          </div>
        </div>

        <!-- Diary List Section -->
        <div class="diary-items">
          <ItemsList :items="diaryItems" :yesterday="yesterdayMeals" @remove="handleRemove" @edit="openEdit"
            @duplicate="handleDuplicate" @add-to-meal="openSheet" @repeat-meal="repeatYesterday" />
        </div>
      </section>
    </div>

    <AddFoodSheet v-model:meal="sheetMeal" :open="sheetOpen" :edit-item="editingItem" :submit="submitItem"
      @close="sheetOpen = false" />
  </section>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useToast } from 'vue-toastification';
import { useRouter } from 'vue-router';
import { useDiaryStore } from '../stores/diary';
import { useWeekStore } from '../stores/week';
import DatePickerSimple from '../components/DatePickerSimple.vue';
import DatePickerInput from '../components/DatePickerInput.vue';
import DayTotalsCard from '../components/DayTotalsCard.vue';
import WeekProjectionCard from '../components/WeekProjectionCard.vue';
import ItemsList from '../components/ItemsList.vue';
import UndoToast from '../components/UndoToast.vue';
import AddFoodSheet from '../components/AddFoodSheet.vue';
import { formatDateBR, shiftISODate } from '../utils/date';
import { getDiary } from '../services/api';

const props = defineProps({
  date: {
    type: String,
    required: true,
  },
});

const router = useRouter();
const diaryStore = useDiaryStore();
const weekStore = useWeekStore();
const toast = useToast();

const currentDate = computed(() => props.date);
const diaryItems = computed(() => diaryStore.diary?.items || []);
const diaryTotals = computed(() => diaryStore.diary?.totals || { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
const copyStart = ref('');
const copyEnd = ref('');
const copyOverwrite = ref(false);
const canCopyRange = computed(() => Boolean(copyStart.value && copyEnd.value));
const selectedIndices = ref([]);

watch(() => diaryItems.value, (newItems) => {
  if (newItems && newItems.length > 0) {
    selectedIndices.value = newItems.map((_, i) => i);
  } else {
    selectedIndices.value = [];
  }
}, { immediate: true });

function selectAll() {
  selectedIndices.value = diaryItems.value.map((_, i) => i);
}

function selectNone() {
  selectedIndices.value = [];
}

const sheetOpen = ref(false);
const sheetMeal = ref('lunch');
const editingItem = ref(null);
const loggedDates = computed(() =>
  (weekStore.weekSummary?.days || []).filter((day) => day.logged).map((day) => day.date),
);
const mainTab = ref('list'); // 'copy' | 'list'
const previousDay = ref(null);
// Usuário novo: nada registrado em nenhum dia da semana.
const isFirstRun = computed(() => !diaryItems.value.length && !loggedDates.value.length);

async function loadAll(date) {
  await diaryStore.loadDiary(date);
  await weekStore.loadWeekSummary(date);
}

function onDateChange(nextDate) {
  if (nextDate) {
    router.push(`/day/${nextDate}`);
  }
}

const showSkeleton = computed(
  () => (diaryStore.loading || weekStore.loading) && diaryStore.diary?.date !== props.date,
);

async function handleRemove(index) {
  const removed = diaryItems.value[index];
  if (!removed) return;
  const ok = await diaryStore.removeItem(index);
  if (!ok) {
    if (diaryStore.error) toast.error(diaryStore.error);
    return;
  }
  const toastId = toast(
    {
      component: UndoToast,
      props: { message: 'Item removido' },
      listeners: {
        undo: () => {
          toast.dismiss(toastId);
          undoRemove(removed);
        },
      },
    },
    { timeout: 6000, closeOnClick: false },
  );
}

async function undoRemove(item) {
  const ok = await diaryStore.addItem({
    type: 'manual',
    label: item.label,
    qty: item.qty,
    unit: item.unit,
    meal: item.meal || 'other',
    macros: {
      kcal: item.kcal,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
    },
  });
  if (ok) {
    toast.success('Item restaurado!');
  } else if (diaryStore.error) {
    toast.error(diaryStore.error);
  }
}

async function handleCopyRange() {
  if (!canCopyRange.value) {
    return;
  }
  const ok = await diaryStore.copyToRange({
    startDate: copyStart.value,
    endDate: copyEnd.value,
    overwrite: copyOverwrite.value,
    selectedIndices: selectedIndices.value,
  });
  if (ok) {
    toast.success('Itens copiados!');
  } else if (diaryStore.error) {
    toast.error(diaryStore.error);
  }
}

async function handleDuplicate(item) {
  const payload = {
    type: 'manual',
    label: item.label,
    qty: item.qty,
    unit: item.unit,
    meal: item.meal || 'other',
    macros: {
      kcal: item.kcal,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
    },
  };

  const ok = await diaryStore.addItem(payload);
  if (ok) {
    toast.success('Item duplicado!');
  } else if (diaryStore.error) {
    toast.error(diaryStore.error);
  }
}


// Refeição sugerida pelo horário quando o "+ Adicionar" geral é usado.
function defaultMeal() {
  const hour = new Date().getHours();
  if (hour >= 6 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 15 && hour < 18) return 'snack';
  if (hour >= 18 && hour < 22) return 'dinner';
  return 'supper';
}

function openSheet(meal) {
  editingItem.value = null;
  sheetMeal.value = meal || defaultMeal();
  sheetOpen.value = true;
}

function openEdit(item, index) {
  editingItem.value = { ...item, index };
  sheetMeal.value = item.meal || 'other';
  sheetOpen.value = true;
}

// Sem índice adiciona um item; com índice atualiza o item existente.
async function submitItem(payload, index = null) {
  const editing = index !== null && index !== undefined;
  const ok = editing
    ? await diaryStore.updateItem(index, payload)
    : await diaryStore.addItem(payload);
  if (!ok && diaryStore.error) {
    toast.error(diaryStore.error);
  } else if (ok && editing) {
    toast.success('Item atualizado!');
  }
  return ok;
}

// Dia anterior: alimenta o atalho "Repetir ontem" das refeições vazias.
let previousDayVersion = 0;

async function loadPreviousDay(date) {
  const version = ++previousDayVersion;
  try {
    const entry = await getDiary(shiftISODate(date, -1));
    if (version === previousDayVersion) previousDay.value = entry;
  } catch (error) {
    if (version === previousDayVersion) previousDay.value = null;
  }
}

const yesterdayMeals = computed(() => {
  const meals = {};
  for (const item of previousDay.value?.items || []) {
    const meal = item.meal || 'other';
    if (meal === 'other') continue;
    meals[meal] = meals[meal] || { count: 0, kcal: 0 };
    meals[meal].count += 1;
    meals[meal].kcal += item.kcal;
  }
  return meals;
});

async function repeatYesterday(meal) {
  const indices = [];
  (previousDay.value?.items || []).forEach((item, index) => {
    if ((item.meal || 'other') === meal) indices.push(index);
  });
  if (!indices.length) return;

  const ok = await diaryStore.copyToRange(
    {
      startDate: props.date,
      endDate: props.date,
      overwrite: false,
      selectedIndices: indices,
    },
    shiftISODate(props.date, -1),
  );
  if (ok) {
    toast.success('Itens de ontem adicionados!');
  } else if (diaryStore.error) {
    toast.error(diaryStore.error);
  }
}

onMounted(() => {
  loadAll(props.date);
  loadPreviousDay(props.date);
});
watch(
  () => props.date,
  (newDate) => {
    if (newDate) {
      loadAll(newDate);
      loadPreviousDay(newDate);
    }
  }
);
</script>

<style scoped>
.dashboard-grid {
  align-items: stretch;
  gap: 1.5rem;
}

@media (max-width: 768px) {
  .dashboard-grid {
    grid-template-columns: 1fr !important;
  }
}

.small-tabs .tab {
  font-size: 0.85rem;
  padding: 0.4rem 0.8rem;
  border-radius: 6px;
  background: transparent;
  border: 1px solid transparent;
}

.small-tabs .tab.active {
  background: var(--color-bg-body);
  border-color: var(--color-border);
  font-weight: 600;
}

/* Skeleton Loading Styles */
.skeleton-container {
  width: 100%;
}

.skeleton-card {
  padding: 1.5rem;
}

/* Shimmer Animation */
@keyframes shimmer {
  0% {
    background-position: -200% 0;
  }

  100% {
    background-position: 200% 0;
  }
}

.skeleton-tabs-row {
  display: flex;
  gap: 1rem;
  margin-bottom: 1.5rem;
}

.skeleton-tab {
  height: 32px;
  width: 80px;
  border-radius: 8px;
  background: linear-gradient(90deg, var(--color-bg-body) 25%, var(--color-border) 50%, var(--color-bg-body) 75%);
  background-size: 200% 100%;
  animation: shimmer 1.5s infinite;
}

.skeleton-tab.large {
  width: 120px;
  height: 40px;
}

.skeleton-header {
  height: 24px;
  width: 150px;
  margin-bottom: 1.5rem;
  border-radius: 4px;
  background: var(--color-bg-body);
}

.skeleton-stat-main {
  height: 60px;
  width: 120px;
  margin: 0 auto 1rem;
  border-radius: 12px;
  background: linear-gradient(90deg, var(--color-bg-body) 25%, var(--color-border) 50%, var(--color-bg-body) 75%);
  background-size: 200% 100%;
  animation: shimmer 1.5s infinite;
}

.skeleton-bar-large {
  height: 24px;
  width: 100%;
  border-radius: 12px;
  margin-bottom: 2rem;
  background: var(--color-bg-body);
  opacity: 0.6;
}

.skeleton-macros-row {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 1rem;
}

.skeleton-macro-col {
  height: 80px;
  border-radius: 12px;
  background: var(--color-bg-body);
  opacity: 0.5;
}

.skeleton-list-item {
  height: 60px;
  width: 100%;
  margin-bottom: 1rem;
  border-radius: 12px;
  background: linear-gradient(90deg, var(--color-bg-body) 25%, var(--color-border) 50%, var(--color-bg-body) 75%);
  background-size: 200% 100%;
  animation: shimmer 1.5s infinite;
  opacity: 0.7;
}

.copy-panel {
  margin-top: 1rem;
}

.copy-body {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1rem;
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-body);
}

.copy-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.chip.subtle {
  background: var(--color-bg-body);
  border: 1px solid var(--color-border);
  color: var(--color-text-muted);
  padding: 0.45rem 0.75rem;
  border-radius: var(--radius-full);
  font-weight: 600;
  font-size: 0.85rem;
}

.copy-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(240px, 1fr));
  gap: 1rem;
}

.copy-check {
  margin-top: 0.5rem;
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
}

.copy-actions {
  display: flex;
  gap: 0.75rem;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.copy-actions .btn.primary {
  min-width: 180px;
}

@media (min-width: 641px) and (max-width: 800px) {
  .copy-grid {
    grid-template-columns: 1fr;
  }

  .copy-actions {
    justify-content: flex-start;
  }

  .copy-actions .btn.primary {
    width: 100%;
  }
}

.scrollable-tabs {
  width: 100%;
  padding: 0.25rem;
  gap: 0.25rem;
  background: var(--color-bg-body);
  border-radius: var(--radius-sm);
}

.scrollable-tabs .tab {
  flex: 1 1 0;
  min-width: 0;
  text-align: center;
}

@media (min-width: 960px) {
  .scrollable-tabs {
    width: fit-content;
  }

  .scrollable-tabs .tab {
    flex: 0 0 auto;
  }
}

@media (min-width: 960px) {
  .scrollable-tabs {
    width: fit-content;
  }

  .scrollable-tabs .tab {
    flex: 0 0 auto;
    min-width: 0;
  }
}

/* Copy Selection Styles */
.selection-box {
  background: var(--color-bg-card);
  border: 1px solid var(--color-border);
  border-radius: 12px;
  overflow: hidden;
}

.selection-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  background: var(--color-bg-body);
  border-bottom: 1px solid var(--color-border);
}

.selection-title {
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.selection-controls {
  display: flex;
  gap: 1rem;
}

.btn-link {
  background: none;
  border: none;
  padding: 0;
  color: var(--color-primary);
  font-size: 0.85rem;
  font-weight: 500;
  cursor: pointer;
}

.selection-list {
  max-height: 240px;
  overflow-y: auto;
  padding: 0.5rem;
}

.selection-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 0.75rem;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.1s;
}

.selection-item:hover {
  background: var(--color-bg-body);
}

.selection-item.checked {
  background: var(--color-primary-light);
  border: 1px solid var(--color-primary-light);
}

.item-info {
  display: flex;
  flex-direction: column;
}

.item-info strong {
  font-size: 0.95rem;
  color: var(--color-text-main);
}

.item-info small {
  color: var(--color-text-muted);
  font-size: 0.8rem;
}

.today-overview,
.today-diary {
  width: 100%;
}

.diary-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1rem;
}

.diary-head h2 {
  margin: 0;
  font-size: 1.2rem;
  letter-spacing: -0.02em;
}

.copy-trigger {
  padding: 0.5rem 0.25rem;
  border: 0;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
}

.copy-trigger:hover,
.copy-trigger:focus-visible {
  color: var(--color-primary);
}

.diary-head-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.btn.add-trigger {
  width: auto;
  min-height: 42px;
  margin: 0;
  padding: 0.625rem 1rem;
  border-radius: var(--radius-md);
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
  box-shadow: none;
}

.btn.add-trigger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--color-primary-light) 75%, var(--color-primary));
  transform: none;
}

:global(.dark-mode) .btn.add-trigger {
  color: #d1fae5;
}

.diary-items {
  margin-top: 1.5rem;
}

@media (max-width: 640px) {
  .today-overview {
    margin-top: -0.25rem;
  }

  .diary-head h2 {
    font-size: 1.125rem;
  }

  .add-trigger {
    min-height: 44px;
  }

  .diary-items {
    margin-top: 0.75rem;
  }
}

@media (max-width: 640px) {
  .copy-panel {
    margin-top: 0.75rem;
  }

  .copy-body {
    gap: 0.875rem;
    padding: 0;
    border: 0;
    background: transparent;
  }

  .copy-head {
    gap: 0.5rem;
  }

  .copy-head h2 {
    margin-bottom: 0.375rem;
    font-size: 1.125rem;
  }

  .copy-head .muted {
    font-size: 0.8125rem;
    line-height: 1.45;
  }

  .chip.subtle {
    padding: 0.375rem 0.625rem;
    font-size: 0.75rem;
  }

  .selection-header {
    padding: 0.625rem 0.75rem;
  }

  .selection-title {
    font-size: 0.75rem;
  }

  .selection-controls {
    gap: 0.75rem;
  }

  .copy-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.625rem;
  }

  .copy-grid :deep(.date-picker-input) {
    gap: 0.25rem;
  }

  .copy-grid :deep(.date-picker-input .label) {
    font-size: 0.75rem;
    font-weight: 600;
  }

  .copy-grid :deep(.input-display) {
    min-height: 44px;
    padding: 0.5rem 0.625rem;
    border-radius: 10px;
  }

  .copy-grid :deep(.date-text) {
    font-size: 0.8125rem;
  }

  .copy-grid :deep(.icon) {
    font-size: 1rem;
  }

  .copy-check {
    margin-top: 0;
    font-size: 0.875rem;
  }

  .copy-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.625rem;
  }

  .copy-actions .btn,
  .copy-actions .btn.primary {
    width: auto;
    min-width: 0;
    margin-top: 0;
    padding-inline: 0.5rem;
  }
}

.first-run {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1rem;
  padding: 1rem 1.25rem;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-lg);
  background: var(--color-primary-light);
}

.first-run h3 {
  margin: 0 0 0.25rem;
  font-size: 1rem;
}

.first-run p {
  margin: 0;
  font-size: 0.875rem;
}

.btn.first-run-btn {
  flex-shrink: 0;
  width: auto;
  min-height: 44px;
  margin: 0;
}

@media (max-width: 640px) {
  .first-run {
    flex-direction: column;
    align-items: stretch;
  }

  .btn.first-run-btn {
    width: 100%;
  }
}
</style>
