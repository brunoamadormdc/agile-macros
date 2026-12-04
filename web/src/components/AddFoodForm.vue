<template>
  <section class="add-form">
    <div class="meal-selector">
      <p class="field-label">Refeição</p>
      <div class="meal-pills">
        <button v-for="m in meals" :key="m.id" type="button" class="meal-pill"
          :class="{ active: selectedMeal === m.id }" :aria-pressed="selectedMeal === m.id"
          @click="selectedMeal = m.id">
          {{ m.label }}
        </button>
      </div>
    </div>

    <div v-if="!manualMode" class="panel search-panel">
      <label v-if="!selectedItem" class="field">
        Buscar alimento
        <input ref="searchInput" v-model="searchQuery" type="search" placeholder="Ex: arroz, frango"
          @input="onSearchInput" />
      </label>

      <template v-if="selectedItem">
        <div class="selected-food">
          <div class="selected-food-head">
            <strong>{{ selectedItem.name }}</strong>
            <button type="button" class="text-action" @click="clearSelection">Trocar</button>
          </div>
          <label class="field">
            Quantidade consumida (g)
            <input ref="quantityInput" v-model.number="selectedQty" type="number" min="1" step="0.1" />
          </label>
          <div v-if="canAddSelected" class="nutrition-summary">
            <strong>{{ formatNumber(selectedItem.calories * selectedQty / 100) }} kcal</strong>
            <span>Proteína {{ formatNumber(selectedItem.protein * selectedQty / 100) }} g</span>
            <span>Carboidratos {{ formatNumber(selectedItem.carbs * selectedQty / 100) }} g</span>
            <span>Gorduras {{ formatNumber(selectedItem.fat * selectedQty / 100) }} g</span>
          </div>
          <button class="btn primary-wide" type="button" :disabled="loading || !canAddSelected"
            @click="submitSelected">Adicionar à refeição</button>
        </div>
      </template>
      <template v-else>
        <ul v-if="searchResults.length" class="search-results">
          <li v-for="item in searchResults" :key="item._id">
            <button type="button" class="search-result" @click="selectFoodItem(item)">
              <span>{{ item.name }}</span>
              <small>{{ formatNumber(item.calories) }} kcal / 100 g</small>
            </button>
          </li>
        </ul>
        <p v-if="searchError" class="muted search-hint">Não foi possível buscar alimentos. Tente novamente.</p>
        <p v-else-if="searchQuery.trim().length >= 2 && !searching && !searchResults.length"
          class="muted search-hint">Nenhum alimento encontrado.</p>
        <p v-else-if="searching" class="muted search-hint">Buscando alimentos...</p>
        <p v-else-if="searchQuery.trim().length < 2" class="muted search-hint">
          Digite o nome de um alimento para buscar na base.
        </p>
        <button type="button" class="text-action" @click="openManual">Não encontrou? Inserir manualmente</button>
      </template>
    </div>

    <div v-else class="panel manual-panel">
      <button type="button" class="text-action" @click="closeManual">← Voltar à busca</button>
      <h3>Inserir alimento manualmente</h3>
      <p class="muted">Informe os valores nutricionais da quantidade consumida.</p>
      <label class="field">
        Nome do alimento
        <input v-model="manual.label" type="text" placeholder="Ex: arroz, frango" />
      </label>
      <div class="qty-grid">
        <label class="field">
          Quantidade
          <input v-model.number="manual.qty" type="number" min="0" step="0.1" />
        </label>
        <label class="field">
          Unidade
          <input v-model="manual.unit" type="text" placeholder="g" />
        </label>
      </div>
      <div class="grid-macros">
        <label class="field">Kcal
          <input v-model.number="manual.macros.kcal" type="number" min="0" step="0.1" />
        </label>
        <label class="field">Proteína (g)
          <input v-model.number="manual.macros.protein_g" type="number" min="0" step="0.1" />
        </label>
        <label class="field">Carboidratos (g)
          <input v-model.number="manual.macros.carbs_g" type="number" min="0" step="0.1" />
        </label>
        <label class="field">Gorduras (g)
          <input v-model.number="manual.macros.fat_g" type="number" min="0" step="0.1" />
        </label>
      </div>
      <button class="btn primary-wide" type="button" :disabled="loading || !canAddManual" @click="submitManual">
        Adicionar à refeição
      </button>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { searchFoods } from '../services/api';

