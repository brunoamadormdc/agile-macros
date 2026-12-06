<template>
  <Teleport to="body">
    <Transition name="sheet">
      <div v-if="open" class="sheet-backdrop" @click.self="close">
        <section class="sheet" role="dialog" aria-modal="true" aria-label="Adicionar alimento">
          <header class="sheet-head">
            <button v-if="step !== 'browse' && !editItem" type="button" class="icon-btn" aria-label="Voltar"
              @click="backToBrowse">
              <ArrowLeft :size="20" aria-hidden="true" />
            </button>
            <h2 class="sheet-title">{{ editItem ? 'Editar alimento' : 'Adicionar alimento' }}</h2>
            <button type="button" class="done-btn" @click="close">
              {{ editItem ? 'Cancelar' : addedCount ? 'Concluir' : 'Fechar' }}
            </button>
          </header>

          <div class="meal-chips" role="radiogroup" aria-label="Refeição">
            <button v-for="m in meals" :key="m.id" type="button" role="radio" :aria-checked="meal === m.id"
              :class="{ active: meal === m.id }" @click="$emit('update:meal', m.id)">{{ m.label }}</button>
          </div>

          <p v-if="lastAdded" class="added-note" role="status">
            <Check :size="16" aria-hidden="true" /> {{ lastAdded }} adicionado<span v-if="addedCount > 1"> · {{ addedCount }} itens nesta sessão</span>
          </p>

          <div class="sheet-body">
            <!-- 1. Buscar / recentes -->
            <template v-if="step === 'browse'">
              <div class="search-row">
                <input ref="searchInput" v-model="query" class="search-input" type="search"
                  placeholder="Buscar alimento: arroz, frango, banana…" enterkeyhint="search" autocomplete="off"
                  @input="onSearchInput" />
                <button type="button" class="scan-btn" aria-label="Escanear código de barras" @click="openScan">
                  <ScanBarcode :size="22" aria-hidden="true" />
                </button>
              </div>

              <template v-if="!isSearching">
                <div v-if="hasHistory" class="list-tabs" role="tablist">
                  <button type="button" role="tab" :aria-selected="listTab === 'recent'"
                    :class="{ active: listTab === 'recent' }" @click="listTab = 'recent'">Recentes</button>
                  <button type="button" role="tab" :aria-selected="listTab === 'frequent'"
                    :class="{ active: listTab === 'frequent' }" @click="listTab = 'frequent'">Frequentes</button>
                </div>

                <ul v-if="historyList.length" class="food-list">
                  <li v-for="food in historyList" :key="food.key" class="food-row">
                    <button type="button" class="food-main" @click="pick(food)">
                      <span class="food-name">{{ food.name }}</span>
                      <span class="food-sub">{{ formatNumber(food.baseQty) }} {{ formatUnit(food.unit, food.baseQty) }} · {{
                        formatNumber(food.kcal) }} kcal</span>
                    </button>
                    <button type="button" class="quick-add" :disabled="submitting"
                      :aria-label="`Adicionar ${food.name} (${formatNumber(food.baseQty)} ${formatUnit(food.unit, food.baseQty)})`"
                      @click="quickAdd(food)">
                      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                        <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2"
                          stroke-linecap="round" />
                      </svg>
                    </button>
                  </li>
                </ul>
                <p v-else-if="loadingHistory" class="hint">Carregando seus alimentos…</p>
                <p v-else class="hint">
                  Os alimentos que você registrar aparecem aqui para adicionar com um toque.
                  Digite acima para buscar na base.
                </p>
              </template>

              <template v-else>
                <template v-if="results.length">
                  <ul class="food-list">
                    <li v-for="food in results" :key="food.key" class="food-row">
                      <button type="button" class="food-main" @click="pick(food)">
                        <span class="food-name">{{ food.name }}</span>
                        <span class="food-sub">
                          {{ formatNumber(food.kcal) }} kcal / 100 {{ food.unit }}
                          <span v-if="isAiEstimate(food)" class="ai-badge" title="Valores propostos por IA, ainda em revisão">estimado pela IA</span>
                        </span>
                      </button>
                    </li>
                  </ul>
                  <p v-if="results.some((food) => food.source === 'off')" class="credit">
                    Produtos: dados do
                    <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a>
                    (licença ODbL).
                  </p>
                </template>
                <p v-else-if="searchError" class="hint">Não foi possível buscar agora. Tente novamente.</p>
                <p v-else-if="searching" class="hint">Buscando…</p>
                <p v-else class="hint">Nenhum alimento encontrado para “{{ query.trim() }}”.</p>
              </template>

              <button type="button" class="create-link" @click="openManual">
                + Não achou? Criar alimento
              </button>
            </template>

            <!-- 2. Quantidade -->
            <template v-else-if="step === 'quantity' && selected">
              <div class="qty-step">
                <h3 class="food-title">{{ selected.name }}</h3>

                <div class="stepper">
                  <button type="button" class="step-btn" aria-label="Diminuir" :disabled="!(qty > stepSize)"
                    @click="bump(-1)">
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                      <path d="M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                    </svg>
                  </button>
                  <input ref="qtyInput" v-model.number="qty" type="number" inputmode="decimal" min="0"
                    :step="stepSize" aria-label="Quantidade" @keydown.enter.prevent="submitSelected" />
                  <select v-if="unitOptions.length > 1" v-model.number="unitIndex" class="unit-select"
                    aria-label="Unidade">
                    <option v-for="option in unitOptions" :key="option.value" :value="option.value">
                      {{ formatUnit(option.label, qty) }}
                    </option>
                  </select>
                  <span v-else class="stepper-unit">{{ formatUnit(selected.unit, qty) }}</span>
                  <button type="button" class="step-btn" aria-label="Aumentar" @click="bump(1)">
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                      <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2"
                        stroke-linecap="round" />
                    </svg>
                  </button>
                </div>

                <div class="chips">
                  <button v-for="chip in qtyChips" :key="chip" type="button" :class="{ active: qty === chip }"
                    @click="qty = chip">{{ formatNumber(chip) }} {{ formatUnit(activeMeasure ? activeMeasure.label : selected.unit, chip) }}</button>
                </div>

                <p v-if="activeMeasure" class="conversion">
                  {{ formatNumber(qty) }} {{ formatUnit(activeMeasure.label, qty) }} = {{ formatNumber(baseAmount) }}
                  {{ selected.unit }}
                </p>

                <div class="preview">
                  <strong class="preview-kcal">{{ formatNumber(preview.kcal) }} <small>kcal</small></strong>
                  <span>Proteína <b>{{ formatNumber(preview.protein_g) }} g</b></span>
                  <span>Carbo <b>{{ formatNumber(preview.carbs_g) }} g</b></span>
                  <span>Gordura <b>{{ formatNumber(preview.fat_g) }} g</b></span>
                  <span v-if="preview.alcohol_g > 0">Álcool <b>{{ formatNumber(preview.alcohol_g) }} g</b></span>
                </div>

                <button type="button" class="primary-btn" :disabled="!canSubmitSelected || submitting"
                  @click="submitSelected">
                  {{ editItem ? 'Salvar' : 'Adicionar' }} · {{ formatNumber(preview.kcal) }} kcal
                </button>
              </div>
            </template>

            <!-- 3. Criar alimento -->
            <template v-else-if="step === 'manual'">
              <div class="manual-step">
                <h3 class="food-title">Criar alimento</h3>
                <label class="field">
                  Nome
                  <input ref="manualName" v-model="manual.label" type="text" placeholder="Ex: Pão de queijo"
                    autocomplete="off" />
                </label>
                <div class="field-row">
                  <label class="field">
                    Calorias (kcal)
                    <input v-model.number="manual.kcal" type="number" inputmode="decimal" min="0" step="1" />
                  </label>
                  <label class="field">
                    Quantidade
                    <input v-model.number="manual.qty" type="number" inputmode="decimal" min="0" step="any" />
                  </label>
                  <label class="field">
                    Unidade
                    <input v-model="manual.unit" type="text" list="unit-options" />
                    <datalist id="unit-options">
                      <option value="porção" />
                      <option value="g" />
                      <option value="ml" />
                      <option value="unidade" />
                      <option value="fatia" />
                      <option value="colher" />
                    </datalist>
                  </label>
                </div>

                <button type="button" class="text-toggle" :aria-expanded="showMacros" @click="showMacros = !showMacros">
                  {{ showMacros ? '− Ocultar macros' : '+ Informar macros (opcional)' }}
                </button>
                <div v-if="showMacros" class="field-row">
                  <label class="field">
                    Proteína (g)
                    <input v-model.number="manual.protein_g" type="number" inputmode="decimal" min="0" step="0.1" />
                  </label>
                  <label class="field">
                    Carbo (g)
                    <input v-model.number="manual.carbs_g" type="number" inputmode="decimal" min="0" step="0.1" />
                  </label>
                  <label class="field">
                    Gordura (g)
                    <input v-model.number="manual.fat_g" type="number" inputmode="decimal" min="0" step="0.1" />
                  </label>
                </div>

                <button type="button" class="primary-btn" :disabled="!canSubmitManual || submitting"
                  @click="submitManual">
                  Adicionar · {{ formatNumber(manual.kcal || 0) }} kcal
                </button>
              </div>
            </template>

            <!-- 4. Escanear código de barras / fotografar rótulo -->
            <template v-else-if="step === 'scan'">
              <FoodScanner @found="onScanned" @manual="openManual" />
            </template>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { ArrowLeft, Check, ScanBarcode } from '@lucide/vue';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { getRecentFoods, searchFoods } from '../services/api';
import FoodScanner from './FoodScanner.vue';
import { formatUnit } from '../utils/units';

const props = defineProps({
  open: Boolean,
  meal: { type: String, default: 'lunch' },
  // item existente a editar: { index, label, qty, unit, kcal, protein_g, carbs_g, fat_g }
  editItem: { type: Object, default: null },
  // async (payload, index|null) => boolean: adiciona (ou, com índice, atualiza) o item no diário
  submit: { type: Function, required: true },
});

const emit = defineEmits(['close', 'update:meal']);

const meals = [
  { id: 'breakfast', label: 'Café' },
  { id: 'lunch', label: 'Almoço' },
  { id: 'snack', label: 'Lanche' },
  { id: 'dinner', label: 'Jantar' },
  { id: 'supper', label: 'Ceia' },
];

const step = ref('browse'); // 'browse' | 'quantity' | 'manual' | 'scan'
const query = ref('');
const results = ref([]);
const searching = ref(false);
const searchError = ref(false);
const history = ref({ recent: [], frequent: [] });
const loadingHistory = ref(false);
const listTab = ref('recent');
const selected = ref(null);
const qty = ref(100);
// -1: unidade base do alimento (g/ml); >= 0: índice em selected.measures
const unitIndex = ref(-1);
const submitting = ref(false);
const lastAdded = ref('');
const addedCount = ref(0);
const showMacros = ref(false);
const manual = ref(emptyManual());