const props = defineProps({
  loading: Boolean,
  active: Boolean,
});

const emit = defineEmits(['add']);
const meals = [
  { id: 'breakfast', label: 'Café' },
  { id: 'lunch', label: 'Almoço' },
  { id: 'snack', label: 'Lanche' },
  { id: 'dinner', label: 'Jantar' },
  { id: 'supper', label: 'Ceia' },
];

function getDefaultMeal() {
  const hour = new Date().getHours();
  if (hour >= 6 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 15 && hour < 18) return 'snack';
  if (hour >= 18 && hour < 22) return 'dinner';
  return 'supper'; // Late night or early morning
}

const selectedMeal = ref(getDefaultMeal());
const manualMode = ref(false);
const manual = ref({
  label: '',
  qty: 1,
  unit: 'g',
  macros: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
});

const searchInput = ref(null);
const quantityInput = ref(null);
const searchQuery = ref('');
const searchResults = ref([]);
const searching = ref(false);
const searchError = ref(false);
const selectedItem = ref(null);
const selectedQty = ref(100);
let debounceTimer;
let searchVersion = 0;

watch(() => props.active, async (active) => {
  if (active && !manualMode.value && !selectedItem.value) {
    await nextTick();
    searchInput.value?.focus();
  }
}, { immediate: true });

const numberFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });

function roundToThree(value) {
  return Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;
}

function formatNumber(value) {
  return numberFormatter.format(roundToThree(value));
}

const canAddSelected = computed(() =>
  selectedItem.value && Number.isFinite(selectedQty.value) && selectedQty.value >= 1 &&
  [selectedItem.value.calories, selectedItem.value.protein, selectedItem.value.carbs, selectedItem.value.fat]
    .every(value => Number.isFinite(value) && value >= 0)
);

const canAddManual = computed(() =>
  manual.value.label.trim() && manual.value.unit.trim() &&
  Number.isFinite(manual.value.qty) && manual.value.qty > 0 &&
  Object.values(manual.value.macros).every(value => Number.isFinite(value) && value >= 0)
);

function onSearchInput() {
  clearTimeout(debounceTimer);
  const version = ++searchVersion;
  const query = searchQuery.value.trim();
  searchResults.value = [];
  searchError.value = false;
  searching.value = query.length >= 2;
  if (!searching.value) return;

  debounceTimer = setTimeout(async () => {
    try {
      const items = await searchFoods(query);
      if (version === searchVersion) searchResults.value = items;
    } catch (error) {
      if (version === searchVersion) {
        console.error(error);
        searchError.value = true;
      }
    } finally {
      if (version === searchVersion) searching.value = false;
    }
  }, 300);
}

async function selectFoodItem(item) {
  searchVersion++;
  clearTimeout(debounceTimer);
  searching.value = false;
  selectedItem.value = item;
  selectedQty.value = 100;
  await nextTick();
  quantityInput.value?.focus();
}

async function clearSelection() {
  selectedItem.value = null;
  await nextTick();
  searchInput.value?.focus();
}

function openManual() {
  searchVersion++;
  clearTimeout(debounceTimer);
  searching.value = false;
  manual.value.label = searchQuery.value.trim();
  manualMode.value = true;
}

async function closeManual() {
  manualMode.value = false;
  await nextTick();
  searchInput.value?.focus();
  if (searchQuery.value.trim().length >= 2) onSearchInput();
}