const searchInput = ref(null);
const qtyInput = ref(null);
const manualName = ref(null);

let debounceTimer;
let searchVersion = 0;

function emptyManual() {
  return { label: '', kcal: null, qty: 1, unit: 'porção', protein_g: 0, carbs_g: 0, fat_g: 0 };
}

const numberFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
function round(value, digits = 3) {
  const factor = 10 ** digits;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}
function formatNumber(value) {
  return numberFormatter.format(round(value, 1));
}

const isSearching = computed(() => query.value.trim().length >= 2);
const hasHistory = computed(() => history.value.frequent.length > 0);
const historyList = computed(() => {
  const list = listTab.value === 'frequent' && hasHistory.value ? history.value.frequent : history.value.recent;
  return list.map(fromRecent);
});

function fromRecent(item) {
  return {
    key: `recent:${item.label.toLowerCase()}`,
    name: item.label,
    baseQty: item.qty,
    unit: item.unit,
    kcal: item.kcal,
    protein_g: item.protein_g,
    carbs_g: item.carbs_g,
    fat_g: item.fat_g,
    alcohol_g: item.alcohol_g,
  };
}

// A marca entra no nome (ex.: "Iogurte Natural Itambé") quando ainda não consta,
// para o item ficar identificável no diário.
// Alimento proposto pela IA (MCP) ainda sem revisão: valores aproximados.
const isAiEstimate = (food) => food.source === 'ai_mcp' && food.review !== 'approved';

function fromCatalog(item) {
  const hasBrand = item.brand && !item.name.toLowerCase().includes(item.brand.toLowerCase());
  return {
    key: `catalog:${item._id}`,
    name: hasBrand ? `${item.name} ${item.brand}` : item.name,
    source: item.source,
    review: item.review,
    measures: item.measures,
    baseQty: 100,
    unit: item.unit || 'g',
    kcal: item.calories,
    protein_g: item.protein,
    carbs_g: item.carbs,
    fat_g: item.fat,
  };
}

function scaled(food, quantity) {
  const factor = quantity / food.baseQty;
  return {
    kcal: round(food.kcal * factor),
    protein_g: round(food.protein_g * factor),
    carbs_g: round(food.carbs_g * factor),
    fat_g: round(food.fat_g * factor),
    ...(food.alcohol_g > 0 && { alcohol_g: round(food.alcohol_g * factor) }),
  };
}

// Medidas caseiras só valem para alimentos medidos em g/ml (catálogo).
const usableMeasures = computed(() => {
  const food = selected.value;
  const measurable = food && (food.unit === 'g' || food.unit === 'ml');
  return measurable && food.measures?.length ? food.measures : [];
});
const unitOptions = computed(() =>
  usableMeasures.value.length
    ? [...usableMeasures.value.map((m, index) => ({ value: index, label: m.label })), { value: -1, label: selected.value.unit }]
    : [],
);
const activeMeasure = computed(() => (unitIndex.value >= 0 ? usableMeasures.value[unitIndex.value] || null : null));
// Quantidade na unidade base (g/ml), qualquer que seja a unidade escolhida.
const baseAmount = computed(() => round((Number(qty.value) || 0) * (activeMeasure.value ? activeMeasure.value.amount : 1)));

watch(unitIndex, (index) => {
  if (!selected.value) return;
  qty.value = index >= 0 ? 1 : selected.value.baseQty;
});

const stepSize = computed(() => {
  if (!selected.value) return 1;
  if (activeMeasure.value) return 0.5;
  if (selected.value.unit === 'g' || selected.value.unit === 'ml') return 10;
  return selected.value.baseQty >= 10 ? 1 : 0.5;
});

const qtyChips = computed(() => {
  if (!selected.value) return [];
  if (activeMeasure.value) return [0.5, 1, 2, 3];
  if (selected.value.unit === 'g' || selected.value.unit === 'ml') return [50, 100, 150, 200];
  const base = selected.value.baseQty;
  return [0.5, 1, 1.5, 2].map((multiple) => round(base * multiple, 1));
});