function submitSelected() {
  if (!canAddSelected.value || props.loading) return;
  const item = selectedItem.value;
  const quantity = roundToThree(selectedQty.value);
  const factor = quantity / 100;
  emit('add', {
    type: 'manual',
    label: item.name,
    qty: quantity,
    unit: 'g',
    macros: {
      kcal: roundToThree(item.calories * factor),
      protein_g: roundToThree(item.protein * factor),
      carbs_g: roundToThree(item.carbs * factor),
      fat_g: roundToThree(item.fat * factor),
    },
    meal: selectedMeal.value,
  });
}
function submitManual() {
  if (!canAddManual.value || props.loading) return;
  emit('add', {
    type: 'manual',
    label: manual.value.label.trim(),
    qty: Number(manual.value.qty),
    unit: manual.value.unit.trim(),
    macros: {
      kcal: Number(manual.value.macros.kcal),
      protein_g: Number(manual.value.macros.protein_g),
      carbs_g: Number(manual.value.macros.carbs_g),
      fat_g: Number(manual.value.macros.fat_g),
    },
    meal: selectedMeal.value,
  });
}

</script>

<style scoped>
.add-form {
  display: flex;
  flex-direction: column;
  gap: 1.125rem;
}

.panel {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  padding: 1.125rem 1.25rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--color-bg-card) 55%, var(--color-bg-body));
}

.panel .field {
  gap: 0.375rem;
  color: var(--color-text-muted);
  font-size: 0.875rem;
  font-weight: 500;
}

.panel input {
  min-height: 44px;
  border-color: transparent;
  border-radius: var(--radius-md);
  background: var(--color-bg-card);
}

.panel input:focus {
  border-color: var(--color-primary);
}

.field-label {
  margin: 0 0 0.625rem;
  color: var(--color-text-muted);
  font-size: 0.875rem;
  font-weight: 600;
}

.meal-selector {
  overflow-x: auto;
  padding: 0;
}

.meal-pills {
  display: flex;
  gap: 0.375rem;
}

.meal-pill {
  min-height: 38px;
  padding: 0.5rem 0.875rem;
  border: 1px solid transparent;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.875rem;
  cursor: pointer;
  white-space: nowrap;
}

.meal-pill:hover,
.meal-pill:focus-visible {
  background: var(--color-bg-card);
  color: var(--color-text-main);
}

.meal-pill.active {
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
  font-weight: 600;
}

:global(.dark-mode) .meal-pill.active,
:global(.dark-mode) .text-action {
  color: #a7f3d0;
}

.search-results {
  list-style: none;
  padding: 0;
  margin: 0;
  max-height: 300px;
  overflow-y: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.search-results li + li {
  border-top: 1px solid var(--color-border);
}

.search-result {
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.25rem;
  padding: 0.75rem 0.875rem;
  border: 0;
  background: transparent;
  color: var(--color-text-main);
  text-align: left;
  cursor: pointer;
}

.search-result:hover,
.search-result:focus-visible {
  background: var(--color-bg-body);
}

.search-result small,
.search-hint {
  color: var(--color-text-muted);
}

.search-hint {
  margin: 0;
}

.text-action {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-primary-dark);
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
}

.selected-food {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.selected-food-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.nutrition-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem 1rem;
  padding: 0.75rem 0;
  border-top: 1px solid var(--color-border);
  color: var(--color-text-muted);
  font-size: 0.875rem;
}

.nutrition-summary strong {
  color: var(--color-text-main);
}

.manual-panel h3,
.manual-panel p {
  margin: 0;
}

.qty-grid {
  display: grid;
  grid-template-columns: 1.2fr 0.8fr;
  gap: 1rem;
}

.grid-macros {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.75rem;
}

.primary-wide {
  align-self: flex-start;
  min-width: 180px;
  margin: 0;
  box-shadow: none;
}

@media (max-width: 640px) {
  .panel {
    padding: 1rem;
  }

  .meal-selector {
    scrollbar-width: none;
  }

  .meal-selector::-webkit-scrollbar {
    display: none;
  }

  .meal-pill {
    min-height: 40px;
  }

  .qty-grid,
  .grid-macros {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .primary-wide {
    width: 100%;
  }
}
</style>