const canSubmitSelected = computed(() => Number.isFinite(qty.value) && qty.value > 0);
const preview = computed(() =>
  selected.value && canSubmitSelected.value
    ? scaled(selected.value, baseAmount.value)
    : { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
);

const canSubmitManual = computed(() =>
  manual.value.label.trim() &&
  manual.value.unit.trim() &&
  Number.isFinite(manual.value.qty) && manual.value.qty > 0 &&
  Number.isFinite(manual.value.kcal) && manual.value.kcal >= 0,
);

async function loadHistory() {
  loadingHistory.value = true;
  try {
    history.value = await getRecentFoods();
  } catch (error) {
    history.value = { recent: [], frequent: [] };
  } finally {
    loadingHistory.value = false;
  }
}

function onSearchInput() {
  clearTimeout(debounceTimer);
  const version = ++searchVersion;
  const text = query.value.trim();
  results.value = [];
  searchError.value = false;
  searching.value = text.length >= 2;
  if (!searching.value) return;

  debounceTimer = setTimeout(async () => {
    try {
      const items = await searchFoods(text);
      if (version === searchVersion) results.value = items.map(fromCatalog);
    } catch (error) {
      if (version === searchVersion) searchError.value = true;
    } finally {
      if (version === searchVersion) searching.value = false;
    }
  }, 250);
}

async function pick(food) {
  selected.value = food;
  // Com medida caseira cadastrada (ex.: "porção"), começa nela: 1 unidade.
  const hasMeasures = usableMeasures.value.length > 0;
  unitIndex.value = hasMeasures ? 0 : -1;
  qty.value = hasMeasures ? 1 : food.baseQty;
  step.value = 'quantity';
  await nextTick();
  qtyInput.value?.focus();
  qtyInput.value?.select();
}

function bump(direction) {
  const next = round((Number(qty.value) || 0) + direction * stepSize.value, 3);
  qty.value = Math.max(next, stepSize.value > 1 ? stepSize.value : 0.5);
}

function openManual() {
  manual.value = { ...emptyManual(), label: query.value.trim() };
  showMacros.value = false;
  step.value = 'manual';
  nextTick(() => manualName.value?.focus());
}

function openScan() {
  step.value = 'scan';
}

// Produto lido por código de barras ou rótulo: segue para a quantidade.
function onScanned(item) {
  pick(fromCatalog(item));
}

async function backToBrowse() {
  step.value = 'browse';
  await nextTick();
  searchInput.value?.focus();
}

async function add(payload, label) {
  if (submitting.value) return;
  submitting.value = true;
  try {
    const ok = await props.submit(payload, props.editItem ? props.editItem.index : null);
    if (!ok) return;
    if (props.editItem) {
      close();
      return;
    }
    lastAdded.value = label;
    addedCount.value += 1;
    query.value = '';
    results.value = [];
    searching.value = false;
    searchVersion++;
    step.value = 'browse';
    loadHistory();
    await nextTick();
    searchInput.value?.focus();
  } finally {
    submitting.value = false;
  }
}

function quickAdd(food) {
  return add(
    {
      type: 'manual',
      label: food.name,
      qty: food.baseQty,
      unit: food.unit,
      macros: scaled(food, food.baseQty),
      meal: props.meal,
    },
    food.name,
  );
}

function submitSelected() {
  if (!canSubmitSelected.value || !selected.value) return;
  const food = selected.value;
  return add(
    {
      type: 'manual',
      label: food.name,
      qty: round(qty.value),
      unit: activeMeasure.value ? activeMeasure.value.label : food.unit,
      macros: scaled(food, baseAmount.value),
      meal: props.meal,
    },
    food.name,
  );
}

function submitManual() {
  if (!canSubmitManual.value) return;
  const m = manual.value;
  const num = (value) => (Number.isFinite(value) && value >= 0 ? round(value) : 0);
  return add(
    {
      type: 'manual',
      label: m.label.trim(),
      qty: round(m.qty),
      unit: m.unit.trim(),
      macros: {
        kcal: num(m.kcal),
        protein_g: num(m.protein_g),
        carbs_g: num(m.carbs_g),
        fat_g: num(m.fat_g),
      },
      meal: props.meal,
    },
    m.label.trim(),
  );
}

function close() {
  emit('close');
}

function onKeydown(event) {
  if (event.key === 'Escape') close();
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      lastAdded.value = '';
      addedCount.value = 0;
      listTab.value = 'recent';
      query.value = '';
      results.value = [];
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', onKeydown);

      if (props.editItem) {
        // Edição: vai direto ao passo de quantidade do item existente.
        const item = props.editItem;
        selected.value = {
          key: 'edit',
          name: item.label,
          baseQty: item.qty || 1,
          unit: item.unit,
          kcal: item.kcal,
          protein_g: item.protein_g,
          carbs_g: item.carbs_g,
          fat_g: item.fat_g,
          alcohol_g: item.alcohol_g,
        };
        qty.value = item.qty || 1;
        step.value = 'quantity';
        await nextTick();
        qtyInput.value?.focus();
        qtyInput.value?.select();
        return;
      }

      step.value = 'browse';
      selected.value = null;
      loadHistory();
      await nextTick();
      searchInput.value?.focus();
    } else {
      clearTimeout(debounceTimer);
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKeydown);
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  clearTimeout(debounceTimer);
  document.body.style.overflow = '';
  window.removeEventListener('keydown', onKeydown);
});
</script>

<style scoped>
.sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgb(2 6 23 / 0.6);
  backdrop-filter: blur(2px);
}

.sheet {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 560px;
  max-height: 90vh;
  max-height: 90dvh;
  border: 1px solid var(--color-border);
  border-bottom: none;
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  background: var(--color-bg-card);
  color: var(--color-text-main);
  box-shadow: var(--shadow-lg);
}

@media (min-width: 641px) {
  .sheet-backdrop {
    align-items: center;
  }

  .sheet {
    min-height: 480px;
    max-height: 80vh;
    border-bottom: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
  }
}

.sheet-head {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.875rem 1rem;
  border-bottom: 1px solid var(--color-border);
}

.sheet-title {
  flex: 1;
  margin: 0;
  min-width: 0;
  font-size: 1.125rem;
  font-weight: 700;
}

.meal-chips {
  display: flex;
  gap: 0.375rem;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--color-border);
  overflow-x: auto;
  scrollbar-width: none;
}

.meal-chips::-webkit-scrollbar {
  display: none;
}

.meal-chips button {
  flex-shrink: 0;
  min-height: 36px;
  padding: 0 0.7rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text-muted);
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}

.meal-chips button:hover {
  border-color: var(--color-border-hover);
  color: var(--color-text-main);
}

.meal-chips button.active {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: #fff;
}

.icon-btn,
.done-btn {
  min-height: 40px;
  padding: 0 0.875rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text-main);
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  width: 40px;
  font-size: 1.125rem;
}

.done-btn {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.added-note {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  padding: 0.5rem 1rem;
  background: var(--color-success-bg);
  color: var(--color-success);
  font-size: 0.85rem;
  font-weight: 600;
}

.sheet-body {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  padding: 1rem;
  overflow-y: auto;
  flex: 1;
}

.search-row {
  display: flex;
  gap: 0.5rem;
}

.search-input {
  flex: 1;
  min-width: 0;
  min-height: 48px;
  font-size: 1rem;
}

.scan-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  min-height: 48px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-primary);
  cursor: pointer;
}

.list-tabs {
  display: flex;
  gap: 1.25rem;
  border-bottom: 1px solid var(--color-border);
}

.list-tabs button {
  padding: 0.4rem 0 0.6rem;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--color-text-muted);
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
}

.list-tabs button.active {
  border-bottom-color: var(--color-primary);
  color: var(--color-text-main);
}

.food-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.food-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  border-bottom: 1px solid var(--color-border);
}

.food-row:last-child {
  border-bottom: none;
}

.food-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
  padding: 0.75rem 0.25rem;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.food-main:hover .food-name,
.food-main:focus-visible .food-name {
  color: var(--color-primary);
}

.food-name {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.credit {
  margin: 0.5rem 0 0;
  font-size: 0.72rem;
  color: var(--color-text-muted);
}

.credit a {
  color: inherit;
  text-decoration: underline;
}

.food-sub {
  color: var(--color-text-muted);
  font-size: 0.8rem;
}

.ai-badge {
  margin-left: 0.375rem;
  padding: 0.05rem 0.4rem;
  border-radius: var(--radius-full);
  background: var(--color-warning-bg);
  color: var(--color-warning);
  font-size: 0.7rem;
  font-weight: 700;
}

.quick-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-primary);
  cursor: pointer;
}

.quick-add:hover:not(:disabled),
.quick-add:focus-visible {
  background: var(--color-primary);
  color: #fff;
}

.quick-add:disabled {
  opacity: 0.5;
  cursor: wait;
}

.hint {
  margin: 0;
  padding: 0.5rem 0;
  color: var(--color-text-muted);
  font-size: 0.875rem;
}

.create-link,
.text-toggle {
  align-self: flex-start;
  padding: 0.5rem 0;
  border: none;
  background: transparent;
  color: var(--color-primary);
  font: inherit;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
}

.qty-step,
.manual-step {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.food-title {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 700;
}

.stepper {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.step-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 48px;
  height: 48px;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: var(--color-bg-body);
  color: var(--color-text-main);
  cursor: pointer;
}

.step-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.stepper input {
  flex: 1;
  min-width: 0;
  min-height: 48px;
  font-size: 1.5rem;
  font-weight: 700;
  text-align: center;
}

.stepper input[type="number"] {
  -moz-appearance: textfield;
  appearance: textfield;
}

.stepper input::-webkit-inner-spin-button,
.stepper input::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.unit-select {
  appearance: none;
  -webkit-appearance: none;
  flex: 1 1 9.5rem;
  min-width: 0;
  max-width: 13rem;
  min-height: 48px;
  padding: 0.5rem 2rem 0.5rem 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background-color: var(--color-bg-card);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 0.6rem center;
  color: var(--color-text-main);
  font: inherit;
  font-weight: 600;
}

.conversion {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.85rem;
  text-align: center;
}

.stepper-unit {
  min-width: 2.25rem;
  color: var(--color-text-muted);
  font-weight: 600;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.chips button {
  min-height: 36px;
  padding: 0 0.875rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text-main);
  font: inherit;
  font-size: 0.85rem;
  cursor: pointer;
}

.chips button.active {
  border-color: var(--color-primary);
  color: var(--color-primary);
  font-weight: 700;
}

.preview {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.375rem 1rem;
  padding: 0.875rem 1rem;
  border-radius: var(--radius-md);
  background: var(--color-bg-body);
  color: var(--color-text-muted);
  font-size: 0.85rem;
}

.preview b {
  color: var(--color-text-main);
}

.preview-kcal {
  flex-basis: 100%;
  color: var(--color-text-main);
  font-size: 1.75rem;
  line-height: 1.1;
}

.preview-kcal small {
  color: var(--color-text-muted);
  font-size: 0.9rem;
  font-weight: 600;
}

.primary-btn {
  min-height: 52px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--color-primary);
  color: #fff;
  font: inherit;
  font-size: 1rem;
  font-weight: 700;
  cursor: pointer;
}

.primary-btn:hover:not(:disabled) {
  background: var(--color-primary-dark);
}

.primary-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  min-width: 0;
  font-size: 0.85rem;
  font-weight: 600;
}

.field input {
  min-height: 44px;
  font-size: 1rem;
  font-weight: 400;
}

.field-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.625rem;
}

@media (max-width: 420px) {
  .field-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.sheet-enter-active,
.sheet-leave-active {
  transition: opacity 0.2s ease;
}

.sheet-enter-active .sheet,
.sheet-leave-active .sheet {
  transition: transform 0.25s ease;
}

.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
}

.sheet-enter-from .sheet,
.sheet-leave-to .sheet {
  transform: translateY(24px);
}
</style>
